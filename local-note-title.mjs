// Extract a short, representative phrase. The encoder ranks only words that
// occur together in authored prose; it never writes into the rich document.
import { subjectTerms } from "./organization-features.mjs";

// A dictation fallback may be the first few words before a pause.
// This check applies only to derived metadata, never an authored heading.
export function unusableGeneratedTitle(value) {
  if (typeof value !== "string") return true;
  const words = value.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  return !words.length || words.every(word => /^(?:like|so|um+|uh+|hmm*|okay|ok|well|yeah|yep|actually|basically|literally|anyway|honestly|just|really|stuff|thing|things|kind|sort|of|i|mean|think|you|know|right|and|but|that|this|it|s|the|is|a|an|to|there|we|are|what|was|when|how|then|now|sure|yes|no)$/u.test(word));
}

const boundary = /\b(?:like|um+|uh+|okay|yeah|actually|basically|literally|anyway|honestly|stuff|things?|kind of|sort of|well|know|mean|a|an|the|it['’]s|it|its|i['’]m|i['’]ve|i|we['’]re|we['’]ve|we|they|he|she|you|my|our|your|their|this|these|those|there|that|and|but|so|with|from|for|of|in|at|about|into|before|after|near|during|through|under|around|while|to|on|by|as|if|then|because|is|are|was|were|be|been|will|would|can|could|should|have|has|had|don['’]t forget|do|did|need|needs|want|going|remember|remind|me|please|soon|really|some|thoughts?|thinking|think|just|make|sure|let's|tomorrow|today|later|next|again|also)\b|[^\p{L}\p{M}\p{N}’' -]+/iu;

export function titleSource(note) {
  if (!note || note.shared !== false || note.archived || note.removed || note.hasAuthoredTitle ||
      !note.revision || !note.filingEligible || !note.bodyFingerprint) return "";
  const blocks = (note.sourceBlocks || []).filter(b => !b.code && !b.attachment && b.text);
  const size = blocks.reduce((n,b)=>n+1+b.text.length,-1);
  // Read bounded windows even for book-length imports. Drop partial words
  // (including URL fragments) before joining separate sections.
  function sample(start,end) {
    let offset=0, text="";
    for (const block of blocks) {
      if (offset>=end) break;
      const next=offset+block.text.length;
      if (next>=start) {
        text+=block.text.slice(Math.max(0,start-offset),end-offset);
        if (next<end) text+="\n";
      }
      offset=next+1;
    }
    if (start>0) text=text.replace(/^\S+/u,"");
    if (end<size) text=text.replace(/\S+$/u,"");
    return text.replace(/(?:https?:\/\/|www\.)\S+/giu, " ");
  }
  if (size <= 2000) return sample(0,size).trim();
  const middle = Math.floor(size / 2);
  return [sample(0,700),sample(middle-300,middle+300),sample(size-698,size)].join("\n").trim();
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
      if (unusableGeneratedTitle(text) || text.length > 72 || !terms.length || /^(untitled|new note|voice note)$/iu.test(text)) continue;
      const key = text.toLowerCase();
      if (!candidates.has(key)) candidates.set(key, { text, terms, count: 0 });
      candidates.get(key).count++;
    }
  }
  // Rank repeated subjects across all sections before spending the 32 encoder slots.
  const priority = item => Math.min(item.count, 4) + Math.min(item.terms.length, 3) * .25;
  const list = [...candidates.values()].sort((a,b)=>priority(b)-priority(a)).slice(0, 32);
  if (!list.length) return "";
  let scores;
  try { scores = await similarities(source, list.map(item => item.text)); }
  catch { /* Offline or interrupted model load: prefer a specific, literal phrase. */ }
  let best = -Infinity, title = "";
  list.forEach(({ text, terms, count }, index) => {
    const similarity = Number.isFinite(scores?.[index]) ? scores[index] : 0;
    const score = similarity + Math.min(terms.length, 3) * .1 + Math.min(count - 1, 3) * (terms.length > 1 ? .14 : .05)
      + (text.includes(" ") ? .1 : 0);
    if (score > best) { best = score; title = text; }
  });
  return title.replace(/^\p{Ll}/u, letter => letter.toUpperCase());
}
