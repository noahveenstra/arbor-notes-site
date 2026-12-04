// Each frequent content word can carry more than one meaning. A second
// embedding describes the surrounding activity with those anchors removed.
import {subjectTerms} from "./folder-matcher.mjs";
export function contextRows(rows) {
  const counts = new Map();
  for (const row of rows) for (const term of subjectTerms(row.text)) counts.set(term,(counts.get(term)||0)+1);
  const normalized = new Map();
  return rows.map(row=>({ id:row.id, text:row.text.replace(/[\p{L}\p{N}]+/gu,word=>{
    if (!normalized.has(word)) normalized.set(word, subjectTerms(word)[0]);
    const term = normalized.get(word);
    return counts.get(term) >= Math.max(3,Math.ceil(rows.length*.045)) ? "" : word;
  }).replace(/\s+/gu," ").trim() || row.text }));
}
