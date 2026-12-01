// Each worker owns one replica, just as each iPhone JavaScriptCore context does.
export async function openSharedNoteReplica({ noteID, initial = {}, checkpoint = "", replay = [] }) {
  const worker = new Worker(new URL("./shared-note-engine-worker.mjs", import.meta.url), { type: "module" });
  const pending = new Map();
  let nextID = 0;
  let closed = false;

  function close() {
    if (closed) return;
    closed = true;
    worker.terminate();
    for (const { reject } of pending.values()) reject(new Error("The collaboration replica closed."));
    pending.clear();
  }

  worker.addEventListener("message", ({ data: { id, result, failed } }) => {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    if (failed) entry.reject(new Error("The collaboration replica could not apply the operation."));
    else entry.resolve(result);
  });
  worker.addEventListener("error", close);
  worker.addEventListener("messageerror", close);

  function invoke(method, input) {
    if (closed) return Promise.reject(new Error("The collaboration replica closed."));
    const id = ++nextID;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      try { worker.postMessage({ id, method, input }); }
      catch (error) {
        pending.delete(id);
        reject(error);
      }
    });
  }

  try {
    await invoke("open", { noteID, initial, checkpoint, replay });
  } catch (error) {
    close();
    throw error;
  }
  return {
    snapshot: () => invoke("snapshot"),
    exportState: () => invoke("exportState"),
    updateSince: vector => invoke("updateSince", { vector }),
    receive: update => invoke("receive", { update }),
    edit: (delta, before, after) => invoke("edit", { delta, before, after }),
    updateTitle: (title, selection) => invoke("updateTitle", { title, selection }),
    anchor: selection => invoke("anchor", { selection }),
    resolve: selection => invoke("resolve", { selection }),
    undo: selection => invoke("undo", { selection }),
    redo: selection => invoke("redo", { selection }),
    close,
  };
}
