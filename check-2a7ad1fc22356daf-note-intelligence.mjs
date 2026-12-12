import { filingMarkdownSource, filingTitle } from "./check-2a7ad1fc22356daf-filing-eligibility.mjs";
import { organizationFeatures } from "./check-2a7ad1fc22356daf-organization-features.mjs";
import { markdownFilingText, markdownSourceBlocks } from "./check-2a7ad1fc22356daf-filing-text.mjs";

export const PROJECTION_VERSION = "authored-sections-v2.2";
const sentences = typeof Intl.Segmenter === "function" && new Intl.Segmenter("en", {granularity:"sentence"});
const words = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;
const normalize = text => text.normalize("NFKC").replace(/\s+/gu, " ").trim();
const common = new Set("about after again also because been could from have into more some than that their them then there these they this those were what when which will with would".split(" "));

function keyTerms(text, counts) {
  for (const match of text.toLocaleLowerCase("en").matchAll(words)) {
    const word = match[0];
    if (word.length < 3 || common.has(word)) continue;
    counts.set(word, (counts.get(word) || 0) + 1);
  }
}

// An imported paragraph may contain no sentence punctuation. Keep its model
// input bounded while preserving source offsets, including astral characters.
function* passageSpans(value) {
  const parts = sentences && value.length > 320 ? sentences.segment(value) : [{segment:value,index:0}];
  for (const part of parts) {
    let offset = 0;
    while (offset < part.segment.length) {
      let end = Math.min(offset + 420, part.segment.length);
      if (end < part.segment.length) {
        const wordBreak = part.segment.lastIndexOf(" ",end);
        if (wordBreak > offset + 210) end = wordBreak + 1;
        else if (/[\uD800-\uDBFF]/u.test(part.segment[end-1])) end--;
      }
      yield {segment:part.segment.slice(offset,end), index:part.index + offset};
      offset = end;
    }
  }
}

function projectSource(note, counts) {
  if (note.complete === false || typeof note.body !== "string" || note.archived || note.deleted || note.revoked) return null;
  const body = note.body, headings = [], path = [], passages = [];
  const blocks = note.sourceBlocks ?? markdownSourceBlocks(body);
  const eligible = blocks.flatMap(block => block.attachment && block.prose?.length
    ? block.prose.map(part => ({...part, level:0, code:block.code})) : [block]);
  for (const block of eligible) {
    const value = block.text.trim();
    if (block.level) {
      path.length = block.level - 1;
      path.push(block.attachment ? "" : normalize(value));
      if (!block.attachment && value) headings.push(path.filter(Boolean).join(" / "));
    }
    if (!value || block.attachment) continue;
    if (counts) keyTerms(value, counts);
    const heading = path.filter(Boolean);
    const raw = body.slice(block.start,block.end);
    const offset = raw.indexOf(value);
    // Formatted runs can have disjoint source spans. Keep the whole authored
    // block in that case, and use its visible text only for local inference.
    const spans = offset < 0 ? [{segment:value,index:0}] : passageSpans(value);
    for (const span of spans) {
      const text = span.segment.trim();
      if (!text) continue;
      const start = offset < 0 ? block.start : block.start + offset + span.index + span.segment.indexOf(text);
      const end = offset < 0 ? block.end : start + text.length;
      if (start >= end || end > body.length) continue;
      const before = Math.max(block.start,start-96), after = Math.min(block.end,end+96);
      passages.push({start,end,before,after,heading,text:normalize(text),code:block.code,isHeading:!!block.level});
    }
  }
  return {blocks, headings, passages};
}

export function sourcePassages(note) {
  return projectSource(note)?.passages || [];
}

export function describeNote(note, {includeFilingSource = false, imported = false} = {}) {
  const counts = new Map(), projection = projectSource(note, counts);
  if (!projection) return null;
  const {blocks, headings, passages} = projection;
  const title = normalize(String(note.authoredTitle ?? note.title ?? ""));
  const terms = [...counts].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0],"en")).slice(0,24).map(entry => entry[0]);
  const native = note.filingKind === "native";
  const organizationTitle = note.filingKind ? filingTitle(native, note.authoredTitle, imported) : title;
  const raw = note.filingRaw ?? note.body;
  const authored = note.filingText ?? (note.sourceBlocks ? blocks.map(block => block.text).join("\n").trim() :
    markdownFilingText(filingMarkdownSource(raw, native || note.filingKind !== "markdown", note.filingPath, imported)));
  const organization = organizationFeatures(organizationTitle,authored);
  return {organization, ...(includeFilingSource ? {organizationTitle,organizationSource:authored} : {}), version:PROJECTION_VERSION, noteId:note.id ?? note.noteId, revision:String(note.sourceRevision ?? note.revision ?? ""),
    title, headings:[...new Set(headings)].slice(0,32), terms, passages};
}

export function descriptorText(record) {
  return [record.title,...record.headings,...record.terms].filter(Boolean).join("\n");
}

export function passageInput(record, passage) {
  return [record.title,...passage.heading, passage.text].filter((part,i,parts) => part && (i === 0 || part !== parts[i-1])).join("\n");
}
