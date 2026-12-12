import {canonicalID} from "./intelligence-wire.mjs";
import { matchExistingFolder, subjectTerms } from "./folder-matcher.mjs";
import { topical } from "./organization-features.mjs";

const genericFolderWords = new Set(["admin", "archive", "archives", "document", "documents", "file", "files", "folder", "general", "home", "idea", "ideas", "important", "inbox", "life", "misc", "miscellaneous", "note", "notes", "other", "personal", "project", "projects", "task", "tasks", "todo", "unfiled", "work"]);
const genericDocumentStructureTerms = new Set(["appendix", "chapter", "content", "contents", "document", "draft", "heading", "introduction", "outline", "overview", "page", "paragraph", "part", "preface", "section", "summary", "table", "text", "title"]);
const neutralIntroductionTerms = new Set(["brief", "quick", "remind", "reminder", "short"]);
const uncertainColdStart = /\b(?:maybe|perhaps|possibly|unsure|uncertain|uncertainty|undecided|not sure|not certain|either|versus|vs\.?|could be|might be|may be|instead|rather than|unrelated|not about|not for|torn between|whether)\b/iu;

function labelWords(value) {
  return typeof value === "string" ? value.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [] : [];
}

function hasDistinctiveLabel(words) {
  return subjectTerms(words.join(" ")).some(term => topical(term) && !genericFolderWords.has(term));
}

function hasWordSequence(words, sequence, start = 0) {
  return sequence.length > 0 && sequence.every((word, index) => words[start + index] === word);
}

