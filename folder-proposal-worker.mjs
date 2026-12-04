import { detectFolderProposals } from "./folder-proposals.mjs";

import { contextRows } from "./proposal-context.mjs";
import { embeddingRows } from "./proposal-embeddings.mjs";

self.onmessage = async ({data}) => {
  const notes = embeddingRows(data.sources);
  let vectors, contextVectors;
  // Use two local views of the same authored text. Common project names can
  // otherwise make unrelated activities appear to be a single topic.
  if (notes.length >= 3 && notes.length <= 150) {
    try {
      const {embedTexts} = await import("./semantic-search.js");
      const texts = notes.map(n=>n.text);
      const {rows} = await embedTexts(texts,"wasm");
      vectors = new Map(notes.map((n,i)=>[n.id,rows[i]]));
      const context = contextRows(notes);
      if (context.every((row,i) => row.text === texts[i])) contextVectors = vectors;
      else {
        const embedded = await embedTexts(context.map(row => row.text),"wasm");
        contextVectors = new Map(notes.map((n,i) => [n.id,embedded.rows[i]]));
      }
    } catch { /* The lexical detector also works when the local model is unavailable. */ }
  }
  self.postMessage(detectFolderProposals({...data,vectors,contextVectors}));
};
