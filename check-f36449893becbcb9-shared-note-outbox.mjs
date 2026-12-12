export const SHARED_NOTE_OUTBOX_DATABASE = "arbor-web-outbox-shared-notes";
const storeName = "updates";
const idPattern = /^[a-z0-9_-]{1,200}$/iu;

function openDatabase(indexedDB) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(SHARED_NOTE_OUTBOX_DATABASE, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(storeName, { keyPath: ["scope", "noteID", "id"] });
      store.createIndex("note", ["scope", "noteID"]);
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      request.onsuccess = () => request.result.close();
      reject(new Error("Arbor is clearing the shared note edit queue."));
    };
  });
}

export function createSharedNoteOutbox({ indexedDB, accountID, ownerRecordName, noteID, currentSession }) {
  if (!indexedDB || typeof currentSession !== "function"
      || ![accountID, ownerRecordName, noteID].every(value => typeof value === "string" && value.length && value.length <= 256)) {
    throw new TypeError("An active shared-note account is required.");
  }
  const scope = JSON.stringify([accountID, ownerRecordName]);
  const key = id => [scope, noteID, id];
  const noteKey = [scope, noteID];

  async function transact(mode, work) {
    if (!currentSession()) throw new Error("The shared-note account changed.");
    const database = await openDatabase(indexedDB);
    try {
      if (!currentSession()) throw new Error("The shared-note account changed.");
      return await new Promise((resolve, reject) => {
        const tx = database.transaction(storeName, mode, { durability: mode === "readwrite" ? "strict" : "default" });
        const store = tx.objectStore(storeName);
        let result;
        let problem;
        function fail(error) {
          problem = error;
          tx.abort();
        }
        tx.oncomplete = () => {
          if (currentSession()) resolve(result);
          else reject(new Error("The shared-note account changed."));
        };
        tx.onabort = () => reject(problem || tx.error || new Error("The browser could not save the shared edit."));
        work(store, value => { result = value; }, fail);
      });
    } finally {
      database.close();
    }
  }

  function valid(edit) {
    return typeof edit?.id === "string" && idPattern.test(edit.id)
      && typeof edit.update === "string" && edit.update.length > 0 && Number.isSafeInteger(edit.createdAt);
  }

  function change(edit, remove) {
    if (!valid(edit)) return Promise.reject(new TypeError("A valid shared edit is required."));
    return transact("readwrite", (store, done, fail) => {
      const req = store.get(key(edit.id));
      req.onsuccess = () => {
        if (!currentSession()) { fail(new Error("The shared-note account changed.")); return; }
        const existing = req.result;
        if (existing && (existing.update !== edit.update || existing.createdAt !== edit.createdAt)) {
          fail(new Error("The shared edit changed before the queue could confirm it."));
          return;
        }
        if (remove) {
          if (existing) store.delete(key(edit.id));
        } else if (!existing) {
          store.add({ id: edit.id, update: edit.update, createdAt: edit.createdAt, scope, noteID });
        }
        done(Boolean(existing));
      };
    });
  }

  return {
    // Opening drafts have their own scope so older clients only see valid Yjs updates.
    drafts: () => transact("readonly", (store, done) => {
      const req = store.index("note").getAll(["opening:" + scope, noteID]);
      req.onsuccess = () => done(req.result.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)));
    }),
    saveDraft: (id, previous, next) => transact("readwrite", (store, done) => {
      const draftScope = "opening:" + scope;
      const req = store.get([draftScope, noteID, id]);
      req.onsuccess = () => {
        const old = req.result;
        store.put({ scope: draftScope, noteID, id, base: old?.base || previous, next,
          revision: crypto.randomUUID(), createdAt: old?.createdAt ?? Date.now() });
        done(true);
      };
    }),
    commitDraft: (draft, edits) => transact("readwrite", (store, done) => {
      const source = ["opening:" + scope, noteID, draft.id];
      const req = store.get(source);
      req.onsuccess = () => {
        if (req.result?.revision !== draft.revision) { done(false); return; }
        for (const edit of edits) store.add({ ...edit, scope, noteID });
        store.delete(source);
        done(true);
      };
    }),
    stage: edit => change(edit, false),
    acknowledge: edit => change(edit, true),
    list: () => transact("readonly", (store, done) => {
      const req = store.index("note").getAll(noteKey);
      req.onsuccess = () => done(req.result.map(({ id, update, createdAt }) => ({ id, update, createdAt }))
        .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)));
    }),
  };
}
