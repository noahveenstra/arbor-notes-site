import { openSharedNoteReplica } from "./shared-note-engine.mjs";

export async function openSharedNoteSession({ share, operations, outbox, currentSession, saveCheckpoint }) {
  const canEdit = share.permission === "READ_WRITE";
  if (!currentSession() || (canEdit && !outbox)) throw new Error("An active shared-note session is required.");
  const recovered = canEdit ? await outbox.list() : [];
  if (!currentSession()) throw new Error("The shared-note session changed.");
  const replica = await openSharedNoteReplica({
    usePrepared: true,
    noteID: share.noteID,
    checkpoint: share.snapshot.stateUpdate,
    replay: recovered.map(edit => edit.update),
  });
  if (!currentSession()) {
    replica.close();
    throw new Error("The shared-note session changed.");
  }

  let checkpointDirty = true;
  async function cacheChanges() {
    if (!saveCheckpoint || !checkpointDirty) return;
    // The durable edit queue and iCloud sync also work when the cache is full.
    try {
      const snapshot = await replica.snapshot();
      snapshot.stateUpdate = await replica.exportState();
      await saveCheckpoint(snapshot);
      checkpointDirty = false;
    } catch {}
  }

  let closed = false;
  let pendingInMemory = null;
  let replicaQueue = Promise.resolve();
  let cursor;
  let syncing = null;

  function checkCurrent() {
    if (closed || !currentSession()) throw new Error("The shared-note session changed.");
  }

  function enqueue(work) {
    const result = replicaQueue.then(() => {
      checkCurrent();
      return work();
    });
    replicaQueue = result.catch(() => {});
    return result;
  }

  async function makePendingDurable() {
    if (!pendingInMemory) return;
    await outbox.stage(pendingInMemory);
    pendingInMemory = null;
  }

  function edit(method, ...args) {
    if (!canEdit) return Promise.reject(new Error("This shared note is view only."));
    return enqueue(async () => {
      await makePendingDurable();
      const result = await replica[method](...args);
      if (result.didChange) {
        checkpointDirty = true;
        pendingInMemory = { id: crypto.randomUUID(), update: result.update, createdAt: Date.now() };
        try { await makePendingDurable(); }
        catch (_) { return { ...result, durable: false }; }
      }
      return result;
    });
  }

  async function sendAndReceive(render) {
    checkCurrent();
    if (canEdit) {
      const pending = await enqueue(async () => {
        await makePendingDurable();
        await cacheChanges();
        return outbox.list();
      });
      for (const edit of pending) {
        checkCurrent();
        const confirmedID = await operations.append(edit);
        checkCurrent();
        if (confirmedID !== edit.id) throw new Error("CloudKit did not confirm the pending edit.");
        await outbox.acknowledge(edit);
      }
    }
    let more;
    let pages = 0;
    do {
      if (++pages > 1000) throw new Error("CloudKit still has pending shared changes.");
      checkCurrent();
      const page = await operations.readPage(cursor);
      const advance = await enqueue(async () => {
        if (!page.updates.length) {
          cursor = page.syncToken;
          return true;
        }
        const selection = render?.beforeReceive();
        if (selection === false) return false;
        let snapshot;
        let restored;
        try {
          const anchor = selection ? await replica.anchor(selection) : null;
          let changed = false;
          for (const update of page.updates) {
            const result = await replica.receive(update);
            changed ||= result.didChange;
          }
          cursor = page.syncToken;
          if (changed) {
            checkpointDirty = true;
            snapshot = await replica.snapshot();
            restored = anchor ? await replica.resolve(anchor) : null;
          }
        } finally {
          render?.afterReceive(snapshot, restored);
        }
        return true;
      });
      more = advance && page.moreComing;
    } while (more);
    return enqueue(async () => { await cacheChanges(); return replica.snapshot(); });
  }

  return {
    snapshot: () => enqueue(() => replica.snapshot()),
    saveCheckpoint: () => enqueue(cacheChanges),
    anchor: selection => enqueue(() => replica.anchor(selection)),
    resolve: selection => enqueue(() => replica.resolve(selection)),
    edit: (delta, before, after) => edit("edit", delta, before, after),
    updateTitle: (title, selection) => edit("updateTitle", title, selection),
    undo: selection => edit("undo", selection),
    redo: selection => edit("redo", selection),
    sync(render) {
      syncing ||= sendAndReceive(render).finally(() => { syncing = null; });
      return syncing;
    },
    close() {
      closed = true;
      replica.close();
    },
  };
}
