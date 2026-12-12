import { sourcePassages } from "./check-622145cfd2713f3a-note-intelligence.mjs";

export const key = text => text.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();

const name = String.raw`\p{Lu}[\p{L}.'’-]*(?: \p{Lu}[\p{L}.'’-]*){0,4}`;
const speaker = new RegExp(String.raw`^(?:Speaker|Author|Source|By):\s*(${name})\s*$`, "mu");
const direct = new RegExp(String.raw`^(${name}) (?:said|wrote|asked|says|writes|argued|told me)\b`, "u");
const credit = new RegExp(String.raw`\s[—–-]\s*(${name})\s*$`, "u");

// A syntactic hint for the reader, never an assignment of authorship.
// Even a passage containing both a quotation and an "I" is ambiguous.
function voiceHint(text, blockQuote, source) {
  const reported = direct.exec(text)?.[1];
  const quoted = blockQuote || /["“”«»„‘]|(?:^|\s)'[^']+'/u.test(text);
  const named = reported && !/^(?:I|You|They|He|She|It|We|Who|Someone)$/u.test(reported);
  const attribution = named ? reported : quoted && (credit.exec(text)?.[1] || source);
  if (attribution) return { voice: "attributed", attribution };
  if (quoted) return { voice: "quoted" };
  if (source || /\b(?:said|says|wrote|writes|told me|according to|quoted|argued|suggested that)\b/iu.test(text)) {
    return { voice: "unknown" };
  }
  return { voice: /\b(?:I|my|me|myself|we|our|us)\b/iu.test(text) ? "first-person" : "unknown" };
}

export function* discoveryPassages(note) {
  // Bound Markdown parsing and candidate work for a single very long import.
  // Only whole, addressable passages can be nominated.
  const body = note.body.slice(0, 128 * 1024);
  let source, count = 0;
  for (const part of sourcePassages({ body })) {
    if (part.isHeading) source = undefined;
    if (part.isHeading || part.code || part.end - part.start > 420) continue;
    if (part.end === body.length && body.length !== note.body.length) continue;
    const excerpt = body.slice(part.start, part.end);
    const byline = speaker.exec(excerpt);
    if (byline) { source = byline[1]; continue; }
    if (excerpt.length < 16 || /`|\[\[|\uFFFC/u.test(excerpt) || /https?:\/\//iu.test(part.text) ||
        /^(?:reference only|source|speaker|author|context):/iu.test(part.text)) continue;
    const prefix = body.slice(Math.max(0, part.start - 420), part.start).split("\n").at(-1);
    // A sentence can begin mid-quotation in a long block.
    const blockQuote = /^\s*>/mu.test(excerpt) || /^\s*>/u.test(prefix) || /[“"«][^”"»]*$/u.test(prefix);
    const headings = part.heading.filter(label => label.length <= 60 && /^\p{L}[\p{L}\p{M}\p{N} '’–-]+$/u.test(label));
    const passage = { noteId: note.noteId, heading: key(headings.at(-1) || ""), excerpt,
      start: part.start, end: part.end, ...voiceHint(part.text, blockQuote, source) };
    source = undefined;
    yield { passage, text: part.text, headings };
    if (++count >= 96) break;
  }
}
