// Bounded features of an already eligible, attachment-free authored projection.
const MAX_TOKENS = 128;
const STOP_WORDS = new Set([
  "about", "after", "again", "also", "among", "and", "are", "because", "been", "before", "being",
  "between", "but", "can", "could", "did", "does", "each", "for", "from", "had", "has", "have",
  "her", "here", "him", "his", "how", "into", "its", "just", "more", "most", "not", "our", "out",
  "over", "she", "should", "some", "than", "that", "the", "their", "them", "then", "there", "these",
  "they", "this", "those", "through", "too", "under", "until", "was", "were", "what", "when", "where",
  "which", "while", "who", "will", "with", "would", "you", "your",
  "any", "new", "old", "note", "notes", "need", "needs", "next", "update", "meeting", "please",
  "follow", "today", "review", "later", "check", "tomorrow", "week", "again", "time", "make"
]);

function singular(term) {
  if (term.length > 5 && term.endsWith("ies")) return term.slice(0, -3) + "y";
  if (term.length > 4 && term.endsWith("s") && !/(ss|us|is)$/u.test(term)) return term.slice(0, -1);
  return term;
}

// These words can describe work in almost any folder. Their presence in a
// competing folder is insufficient to identify the subject of a second task.
const routineActions = new Set(("add adjust arrange ask bring buy call change check clean collect compare confirm contact " +
  "copy create deliver discuss document draft email file fill finalize finish fix follow gather get give have hold inspect " +
  "keep leave list log make mark measure meet move need note order organize pack perform pick plan prepare print put read " +
  "record redo remove repair repeat replace report request reserve review revise run save scan schedule send set share " +
  "show sort start store submit take talk test track try turn update use verify visit wait work write " +
  "afternoon morning noon evening night monday tuesday wednesday thursday friday saturday sunday month week year day " +
  "task step detail checklist item final first last next team group current status upcoming").split(" "));

function topical(term) {
  if (routineActions.has(term)) return false;
  for (const ending of ["ing", "ed"]) {
    if (!term.endsWith(ending)) continue;
    const base = term.slice(0, -ending.length);
    if (routineActions.has(base) || routineActions.has(base + "e") ||
        base.length > 2 && base.at(-1) === base.at(-2) && routineActions.has(base.slice(0, -1))) return false;
  }
  return true;
}

function tokens(value) {
  if (typeof value !== "string" || value.length === 0) return [];
  const found = value.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [];
  const result = [];
  const seen = new Set();
  for (const word of found) {
    const token = singular(word);
    if (STOP_WORDS.has(word) || STOP_WORDS.has(token) || seen.has(token)) continue;
    seen.add(token);
    result.push(token);
    if (result.length >= MAX_TOKENS) break;
  }
  return result;
}

function safeText(value, maxLength) {
  return typeof value === "string" ? value.slice(0, maxLength) : "";
}


export const subjectTerms = text => tokens(safeText(text, 12000)).filter(topical);
export function organizationFeatures(title, body) {
  const source = title + " " + body;
  const text = source.normalize("NFC").replace(/\s+/gu," ").trim().slice(0,1800);
  const queryTerms = tokens(source.slice(0,12000));
  return {text, queryTerms, subjects:queryTerms.filter(topical),
    evidenceTerms:tokens(safeText(title,1000)+" "+safeText(body,4000))};
}
export {safeText,tokens,topical};

// This fingerprint is only for cache reuse. The caller still validates current
// account, private ownership and exact revision at its read and write boundaries.
export async function organizationFingerprint(title,body) {
  const source = JSON.stringify([title,body]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
  return Array.from(new Uint8Array(digest),byte => byte.toString(16).padStart(2,"0")).join("");
}
export async function verifiedOrganization(title,body,cached) {
  if (cached?.fingerprint && cached.fingerprint === await organizationFingerprint(title,body)) return cached;
  return organizationFeatures(title,body);
}
