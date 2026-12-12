import { createEvidenceCorpus, scoreEvidenceCue } from "./check-2a7ad1fc22356daf-recall-evidence.mjs";
import { selectRecallAlternatives } from "./check-2a7ad1fc22356daf-recall-ranking.mjs";
import { pipeline } from "./vendor/transformers/transformers.min.js";
import "./check-2a7ad1fc22356daf-semantic-search.js?v=arb-158-hybrid-ranking";
import { recallTokenizer } from "./check-2a7ad1fc22356daf-semantic-search-index.js?v=arb-158-hybrid-ranking";

const smallEncoder = "e5-small-v2@02af79985278377e65c724a76275707cb0333c70";
const wordTable =
  "./models/static-retrieval-mrl-en-v1@f60985c706f192d45d218078e49e5a8b6f15283a/embeddings.q8";

let loading,
  policyPromise,
  corpus = null,
  epoch = 0;
const sources = new Map();
let previousQuery;
async function policy() {
  policyPromise ||= fetch(new URL("./recall-evidence-policy.json", import.meta.url))
    .then((response) => {
      if (!response.ok) throw Error("Recall ranking policy unavailable");
      return response.json();
    })
    .catch((error) => {
      policyPromise = null;
      throw error;
    });
  return policyPromise;
}
async function load() {
  const [encoder, tokenize, response] = await Promise.all([
    pipeline("feature-extraction", smallEncoder, { dtype: "q8", device: "wasm", local_files_only: true }),
    recallTokenizer(),
    fetch(new URL(wordTable, import.meta.url), { integrity:"sha384-erRmcJxA/d+F7eAJP1xIZHTH6E3RDpPskf2jv8X0lDBYatRetGmiUDk8ctFW9YX9" }),
  ]);
  if (!response.ok) throw Error("Local retrieval vocabulary unavailable");
  const bytes = await response.arrayBuffer();
  const dimensions = 1024,
    vocabulary = 30522;
  if (bytes.byteLength !== vocabulary * (dimensions + 4)) throw Error("Invalid retrieval table length");
  const scales = new Float32Array(bytes, 0, vocabulary);
  const table = new Int8Array(bytes, 4 * vocabulary);
  function staticVector(text, width = dimensions) {
    const result = new Float32Array(width);
    for (const token of tokenize(text)) {
      const offset = token * dimensions,
        scale = scales[token];
      for (let j = 0; j < width; j++) result[j] += table[offset + j] * scale;
    }
    let sum = 0;
    for (const x of result) sum += x * x;
    const norm = Math.sqrt(sum) || 1;
    for (let j = 0; j < width; j++) result[j] /= norm;
    return result;
  }
  return { encoder, staticVector };
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "sync") {
      epoch = data.epoch;
      const keep = new Set(data.ids);
      for (const id of sources.keys()) if (!keep.has(id)) sources.delete(id);
      for (const note of data.changed) sources.set(note.id, note);
      corpus = null;
      const [weights, models] = await Promise.all([policy(), (loading ||= load().catch(error => { loading=null; throw error; }))]);
      if (epoch !== data.epoch) throw Error("Superseded Recall snapshot");
      corpus = createEvidenceCorpus(
        data.ids.map((id) => sources.get(id)),
        weights, text => models.staticVector(text,128),
      );
      self.postMessage({ id: data.id, result: true });
      return;
    }

    const { encoder, staticVector } = await (loading ||= load().catch((error) => {
      loading = null;
      throw error;
    }));
    const prefix = data.query ? "query: " : "passage: ";
    const queryKey = data.query ? JSON.stringify(data.texts) : null;
    const cached = queryKey !== null && previousQuery?.key === queryKey;
    const result = cached ? previousQuery.vectors : [];
    for (let start = cached ? data.texts.length : 0; start < data.texts.length; start += 16) {
      const batch = data.texts.slice(start, start + 16);
      const output = await encoder(
        batch.map((text) => prefix + text),
        { pooling: "mean", normalize: true },
      );
      for (let i = 0; i < batch.length; i++) {
        result.push({
          e5: Float32Array.from(output.data.subarray(i * 384, (i + 1) * 384)),
          mrl1024: staticVector(batch[i]),
        });
      }
    }
    if (data.type === "rank") {
      previousQuery = {key:queryKey,vectors:result};
      if (!corpus || epoch !== data.epoch) throw Error("Superseded Recall snapshot");
      const exact = new Set(data.exactIDs),
        stages = [];
      const lists = data.texts.map((cue, i) =>
        scoreEvidenceCue(
          corpus,
          cue,
          data.fullQuery,
          result[i],
          data.texts.length > 1,
          exact,
          data.trace
            ? (stage) =>
                stages.push({
                  cue: i,
                  pool: stage.pool.map(({ id }) => ({ id })),
                  eligible: stage.eligible.map(({ id }) => ({ id })),
                  raw: corpus.passages.map((p) => [corpus.docs[p.doc].id, p.range.start, p.range.end]),
                })
            : undefined,
        ),
      );
      self.postMessage({ id: data.id, result: { rows: lists.some(rows => !rows.length) && !/\bor\b/iu.test(data.fullQuery) ? [] : selectRecallAlternatives(lists), stages } });
      return;
    }
    self.postMessage(
      { id: data.id, result },
      result.flatMap((r) => [r.e5.buffer, r.mrl1024.buffer]),
    );
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error?.message || error) });
  }
};
