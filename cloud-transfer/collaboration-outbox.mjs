// One queue per signed-in account, shared note and membership grant.
// IndexedDB stores ciphertext only. A grant-specific local encryption key
// allows surviving members to retry outstanding edits after a key rotation.
const database = "arbor.shared-note.outbox.v1";

async function records(mode, work) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore("packets", { keyPath: "order", autoIncrement: true });
      store.createIndex("scope", "scope");
      store.createIndex("account", "uid");
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("packets", mode, { durability: "strict" });
      tx.onabort = () => reject(tx.error || new Error("Local save interrupted"));
      const result = work(tx.objectStore("packets"));
      tx.oncomplete = () => resolve(result?.result);
    });
  } finally { db.close(); }
}

export async function clearSharedNoteOutbox(uid) {
  if (!uid || !globalThis.indexedDB) return;
  await records("readwrite", store => {
    const request = store.index("account").openCursor(uid);
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) { cursor.delete(); cursor.continue(); }
    };
  });
}

export function connectSharedNote({
  check, uid, room, grant, signal, epoch, role, subscribe, prepare, append,
  compact, refreshAccess, local, after = 0, onUpdate, onPresence, onStatus,
  needsCompaction, didCompact, checkpoint
}) {
  check();
  const scope = [uid, room, grant];
  const list = () => records("readonly", store => store.index("scope").getAll(scope));
  const remove = order => records("readwrite", store => store.delete(order));
  const editable = role === "owner" || role === "edit";
  let pending = 0, state = "connecting", cursor = after, stopped = false;
  let subscription, retryTimer, retries = 0, flushing, compacting = false;

  function status(next = state) {
    if (stopped) return;
    state = next;
    onStatus?.({ state, pending });
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(retryTimer);
    signal?.removeEventListener("abort", stop);
    globalThis.removeEventListener?.("online", retryNow);
    subscription?.stop();
  }
  function fail(error) {
    if (stopped) return;
    const terminal = { 401: "expired", 403: "revoked", 409: "rotated", 413: "blocked" }[error?.status];
    if (terminal || (error?.name !== "TypeError" && !(error?.status >= 500 || error?.status === 429))) {
      status(terminal || "blocked");
      stop();
      return;
    }
    retry();
  }
  function retry() {
    if (stopped || retryTimer) return;
    status("offline");
    retryTimer = setTimeout(retryNow, Math.min(30000, 500 * 2 ** Math.min(retries++, 6)));
    subscription?.stop();
  }
  function retryNow() {
    if (stopped || !retryTimer) return;
    clearTimeout(retryTimer);
    retryTimer = null;
    start().catch(fail);
  }
  async function openLocal(row) {
    return (await local).open("pending", { ...row.encrypted, epoch: 1, sender: uid });
  }
  async function restore() {
    const queued = await list();
    pending = queued.length;
    status();
    for (const row of queued) {
      const update = await openLocal(row);
      check();
      if (stopped) return;
      await onUpdate({ update, checkpoint: false, pending: true, sender: uid });
    }
  }

  // Serialize staging operations so a quick sequence of input events keeps
  // editor order even when separate WebCrypto operations complete out of order.
  let staged = restore();
  async function send(update) {
    if (!editable || stopped) throw new Error("Read-only shared note");
    const operation = staged.then(async () => {
      check();
      const encrypted = await (await local).seal(uid, "pending", update);
      const packet = await prepare(update);
      check();
      await records("readwrite", store => {
        check();
        return store.add({ uid, scope, epoch, encrypted, packet });
      });
      pending++;
      status();
    });
    // Pass the failure to this caller without poisoning later retries.
    staged = operation.catch(() => {});
    await operation;
    if (state === "live") flush().then(maybeCompact).catch(fail);
  }

  async function drain() {
    await staged;
    if (stopped || state !== "live") throw new TypeError("Shared note is offline");
    while (!stopped) {
      const queued = await list();
      pending = queued.length;
      status();
      if (!pending) break;
      for (const row of queued) {
        check();
        if (stopped) return;
        const packet = row.epoch === epoch ? row.packet : await prepare(await openLocal(row));
        await append(packet);
        await remove(row.order);
        pending = Math.max(0, pending - 1);
        status();
      }
    }
  }
  async function flush() {
    // A write may finish while an earlier drain is closing its last read
    // transaction. Wait for it, then request a fresh drain for this write.
    await staged;
    if (flushing) await flushing;
    if (!flushing) flushing = drain().finally(() => { flushing = null; });
    return flushing;
  }
  async function maybeCompact() {
    if (stopped || compacting || state !== "live" || pending || role !== "owner" ||
        !checkpoint || !needsCompaction(cursor)) return;
    compacting = true;
    const head = cursor;
    try {
      const snapshot = await checkpoint();
      if (stopped || cursor !== head || pending) return;
      await compact(head, snapshot);
      didCompact(head);
    } catch (error) {
      // A competing append invalidated the proposed checkpoint. Keep its
      // complete log and try again after the next applied update.
      if (![409, 413].includes(error?.status)) fail(error);
    } finally { compacting = false; }
  }
  async function start() {
    status("connecting");
    // Verify membership independently of the WebSocket upgrade so expired
    // sessions, lost grants and key rotations do not spin in a retry loop.
    const latest = await refreshAccess();
    if (stopped) return;
    if (latest.locked) { status("blocked"); stop(); return; }
    if (latest.epoch !== epoch) { status("rotated"); stop(); return; }
    const live = subscribe({
      after: cursor, onPresence,
      onUpdate: async event => {
        if (stopped || subscription !== live) return;
        await onUpdate(event);
        cursor = event.seq;
        if (needsCompaction(cursor)) void maybeCompact();
      },
      onClose: error => {
        if (stopped || subscription !== live || retryTimer) return;
        if (error?.status || error?.name === "OperationError") fail(error);
        else retry();
      }
    });
    subscription = live;
    try { await live.ready; } catch { return; }
    if (stopped || retryTimer || subscription !== live) return;
    retries = 0;
    status("live");
    await flush();
    await maybeCompact();
  }
  status();
  signal?.addEventListener("abort", stop, { once: true });
  globalThis.addEventListener?.("online", retryNow);
  staged.then(start).catch(fail);
  return {
    stop, send, flush, get cursor() { return cursor; }, get pending() { return pending; },
    async presence(value) {
      if (!stopped && state === "live") await subscription?.presence(value);
    }
  };
}