function startsAuthoredSentence(text, index) {
  const prefix = text.slice(0, index);
  return /(?:^|\n)[\t ]*(?:(?:[-*+]\s+)|(?:#{1,6}\s+)|(?:>\s*))?$/u.test(prefix) ||
    /[.!?]["'”’)}\]]*\s+["'“‘(\[]*$/u.test(prefix);
}

function authoredWords(text) {
  const words = [...text.matchAll(/[\p{L}\p{N}]+/gu)];
  return { words, normalized: words.map(word => word[0].normalize("NFKC").toLowerCase()) };
}

function labelOccurrences(text, { words, normalized }, sequence, leadingOnly = false) {
  const matches = [];
  for (let start = 0; start <= words.length - sequence.length; start++) {
    if (!hasWordSequence(normalized, sequence, start) ||
        (leadingOnly && !startsAuthoredSentence(text, words[start].index))) continue;
    const last = words[start + sequence.length - 1];
    const sameCue = words.slice(start + 1, start + sequence.length).every((word, offset) => {
      const before = words[start + offset];
      return /^[\t /\\>–—-]*$/u.test(text.slice(before.index + before[0].length, word.index));
    });
    if (!sameCue) continue;
    matches.push({ start: words[start].index, end: last.index + last[0].length });
  }
  return matches;
}

function sentenceEnd(text, start) {
  const rest = text.slice(start);
  const boundary = /[.!?](?:["'”’)}\]]*)(?=\s|$)|\r?\n/u.exec(rest);
  return boundary ? start + boundary.index : text.length;
}

function termsAfterLabel(opening, label) {
  const { end } = label.occurrence;
  // An entire heading can be the label. The first sentence directly below
  // it describes that heading. A weak inline cue still ends at its sentence.
  const headingBreak = /^[\t ]*[:.—–-]?[\t ]*\r?\n[\t ]*/u.exec(opening.slice(end));
  const start = headingBreak ? end + headingBreak[0].length : end;
  const labelSubjects = new Set(subjectTerms(label.words.join(" ")));
  return subjectTerms(opening.slice(start, sentenceEnd(opening, start)))
    .filter(term => !genericDocumentStructureTerms.has(term) && !labelSubjects.has(term));
}

function coldStartMatch(library, note, profiles, ordinary) {
  const { rankedCandidates } = ordinary;
  const abstain = reason => ({ status: "abstain", folderId: null, reason, rankedCandidates });
  // A caller may carry an old creation receipt alongside a newer projection.
  // Explicit placement or access metadata can only veto cold start.
  if (note.shared === true || note.archived === true || note.private === false || note.writable === false ||
      note.folderId || note.folderID || (typeof note.folderPath === "string" && note.folderPath.trim())) {
    return abstain("cold-start-ineligible-note");
  }
  const body = note.body;
  if (typeof body !== "string" || uncertainColdStart.test(body)) return abstain("cold-start-uncertain-context");
  if (!Array.isArray(library.folders)) return abstain("cold-start-no-unique-folder-label");

  const names = new Map(), paths = new Map();
  const folderLabels = library.folders.map(folder => {
    const name = labelWords(folder.name || folder.path?.split("/").pop());
    const path = labelWords(folder.path);
    if (name.length) names.set(name.join(" "), (names.get(name.join(" ")) || 0) + 1);
    if (path.length) paths.set(path.join(" "), (paths.get(path.join(" ")) || 0) + 1);
    return { folder, name, path };
  });

  const labels = folderLabels.flatMap(({ folder, name, path }) => [
    { folder, words: name, unique: names.get(name.join(" ")) === 1 },
    { folder, words: path, unique: paths.get(path.join(" ")) === 1 },
  ].filter(label => hasDistinctiveLabel(label.words)));

  // The label can lead a later sentence in the opening paragraph, but it must
  // introduce its sentence so unrelated earlier prose cannot supply context.
  const opening = body.split(/\r?\n[\t ]*\r?\n/u, 1)[0];
  const openingWords = authoredWords(opening);
  const leading = labels.filter(label => label.unique).flatMap(label => labelOccurrences(opening, openingWords, label.words, true)
    .filter(occurrence => subjectTerms(opening.slice(0, occurrence.start))
      .every(term => neutralIntroductionTerms.has(term)))
    .map(occurrence => ({ ...label, occurrence })));
  if (!leading.length) return abstain("cold-start-no-unique-folder-label");
  const longest = Math.max(...leading.map(label => label.words.length));
  const owners = new Map(leading.filter(label => label.words.length === longest).map(label => [label.folder.id, label.folder]));
  if (owners.size !== 1) return abstain("cold-start-ambiguous-folder-label");
  const folder = [...owners.values()][0];

  // An empty folder or one with a single confirmed example is still sparse.
  // Two confirmed examples use the ordinary evidence threshold.
  const profile = profiles?.folders?.get(folder.id);
  if (!profile || !Array.isArray(profile.members)) return abstain("cold-start-profile-unavailable");
  if (profile.members.length > 1 || (profiles.evidence || []).filter(entry => entry.folderId === folder.id).length > 1) return ordinary;

  const selectedLabels = leading.filter(label => label.folder.id === folder.id && label.words.length === longest);
  const bodyWords = authoredWords(body);
  // A parent or duplicate leaf inside the selected full path isn't another
  // mention. The same name appearing separately is evidence of ambiguity.
  if (labels.some(label => label.folder.id !== folder.id &&
      labelOccurrences(body, bodyWords, label.words).some(mention => !selectedLabels.some(({ occurrence }) =>
        mention.start >= occurrence.start && mention.end <= occurrence.end)))) {
    return abstain("cold-start-competing-folders");
  }

  // Count distinct topical terms only in the cue's own sentence. Structural
  // document words and vocabulary from adjacent sentences are not evidence.
  if (!selectedLabels.some(label => termsAfterLabel(opening, label).length >= 2)) return abstain("cold-start-insufficient-context");

  return { status: "matched", folderId: folder.id, reason: "cold-start-unique-folder-label", rankedCandidates };
}

export function filingFeedback(storage, accountId, onUndo) {
  const prefix = "arbor.web.filing-feedback.v1." + encodeURIComponent(accountId) + ".";
  function record(noteId, folderId, disposition, text = "") {
    if (!accountId || !noteId || !folderId || !["pending","keep","undo","manual"].includes(disposition)) return false;
    const key = prefix + encodeURIComponent(noteId) + ":" + encodeURIComponent(folderId);
    try {
      const signal = { accountId, noteId, folderId, disposition, terms:subjectTerms(text).slice(0,24), at:Date.now() };
      storage.setItem(key,JSON.stringify(signal));
      if (disposition === "undo") onUndo?.(signal);
      return true;
    } catch { return false; }
  }
  function read() {
    const signals = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key?.startsWith(prefix)) continue;
      let item;
      try { item = JSON.parse(storage.getItem(key)); } catch { continue; }
      if (item?.accountId === accountId && Array.isArray(item.terms)) signals.push(item);
    }
    return signals;
  }
  return { read, record };
}

// Reuse only the term extraction for an unchanged member revision. Membership,
// competing folders and summaries are rebuilt from each verified snapshot.
export function folderProfiles(library, feedback, cache = new Map()) {
  const account = library.snapshot.accountId;
  const signals = new Map(), entries = [], kept = new Set();
  for (const f of feedback) if (f.accountId === account) signals.set(JSON.stringify([f.noteId,canonicalID(f.folderId)]),f);
  const folders = new Map(library.folders.map(f=>[f.id,{ id:f.id, accountId:account, path:f.path, members:[], counts:new Map() }]));
  for (const e of library.evidence) {
    const folder = folders.get(e.folderId), signal = signals.get(JSON.stringify([e.id,canonicalID(e.folderId)]));
    // Without a placement receipt an older note could be an unreviewed move
    // from another browser. Only confirmed placements train a private profile.
    const explicit = ["manual","keep"].includes(signal?.disposition);
    if (!folder || e.accountId !== account || !explicit || (signal.revision && signal.revision !== e.revision)) continue;
    const key = JSON.stringify([account,e.id,e.revision,e.folderId]);
    const terms = cache.get(key) || e.organization?.subjects || subjectTerms(e.title + " " + e.text);
    cache.set(key,terms);
    kept.add(key);
    entries.push(e);
    folder.members.push({ id:e.id, terms, confirmed:explicit });
    for (const t of terms) folder.counts.set(t,(folder.counts.get(t)||0)+1);
  }
  for (const key of cache.keys()) if (!kept.has(key)) cache.delete(key);
  for (const f of folders.values()) {
    f.subjects = [...f.counts.keys()].filter(t=>f.counts.get(t)>=2 && ![...folders.values()].some(o=>o !== f && o.counts.has(t)))
      .sort((a,b)=>f.counts.get(b)-f.counts.get(a) || a.localeCompare(b)).slice(0,12);
    f.examples = f.members.map(m => ({id:m.id, overlap:m.terms.filter(t=>f.subjects.includes(t)).length}))
      .sort((a,b)=>b.overlap-a.overlap || a.id.localeCompare(b.id)).slice(0,3).map(m=>m.id);
    f.purpose = f.subjects.slice(0,4).join(", ");
    f.confidence = f.subjects.length >= 2 && f.members.length >= 2 ? "supported" : "sparse";
  }
  return { folders, evidence:entries, feedback:feedback.filter(f=>f.accountId === account) };
}

// coldStartEligible is a caller assertion backed by a current, acknowledged
// new-private-note receipt. Existing and imported notes must leave it unset.
export function adaptiveMatch(library, note, profiles, options = {}) {
  const input = { ...library, evidence:profiles.evidence, note };
  let result = matchExistingFolder(input);
  if (result.status !== "matched") {
    if (options?.coldStartEligible !== true || result.reason !== "weak-local-evidence") return result;
    result = coldStartMatch(library, note, profiles, result);
    if (result.status !== "matched") return result;
  }
  return respectCorrections(note, profiles, result);
}

function respectCorrections(note, profiles, result) {
  const terms = new Set(note.organization?.subjects || subjectTerms(note.title + " " + note.body));
  const veto = (profiles.feedback || []).some(f => canonicalID(f.folderId) === canonicalID(result.folderId) && f.disposition === "undo" &&
    f.terms.filter(t => terms.has(t)).length >= 2);
  return veto ? {status:"abstain",folderId:null,reason:"previously-corrected",rankedCandidates:result.rankedCandidates} : result;
}

// A draft preview is a hint only. It never authorizes a filing, records a
// placement or creates a synthetic receipt. Use only already-loaded material.
export async function suggestCaptureFolder(body, folders, examples, feedback, models) {
  body = body.trim().slice(0, 1800);
  if (!body || !folders.length || folders.length > 200 || uncertainColdStart.test(body) ||
      /\b(?:not|never|except|ignore|instead|or)\b/iu.test(body)) return null;
  const note = { body, title: "" };
  const words = authoredWords(body);
  const mentions = folders.filter(f => {
    const label = labelWords(f.name);
    return hasDistinctiveLabel(label) && labelOccurrences(body, words, label).length;
  });
  if (mentions.length > 1) return null;
  const profiles = { feedback, folders: new Map(folders.map(f => [f.id, {members:[]}])) };
  const terms = new Set(subjectTerms(body));
  const approved = folder => respectCorrections(note, profiles, {folderId:folder.id}).folderId ? folder : null;
  if (mentions.length === 1) return approved(mentions[0]);
  if (terms.size < 3) return null;

  // Require two distinct examples with multiple terms in common. A tie
  // is ambiguous. The stricter saved-note classifier still decides moves.
  const evidence = new Map();
  for (const {path, text} of examples()) {
    const subjects = new Set(subjectTerms(text));
    if ([...terms].filter(t => subjects.has(t)).length < 2) continue;
    if (!evidence.has(path)) evidence.set(path, new Set());
    evidence.get(path).add([...subjects].sort().join(" "));
  }
  const supported = folders.filter(f => evidence.get(f.path)?.size >= 2);
  if (supported.length) return supported.length === 1 ? approved(supported[0]) : null;
  const result = await scoreFolderNames({folders}, note, profiles, {}, models);
  return folders.find(f => f.id === result.folderId) || null;
}

// Only eligible new notes reach this path, after the deterministic matcher
// found neither confirmed evidence nor a leading folder cue. Scores are cosine
// similarities, not probabilities. Never break a tie with a folder's ordering.
export async function semanticFolderMatch(library, note, profiles, prior, models) {
  if (prior.reason !== "cold-start-no-unique-folder-label") return prior;
  return scoreFolderNames(library, note, profiles, prior, models);
}

async function scoreFolderNames(library, note, profiles, prior, models) {
  if (!models) return prior;
  const body = note.body;
  if (!body || body.length > 1800 || uncertainColdStart.test(body) ||
      /[?]|\b(?:not|never|except|ignore|instead|another topic|separately|unrelated|also|or)\b/iu.test(body)) return prior;
  const subjects = note.organization?.subjects ?? subjectTerms(body);
  if (subjects.length < 3) return prior;
  // A useful label can itself be a routine action (e.g. Running).
  const choices = library.folders.filter(folder => labelWords(folder.name).some(word =>
    word.length >= 3 && !genericFolderWords.has(word) && !genericDocumentStructureTerms.has(word)));
  if (!choices.length || choices.length > 64) return prior;
  const names = choices.map(folder => folder.name);
  const words = authoredWords(body);
  const mentioned = choices.filter(folder => labelOccurrences(body, words, labelWords(folder.name)).length);
  if (mentioned.length > 1) return prior;
  const best = (scores, floor, margin) => {
    if (scores?.length !== names.length || !scores.every(Number.isFinite)) return -1;
    const highest = Math.max(...scores);
    const index = scores.indexOf(highest);
    return highest >= floor && scores.every((score, i) => i === index || highest - score >= margin) ? index : -1;
  };
  try {
    const index = best(await models.staticScores(body, names), .20, .05);
    if (index < 0) return prior;
    const folder = choices[index];
    const profile = profiles.folders.get(folder.id);
    if (!profile || profile.members.length >= 2 || (mentioned.length && mentioned[0] !== folder)) return prior;
    // Require at least two other topic words to support the label; repeating
    // the label or including it incidentally is not independent support.
    const label = new Set(subjectTerms(folder.name));
    const terms = subjects.filter(term => !label.has(term) && !genericDocumentStructureTerms.has(term));
    if (terms.length < 2) return prior;
    const support = await models.staticScores(folder.name, terms);
    if (support.filter(score => Number.isFinite(score) && score >= .15).length < 2) return prior;
    // A second task can be hidden inside a long high-scoring note.
    const parts = body.split(/(?:[.;!\n]+|\b(?:and then|then|and|but)\b)/iu).filter(part => subjectTerms(part).length >= 2);
    if (parts.length > 6) return prior;
    if (parts.length > 1) {
      for (const part of parts) {
        const scores = await models.staticScores(part, names);
        if (scores.length !== names.length || !scores.every(Number.isFinite)) return prior;
        const other = best(scores, .20, .05);
        if (other >= 0 && other !== index) return prior;
      }
    }
    // A second model sees the original prose and all competing names. A
    // disagreement, missing weights or close alternative means no move.
    if (best(await models.contextScores(body, names), .81, .028) !== index) return prior;
    return respectCorrections(note, profiles, {
      status: "matched", folderId: folder.id, reason: "local-models-agree", rankedCandidates: prior.rankedCandidates
    });
  } catch { return prior; }
}
