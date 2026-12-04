import { detectFolderProposals } from "./folder-proposals.mjs";

import { embeddingRows } from "./proposal-embeddings.mjs";

self.onmessage = async ({data}) => {
  const notes = embeddingRows(data.sources);
  let vectors;
  // Small groups with common authored anchors can be reviewed without loading
  // the embedding runtime. Keep large libraries on the bounded lexical path.
  if (notes.length >= 5 && notes.length <= 150) {
    try {
      const {embedTexts} = await import("./semantic-search.js");
      const texts = notes.map(n=>n.text);
      const {rows} = await embedTexts(texts,"wasm");
      vectors = new Map(notes.map((n,i)=>[n.id,rows[i]]));
    } catch { /* The lexical detector also works when the local model is unavailable. */ }
  }
  self.postMessage(detectFolderProposals({...data,vectors}));
};
