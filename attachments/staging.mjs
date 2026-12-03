// A manifest becomes visible only after every piece is durable. ArrayBuffers
// also work in WebKit sessions which reject Blob/File values in IndexedDB.
export const databaseName = "arbor-web-attachment-outbox";
const chunkSize = 1024 * 1024;

export function attachmentStaging(account, note, current) {
  if (!account || !note) throw new Error("An attachment needs its note and account.");
  const check = () => { if (!current()) throw new Error("The attachment session changed."); };
  async function connect() {
    check();
    return new Promise((resolve, reject) => {
      const open = indexedDB.open(databaseName, 1);
      open.onupgradeneeded = () => {
        open.result.createObjectStore("originals");
        open.result.createObjectStore("pieces");
      };
      open.onerror = () => reject(open.error);
      open.onsuccess = () => resolve(open.result);
    });
  }
  function run(db, tables, mode, action) {
    check();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(tables, mode);
      const request = action(tx);
      tx.onabort = () => reject(tx.error || new Error("Unable to save this attachment on this device."));
      tx.oncomplete = () => resolve(request.result);
    });
  }
  function remove(db, key) {
    return run(db, ["pieces", "originals"], "readwrite", tx => {
      tx.objectStore("pieces").delete(IDBKeyRange.bound([...key, 0], [...key, Infinity]));
      return tx.objectStore("originals").delete(key);
    });
  }
  // The composition library holds the note's exclusive writer lease. A failed
  // or crashed import cannot have published a reference to a partial file.
  async function recoverIncomplete() {
    const db = await connect();
    try {
      await run(db, ["originals", "pieces"], "readwrite", tx => {
        const manifests = tx.objectStore("originals"), pieces = tx.objectStore("pieces");
        const rows = manifests.openCursor(IDBKeyRange.bound([account, note], [account, note, []]));
        rows.onsuccess = () => {
          const row = rows.result;
          if (!row) return;
          if (row.value.incomplete) {
            pieces.delete(IDBKeyRange.bound([...row.key, 0], [...row.key, Infinity]));
            row.delete();
          }
          row.continue();
        };
        return rows;
      });
    } finally { db.close(); }
  }
  async function add(id, file, type, anchor = null) {
    const key = [account, note, id], db = await connect();
    let started = false;
    try {
      await run(db, "originals", "readwrite", tx => tx.objectStore("originals").add({ incomplete: true }, key));
      started = true;
      for (let offset = 0; offset < file.size; offset += chunkSize) {
        const bytes = await file.slice(offset, offset + chunkSize).arrayBuffer();
        await run(db, "pieces", "readwrite", tx => tx.objectStore("pieces").add(bytes, [...key, offset]));
      }
      await run(db, "originals", "readwrite", tx => tx.objectStore("originals").put({ name: file.name, type, size: file.size, anchor }, key));
    } catch (error) {
      if (started && current()) await remove(db, key);
      throw error;
    } finally { db.close(); }
  }
  async function readFile(id, knownFile) {
    const key = [account, note, id], db = await connect();
    try {
      const meta = await run(db, "originals", "readonly", tx => tx.objectStore("originals").get(key));
      if (!meta || meta.incomplete) return;
      if (knownFile) return { file: knownFile, anchor: meta.anchor };
      const parts = [];
      for (let offset = 0; offset < meta.size; offset += chunkSize) {
        const bytes = await run(db, "pieces", "readonly", tx => tx.objectStore("pieces").get([...key, offset]));
        if (bytes?.byteLength !== Math.min(chunkSize, meta.size - offset)) throw new Error("The staged file is incomplete.");
        parts.push(new Blob([bytes]));
      }
      check();
      return { file: new File(parts, meta.name, { type: meta.type }), anchor: meta.anchor };
    } finally { db.close(); }
  }
  async function confirmed(id) {
    const db = await connect();
    try { await remove(db, [account, note, id]); }
    finally { db.close(); }
  }
  const lock = id => "arbor.attachment.transfer." + JSON.stringify([account, note, id]);
  function read(id) {
    return navigator.locks.request(lock(id), { mode: "shared" }, () => readFile(id));
  }

  // A background history flush and an open editor can need the same original.
  // Read and clear the manifest under the same lease as upload verification.
  function retain(id, openOriginals, signal, knownFile) {
    return navigator.locks.request(lock(id), signal ? { signal } : {}, async () => {
      const staged = await readFile(id, knownFile);
      const store = await openOriginals();
      check();
      if (!staged) { await store.confirmAvailable(id); return; }
      await store.save(id, staged.file, staged.file.type, signal);
      await confirmed(id);
    });
  }
  async function pendingIDs() {
    const db = await connect();
    try {
      const keys = await run(db, ["originals"], "readonly", tx =>
        tx.objectStore("originals").getAllKeys(IDBKeyRange.bound([account, note], [account, note, []])));
      return keys.map(key => key[2]);
    } finally { db.close(); }
  }
  return { add, read, retain, confirmed, recoverIncomplete, pendingIDs };
}
