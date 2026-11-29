import { embedTexts } from "./semantic-search.js?v=arb-158-hybrid-ranking";

self.addEventListener("message", async function (event) {
  const request = event.data || {};
  try {
    const texts = Array.isArray(request.texts) ? request.texts : [];
    const cached = Array.isArray(request.queryVectors) ? request.queryVectors : [];
    if (!texts.length && !cached.length) throw new Error("Semantic search worker received no text");
    const vectors = texts.length ? (await embedTexts(texts, null)).rows : [];
    self.postMessage({ id: request.id, vectors: cached.concat(vectors) });
  } catch (error) {
    self.postMessage({ id: request.id, error: String(error && error.message || error) });
  }
});
