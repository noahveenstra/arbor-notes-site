import { recallTokenizer } from "./check-0465f1cb0036707d-recall-tokenizer.mjs";

const dimensions = 128;
const vocabularySize = 30522;
const tableURL = "./models/static-retrieval-mrl-en-v1@f60985c706f192d45d218078e49e5a8b6f15283a/prefix-128.q8";
export async function localResource(path, as) {
  const url = new URL(path, import.meta.url);
  if (url.protocol === "file:") {
    const { readFile } = await import("node:fs/promises");
    const bytes = await readFile(url);
    return as === "json"
      ? JSON.parse(bytes.toString("utf8"))
      : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  }
  const response = await fetch(url, path === tableURL ? {
    integrity: "sha384-Cgm6r8zs3A/ILMYJsGN7iRy2uPA1fY8T8TGTXoK8slvg3TC9weaQGq80W3RcW7GQ"
  } : {});
  if (!response.ok) throw Error("Local Recall resource unavailable");
  return response[as]();
}

export async function loadStaticEncoder() {
  const [tokenize, buffer] = await Promise.all([recallTokenizer(), localResource(tableURL, "arrayBuffer")]);
  if (buffer.byteLength !== vocabularySize * (dimensions + 4)) throw Error("Invalid local model dimensions");
  return makeEncoder(
    tokenize,
    new Float32Array(buffer, 0, vocabularySize),
    new Int8Array(buffer, vocabularySize * 4),
  );
}

// Keep token and source data inside this request. Releasing the worker drops
// the model and any request that was running when the account or search closed.
function makeEncoder(tokenize, scales, table) {
  const words = new Map();
  return (text) => {
    const vector = new Float32Array(dimensions);
    for (const word of text.split(/\s+/u)) {
      if (!word) continue;
      let part = words.get(word);
      if (!part) {
        part = new Float32Array(dimensions);
        for (const token of tokenize(word)) {
          const start = token * dimensions;
          for (let j = 0; j < dimensions; j++) part[j] += scales[token] * table[start + j];
        }
        if (words.size < 12000) words.set(word, part);
      }
      for (let j = 0; j < dimensions; j++) vector[j] += part[j];
    }
    return vector;
  };
}
