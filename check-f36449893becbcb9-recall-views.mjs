// Model weights and the active corpus stay in one local worker. Dropping the
// account-scoped index also terminates the worker and its in-flight requests.
let worker,
  sequence = 0;
const pending = new Map();
export function releaseRecallWorker() {
  worker?.terminate();
  worker = null;
  for (const task of pending.values()) {
    clearTimeout(task.timer);
    task.reject(Error("Recall worker released"));
  }
  pending.clear();
}
export function recallWorkerRequest(message) {
  if (!worker) {
    worker = new Worker(new URL("./check-f36449893becbcb9-recall-views-worker.mjs", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => {
      const task = pending.get(data.id);
      if (!task) return;
      pending.delete(data.id);
      clearTimeout(task.timer);
      if (data.error) task.reject(Error(data.error));
      else task.resolve(data.result);
    };
    worker.onerror = releaseRecallWorker;
  }
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(releaseRecallWorker, 60_000);
    pending.set(id, { resolve, reject, timer });
    try {
      worker.postMessage({ id, ...message });
    } catch (error) {
      clearTimeout(timer);
      pending.delete(id);
      reject(error);
    }
  });
}

export function encodeRecallViews(texts, query = false) {
  return texts.length ? recallWorkerRequest({ type: "encode", texts, query }) : Promise.resolve([]);
}
