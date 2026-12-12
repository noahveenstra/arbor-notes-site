import { env, pipeline } from "./vendor/transformers/transformers.min.js";
import { CHUNKER_VERSION, EMBEDDING_DIMENSION, LOCAL_MODEL_ID, MODEL_ID, MODEL_REVISION, QUERY_PREFIX, getCacheStats } from "./check-f36449893becbcb9-semantic-search-index.js?v=arb-158-hybrid-ranking";

const runtimeByDevice = new Map();
const extractorPromises = new Map();
// Resolved from this module. A relative "./vendor/ort/" string is imported from inside
// vendor/transformers/transformers.min.js and would not find these files.
const wasmRoot = new URL("./vendor/ort/", import.meta.url);

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = "./models/";
env.useBrowserCache = true;

// Verify downloads against the bundled GTE revision, including background
// folder scoring. Other local pipelines configure their own weights.
const gteIntegrity = new Map([
  ["config.json", "sha384-9vO7PMqhXRoRuzLgUQle9gCg/li46q4Y+6+0xj6urWjxN76k5X8phyjBT5A4zjQe"],
  ["onnx/model_quantized.onnx", "sha384-ctEQuXR4LeMeKQ0qKpf5Nyqh/4tnaKe3D/d+M7/XAz+BmYro4ReSxaeTB+LcpAh5"],
  ["tokenizer.json", "sha384-HeIPz/OAMjwtnfFErZ6kWdiJRpcbONSVdxzAE+biELjHwSEz+zKlWycqhKVwoUIm"],
  ["tokenizer_config.json", "sha384-xHBxbVoN4jt7GbzXUufPhmzBYyWYg/1Uab3aCgRowjyfLEeEq4Jey241ElbweNZg"],
  ["vocab.txt", "sha384-7yYjTFUssjIHpL7SN2oG7s8dCe0AAYUZdV3w5XVRwuVbyX4Yd7ACngiwzr3GWwyC"],
]);
const gteRoot = new URL("./models/" + LOCAL_MODEL_ID + "/", import.meta.url);
const e5Root = new URL("./models/e5-small-v2@02af79985278377e65c724a76275707cb0333c70/", import.meta.url);
const e5Integrity = new Map([
  ["config.json","sha384-B5sbIxEvWSONTHRBSF/y8M0WVlbNa7P7ECjUH79PXt935fmHEFLowSqSxsfG7LD2"],
  ["tokenizer.json","sha384-Ob2gdYuB0Qk+GxaRHHnnaVTRs4aFr0c4C9nFv7LJ+1umD4lZ00Jry2TgO3Yx3Ipr"],
  ["tokenizer_config.json","sha384-s2OUOywvuyq3/mr/XkhConOHUtTmss1QXx1hmqRsNXREg3PYA5zH1p2vSYbXAYVH"],
  ["onnx/model_quantized.onnx","sha384-EtUIFiO2jjWJlDIh3MHajiiOa4PJnfjJGtLEZ6vj3LziIv5DG/gdPhXMaujVWZRc"],
]);
const modelFetch = env.fetch;
env.fetch = (input, init) => {
  const url = new URL(input.url || input, import.meta.url);
  const root = url.href.startsWith(gteRoot.href) ? gteRoot : url.href.startsWith(e5Root.href) ? e5Root : null;
  if (!root) return modelFetch(input, init);
  const integrity = (root === gteRoot ? gteIntegrity : e5Integrity).get(url.pathname.slice(root.pathname.length));
  if (!integrity) throw new Error("Unrecognized retrieval model asset");
  return modelFetch(url.href, { ...init, integrity });
};

const preset = env.backends && env.backends.onnx && env.backends.onnx.wasm && env.backends.onnx.wasm.wasmPaths;
const presetWasm = preset && typeof preset === "object" ? String(preset.wasm || "") : "";
const presetFile = presetWasm.slice(presetWasm.lastIndexOf("/") + 1);
if (presetFile === "ort-wasm-simd-threaded.wasm") {
  env.backends.onnx.wasm.wasmPaths = {
    mjs: new URL("ort-wasm-simd-threaded.mjs", wasmRoot).href,
    wasm: new URL("ort-wasm-simd-threaded.wasm", wasmRoot).href
  };
} else {
  env.backends.onnx.wasm.wasmPaths = wasmRoot.href;
}

function extractorKey(device) { return device || "automatic"; }

function getExtractor(device) {
  const key = extractorKey(device);
  if (!extractorPromises.has(key)) {
    const options = { revision: MODEL_REVISION, dtype: "q8" };
    if (device) options.device = device;
    const promise = pipeline("feature-extraction", LOCAL_MODEL_ID, options);
    extractorPromises.set(key, promise);
  }
  return extractorPromises.get(key);
}

export function getModelRuntimeInfo(device) {
  const key = extractorKey(device);
  return {
    model_id: MODEL_ID,
    model_revision: MODEL_REVISION,
    local_model_id: LOCAL_MODEL_ID,
    chunker_version: CHUNKER_VERSION,
    package: "@huggingface/transformers 4.3.2 (vendored)",
    onnxruntime: "onnxruntime-web 1.31.0-dev.20260911-2a43ec07e (vendored)",
    requested_device: key,
    dtype: runtimeByDevice.get(key) || null,
    fallback_reason: null,
    embedding_dimension: EMBEDDING_DIMENSION,
    query_recipe: QUERY_PREFIX + "<text>",
    passage_recipe: "<chunk> (no prefix)",
    pooling: "mean",
    normalization: "L2",
    vector_cache: getCacheStats()
  };
}

function verifyDimension(rows) {
  rows.forEach(function (row) {
    if (!Array.isArray(row) || row.length !== EMBEDDING_DIMENSION) throw new Error("GTE Small returned an embedding dimension other than 384");
  });
  return rows;
}

export async function embedTexts(texts, device) {
  const model = await getExtractor(device);
  const rows = [];
  for (let offset = 0; offset < texts.length; offset += 24) {
    const output = await model(texts.slice(offset, offset + 24), { pooling: "mean", normalize: true });
    rows.push.apply(rows, output.tolist());
  }
  runtimeByDevice.set(extractorKey(device), "q8");
  return { rows: verifyDimension(rows), dtype: "q8" };
}
