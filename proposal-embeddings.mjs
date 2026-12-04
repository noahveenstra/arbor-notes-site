// Quantized inference depends on the other inputs in a batch. Canonical order
// and whitespace keep the same authored library stable across its storage forms.
export function embeddingRows(sources) {
  const rows = [];
  for (const {projection,folderId} of sources.values()) {
    if (folderId) continue;
    const text = projection.organization?.text ?? (projection.title + " " + projection.body).normalize("NFC").replace(/\s+/gu," ").trim().slice(0,1800);
    if (text) rows.push({id:projection.id,text});
  }
  return rows.sort((a,b)=>a.id<b.id ? -1 : a.id>b.id ? 1 : 0);
}
