// Extract a short, representative phrase. The encoder ranks only words that
// occur together in authored prose; it never writes into the rich document.
import { subjectTerms } from "./check-f36449893becbcb9-organization-features.mjs";

const boundary = /\b(?:a|an|the|it['’]s|it|its|i['’]m|i['’]ve|i|we['’]re|we['’]ve|we|they|he|she|you|my|our|your|their|this|these|those|there|that|and|but|so|with|from|for|of|in|at|about|into|before|after|near|during|through|under|around|while|to|on|by|as|if|then|because|is|are|was|were|be|been|will|would|can|could|should|have|has|had|don['’]t forget|do|did|need|needs|want|going|remember|remind|me|please|soon|really|some|thoughts?|thinking|think|just|make|sure|let's|tomorrow|today|later|next|again|also)\b|[^\p{L}\p{M}\p{N}’' -]+/iu;

export function titleSource(note) {
  if (!note || note.shared !== false || note.archived || note.removed || note.hasAuthoredTitle ||
      !note.revision || !note.filingEligible || !note.bodyFingerprint) return "";
  let source = "";
  for (const block of note.sourceBlocks || []) {
    if (block.code || block.attachment) continue;
    source += block.text.slice(0, 2000 - source.length).replace(/(?:https?:\/\/|www\.)\S+/giu, " ") + "\n";
    if (source.length >= 2000) break;
  }
  return source.trim();
}

export async function localNoteTitle(source, similarities) {
  const candidates = new Map();
  const phrases = source.split(boundary);
  // Keep short linked concepts together, such as "dinner with Sam".
  for (const part of source.split(/[.!?;,\n]/u)) {
    const linked = part.trim().match(/^(?:the )?([\p{L}\p{N}-]+(?: [\p{L}\p{N}-]+)? (?:with|of|for) [\p{L}\p{N}-]+(?: [\p{L}\p{N}-]+)?)(?: at \d.*)?$/iu);
    if (linked && subjectTerms(linked[1]).length >= 2) phrases.push(linked[1]);
  }
  for (const part of phrases) {
    const phrase = part.trim().replace(/^[-'’ ]+|[-'’ ]+$/gu, "").replace(/\s+/gu, " ");
    if (!phrase || !/\p{L}/u.test(phrase)) continue;
    const words = phrase.split(" ");
    for (let offset = 0; offset < words.length; offset += 5) {
      const text = words.slice(offset, offset + 5).join(" ");
      const terms = subjectTerms(text);
      if (text.length > 72 || !terms.length || /^(untitled|new note|voice note)$/iu.test(text)) continue;
      const key = text.toLowerCase();
      if (!candidates.has(key)) candidates.set(key, { text, terms, count: 0 });
      candidates.get(key).count++;
    }
    if (candidates.size >= 32) break;
  }
  const list = [...candidates.values()].slice(0, 32);
  if (!list.length) return "";
  let scores;
  try { scores = await similarities(source, list.map(item => item.text)); }
  catch { /* Offline or interrupted model load: prefer a specific, literal phrase. */ }
  let best = -Infinity, title = "";
  list.forEach(({ text, terms, count }, index) => {
    const similarity = Number.isFinite(scores?.[index]) ? scores[index] : 0;
    const score = similarity + Math.min(terms.length, 3) * .1 + Math.min(count - 1, 2) * .06
      + (text.includes(" ") ? .1 : 0);
    if (score > best) { best = score; title = text; }
  });
  return title.replace(/^\p{Ll}/u, letter => letter.toUpperCase());
}
