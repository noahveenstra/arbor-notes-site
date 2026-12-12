import { env, pipeline } from "./vendor/transformers/transformers.min.js";
import { modelID, integrity } from "./dictation-model.mjs";

// Only fixed, revision-pinned assets are loaded. Audio never enters a URL.
const root = new URL("./models/" + modelID + "/", import.meta.url);
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = "./models/";
env.useBrowserCache = false; // Arbor's service worker caches the verified requests.
env.backends.onnx.wasm.wasmPaths = new URL("./vendor/ort/", import.meta.url).href;
env.fetch = (input, init) => {
  const url = new URL(input.url || input, import.meta.url);
  const path = url.href.slice(root.href.length);
  if (!url.href.startsWith(root.href) || !Object.hasOwn(integrity, path)) throw Error("Unexpected speech model asset");
  return fetch(url, { ...init, credentials: "omit", redirect: "error", integrity: integrity[path] });
};

let model;
self.onmessage = async ({ data }) => {
  try {
    model ??= pipeline("automatic-speech-recognition", modelID, {
      dtype: "q8", device: "wasm", local_files_only: true
    });
    const transcribe = await model;
    if (data.type === "prepare") {
      self.postMessage({ type: "ready" });
      return;
    }
    const result = await transcribe(data.samples, {
      chunk_length_s: 25, stride_length_s: 4, do_sample: false
    });
    self.postMessage({ type: "transcript", text: result.text.trim() });
  } catch {
    self.postMessage({ type: "error" });
  }
};
