// The same GTE Small q8 checkpoint, WordPiece, mean pooling and L2 recipe as
// semantic-search.js. Keep the runtime isolated from Recall's live index.
const model = "./models/gte-small@5927d1727bb12db490052a1b33265ad78058de08/";
const runtime = "./vendor/ort/ort-wasm-simd-threaded.";

async function resource(path, hash) {
  const response = await fetch(new URL(path, import.meta.url), {
    mode: "same-origin", redirect: "error", credentials: "omit", integrity: "sha256-" + hash
  });
  if (!response.ok) throw Error("Local Arbor model unavailable");
  return response;
}

async function moduleURL(path, hash) {
  const response = await resource(path, hash);
  return URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: "text/javascript" }));
}

async function loadModel() {
  const [library, mjs, wasm, weights, vocabulary, config] = await Promise.all([
    moduleURL("./vendor/transformers/transformers.min.js", "uD8WNDzwmlvc1JbXfvSk6xuuMsDypwxV6CsYEASClO8="),
    moduleURL(runtime + "mjs", "4T9/lPxRtMpysS+use6V9Kzm37yJObxxiqvcCifEKZs="),
    resource(runtime + "wasm", "xXMgy/dL7tGnYPbRqdJ3jH9H8lWBTJQ5Mad2D9O8fyU="),
    resource(model + "onnx/model_quantized.onnx", "GN7BBRCbYAQ2l5nKR2H7j7QTxkFywCFHvPrBhrXF9ss="),
    resource(model + "tokenizer.json", "2g55kzue1ReYo64niT08X6SiARJs73VYYpbfm00sYqA="),
    resource(model + "tokenizer_config.json", "c2h/R7R67ci/qHEvfmYWRQBY8fG7PV5YYfipKWTWRno=")
  ]);
  const { BertTokenizer, onnxruntime: ort } = await import(library);
  const tokenize = new BertTokenizer(await vocabulary.json(), await config.json());
  ort.env.wasm.wasmPaths = { mjs };
  ort.env.wasm.wasmBinary = await wasm.arrayBuffer();
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(await weights.arrayBuffer(), { executionProviders: ["wasm"] });
  URL.revokeObjectURL(library);
  URL.revokeObjectURL(mjs);

  return { session, tokenize };
}

async function encode({ session, tokenize }, texts) {
  const vectors = [];
  for (const text of texts) {
    const input = tokenize(text, { truncation: true, max_length: 512 });
    const feed = Object.fromEntries(session.inputNames.map(name => [name, input[name].ort_tensor]));
    const { last_hidden_state: output } = await session.run(feed);
    const vector = new Float32Array(384);
    if (output.dims[2] !== vector.length) throw Error("Unexpected embedding shape");
    for (let i = 0; i < output.data.length; i++) vector[i % 384] += output.data[i];
    const norm = Math.hypot(...vector);
    if (!Number.isFinite(norm) || !norm) throw Error("Invalid embedding");
    vectors.push(vector.map(value => value / norm));
  }
  return vectors;
}

let loading;
self.onmessage = async ({ data }) => {
  try {
    self.postMessage(await encode(await (loading ||= loadModel()), data));
  } catch {
    self.postMessage(null);
  }
};
