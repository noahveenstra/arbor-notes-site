import { env, pipeline } from "./vendor/transformers/transformers.min.js";
import * as quick from "./dictation-model.mjs";
import * as detailed from "./dictation-review-model.mjs";

// Only fixed, revision-pinned assets are loaded. Audio never enters a URL.
let checkpoint;
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = "./models/";
env.useBrowserCache = false; // Arbor's service worker caches the verified requests.
env.backends.onnx.wasm.wasmPaths = new URL("./vendor/ort/", import.meta.url).href;
env.fetch = async (input, init) => {
  const {modelID, integrity} = checkpoint;
  const root = new URL("./models/" + modelID + "/", import.meta.url);
  const url = new URL(input.url || input, import.meta.url);
  const path = url.href.slice(root.href.length);
  if (!url.href.startsWith(root.href) || !Object.hasOwn(integrity, path)) throw Error("Unexpected speech model asset");
  const pins = integrity[path];
  const options = { ...init, credentials: "omit", redirect: "error" };
  if (!Array.isArray(pins)) return fetch(url, { ...options, integrity: pins });
  if (pins.length === 1) return fetch(url, { ...options, integrity: pins[0] });
  // Assemble verified shards in order, without allocating a second full
  // typed array. Only this dedicated worker can see the resulting model.
  let index = 0;
  return new Response(new ReadableStream({
    async pull(controller) {
      const part = index++;
      const response = await fetch(url.href + ".part" + (part + 1), { ...options, integrity: pins[part] });
      if (!response.ok) throw Error("Speech model unavailable");
      controller.enqueue(new Uint8Array(await response.arrayBuffer()));
      if (index === pins.length) controller.close();
    }
  }), { headers: { "Content-Type": "application/octet-stream" } });
};

let model;
self.onmessage = async ({ data }) => {
  try {
    checkpoint ??= data.detailed === true ? detailed : quick;
    model ??= pipeline("automatic-speech-recognition", checkpoint.modelID, {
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
