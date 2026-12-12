// Only an owner's own private library may paint a checkpoint before an access check.
export const OWNER_CHECKPOINT_DATABASE = "arbor-web-owner-checkpoints";

export function ownerCheckpointCache(indexedDB, accountID, noteID, current) {
  const key = [accountID, noteID];
  let revision;
  async function access(mode, action) {
    if (!current()) return;
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open(OWNER_CHECKPOINT_DATABASE, 1);
      open.onupgradeneeded = () => open.result.createObjectStore("notes");
      open.onerror = () => reject(open.error);
      open.onblocked = () => {
        open.onsuccess = () => open.result.close();
        reject(new Error("The browser is clearing the note cache."));
      };
      open.onsuccess = () => resolve(open.result);
    });
    try {
      if (!current()) return;
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("notes", mode);
        const store = tx.objectStore("notes");
        const request = store.get(key);
        let result;
        request.onsuccess = () => { if (current()) result = action(store, request.result); };
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
  }
  return {
    read: () => access("readonly", (_, row) => {
      revision = row?.revision;
      return row;
    }),
    save: async (pointer, snapshot) => {
      const next = crypto.randomUUID();
      const saved = await access("readwrite", (store, row) => {
        // Another tab may have stored a more recent replica since this one opened.
        if (revision !== row?.revision) return false;
        store.put({ pointer, snapshot, revision: next }, key);
        return true;
      });
      if (saved) revision = next;
    },
  };
}
