const MAX_FOLDERS = 200;
const MAX_EVIDENCE_RECORDS = 400;
const MAX_QUERY_CHARS = 12_000;
const MAX_EVIDENCE_CHARS = 4_000;
const MAX_TOKENS = 128;
const MAX_RETURNED_CANDIDATES = 5;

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

// Explicit alternatives are a poor basis for a move even if one option is
// described using more of a folder's vocabulary than the other.
const unresolvedChoice = /\b(?:undecided|unresolved|unsure|uncertain|either|whether|versus|vs\.?|torn between|(?:choose|choosing|decide|deciding|choice|split) between|not (?:sure|clear|decided)|(?:could|might) (?:also )?(?:be|belong|fit|go) (?:in|under)|which (?:folder|project|team)|(?:belongs?|file|filing|put) (?:it )?(?:in|under) .{1,55} or)\b/iu;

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

function abstain(reason, rankedCandidates) {
  return {
    status: "abstain",
    folderId: null,
    reason,
    rankedCandidates: rankedCandidates || []
  };
}

// The caller supplies a complete, current account snapshot and only authored title/body
// projections. A folder label can improve rank, but a move also needs corroboration
// from different notes already in that folder. This function performs no I/O.
export function matchExistingFolder(input) {
  const value = input && typeof input === "object" ? input : {};
  const folders = Array.isArray(value.folders) ? value.folders : [];
  const evidence = Array.isArray(value.evidence) ? value.evidence : [];
  const { snapshot, note } = value;
  const identified = value => typeof value === "string" && value.trim().length > 0;
  if (snapshot?.complete !== true || !identified(snapshot.id) || !identified(snapshot.accountId) ||
      !note || note.accountId !== snapshot.accountId || !identified(note.id) || !identified(note.revision) ||
      typeof note.body !== "string" || typeof note.title !== "string") return abstain("unverified-snapshot");
  const noteText = note.title + " " + note.body;
  if (folders.length > MAX_FOLDERS) return abstain("too-many-folders");
  if (evidence.length > MAX_EVIDENCE_RECORDS) return abstain("too-many-evidence-records");
  if (noteText.length > MAX_QUERY_CHARS) return abstain("invalid-or-oversized-note");
  if (unresolvedChoice.test(noteText) || /\bor\b/iu.test(noteText) && /[?]/u.test(noteText)) return abstain("unsettled-alternative");
  if (folders.length === 0) return abstain("no-existing-folders");

  const identities = new Set();
  const profiles = [];
  for (const folder of folders) {
    const id = folder && typeof folder.id === "string" ? folder.id.trim() : "";
    if (!id || identities.has(id) || folder.accountId !== snapshot.accountId) return abstain("invalid-folder-identities");
    identities.add(id);
    const pathTerms = new Set(tokens(safeText(folder.path, MAX_EVIDENCE_CHARS) + " " + safeText(folder.name, 500)));
    profiles.push({
      id,
      path: safeText(folder.path, MAX_EVIDENCE_CHARS),
      name: safeText(folder.name, 500),
      pathTerms,
      evidenceTerms: new Set(),
      signatures: new Set(),
      evidenceRecords: []
    });
  }

  const profileById = new Map(profiles.map(function (profile) { return [profile.id, profile]; }));
  const evidenceIds = new Set();
  for (const entry of evidence) {
    if (!entry || entry.accountId !== snapshot.accountId || !identified(entry.id) || !identified(entry.revision) ||
        evidenceIds.has(entry.id) || entry.id === note.id || typeof entry.text !== "string" ||
        typeof entry.title !== "string") return abstain("unverified-evidence");
    evidenceIds.add(entry.id);
    const profile = profileById.get(entry.folderId);
    if (!profile) return abstain("unknown-evidence-folder");
    const text = safeText(entry.title, 1_000) + " " + safeText(entry.text, MAX_EVIDENCE_CHARS);
    const recordTerms = new Set(tokens(text));
    // Copies of one note cannot independently corroborate a placement.
    const signature = [...recordTerms].sort().join(" ");
    if (!signature || profile.signatures.has(signature)) continue;
    profile.signatures.add(signature);
    profile.evidenceRecords.push(recordTerms);
    for (const token of recordTerms) profile.evidenceTerms.add(token);
  }

  const queryTerms = tokens(noteText);
  if (queryTerms.length < 3) return abstain("too-little-content");

  const documentFrequency = new Map();
  for (const profile of profiles) {
    const terms = new Set([...profile.pathTerms, ...profile.evidenceTerms]);
    for (const term of terms) documentFrequency.set(term, (documentFrequency.get(term) || 0) + 1);
  }
  const weights = new Map(queryTerms.map(function (term) {
    const frequency = documentFrequency.get(term) || 0;
    const weight = 1 + Math.log(1 + (profiles.length - frequency + 0.5) / (frequency + 0.5));
    return [term, weight];
  }));
  const totalWeight = Array.from(weights.values()).reduce(function (sum, weight) { return sum + weight; }, 0);

  const ranked = profiles.map(function (profile) {
    const matchedTerms = queryTerms.filter(function (term) {
      return profile.pathTerms.has(term) || profile.evidenceTerms.has(term);
    });
    const evidenceTerms = matchedTerms.filter(function (term) { return profile.evidenceTerms.has(term); });
    const pathTerms = matchedTerms.filter(function (term) { return profile.pathTerms.has(term); });
    const matchedWeight = matchedTerms.reduce(function (sum, term) { return sum + weights.get(term); }, 0);
    return {
      folderId: profile.id,
      name: profile.name,
      path: profile.path,
      score: totalWeight ? Number((matchedWeight / totalWeight).toFixed(4)) : 0,
      matchedTerms: matchedTerms,
      evidenceTerms: evidenceTerms,
      pathTerms: pathTerms
    };
  }).sort(function (left, right) {
    if (right.score !== left.score) return right.score - left.score;
    return left.folderId < right.folderId ? -1 : left.folderId > right.folderId ? 1 : 0;
  });

  const best = ranked[0];
  const runnerUp = ranked[1];
  const margin = best.score - (runnerUp ? runnerUp.score : 0);
  const rankedCandidates = ranked.slice(0, MAX_RETURNED_CANDIDATES).map(function (candidate) {
    return {
      folderId: candidate.folderId,
      name: candidate.name,
      path: candidate.path,
      score: candidate.score,
      matchedTerms: candidate.matchedTerms,
      evidenceTerms: candidate.evidenceTerms,
      pathTerms: candidate.pathTerms
    };
  });

  if (best.matchedTerms.length < 2 || best.evidenceTerms.length < 1 || best.score < 0.22) {
    return abstain("weak-local-evidence", rankedCandidates);
  }
  if (margin < 0.12) return abstain("ambiguous-top-folders", rankedCandidates);

  function evidenceSupport(profile) {
    let strongest = 0;
    let supportingRecords = 0;
    let contrastingRecord = false;
    for (const recordTerms of profile.evidenceRecords) {
      const matched = queryTerms.filter(term => recordTerms.has(term));
      const distinctive = matched.filter(term => topical(term) && documentFrequency.get(term) === 1);
      strongest = Math.max(strongest, distinctive.length);
      if (distinctive.length) supportingRecords++;
      // A second subject can share vocabulary with the leader. A distinctive
      // anchor alongside another relevant term still supports that destination.
      if (distinctive.length && matched.length >= 2) contrastingRecord = true;
    }
    return { strongest, supportingRecords, contrastingRecord };
  }

  const supportById = new Map(profiles.map(profile => [profile.id, evidenceSupport(profile)]));
  const bestSupport = supportById.get(best.folderId);
  const competingSupport = ranked.slice(1).some(candidate => {
    const support = supportById.get(candidate.folderId);
    if (support.strongest >= 2 || support.supportingRecords >= 2) return true;
    if (support.contrastingRecord && candidate.score >= best.score * 0.35) return true;
    return candidate.evidenceTerms.length >= 2 && candidate.score >= best.score * 0.65;
  });
  if (bestSupport.strongest < 2 || bestSupport.supportingRecords < 2) {
    return abstain(competingSupport ? "competing-local-evidence" : "non-distinctive-local-evidence", rankedCandidates);
  }
  if (competingSupport) return abstain("competing-local-evidence", rankedCandidates);

  // A long, well-supported task can hide a shorter second task in the total
  // score. Check the clauses for evidence of a competing destination. An
  // unfamiliar detail alone supplies no evidence of another destination.
  const leader = profileById.get(best.folderId);
  const clauses = noteText.split(/(?:[.;!?\n]+|\b(?:and then|then|also|before|after|while|and)\b)/iu)
    .map(tokens).filter(terms => terms.length >= 2);
  if (clauses.length > 1) {
    for (const terms of clauses) {
      for (const other of profiles) {
        if (other === leader) continue;
        const independent = terms.some(term => topical(term) && documentFrequency.get(term) === 1 && other.evidenceTerms.has(term) && !leader.evidenceTerms.has(term));
        if (independent) return abstain("competing-action", rankedCandidates);
      }
    }
  }
  return {
    status: "matched",
    folderId: best.folderId,
    reason: "clear-local-evidence",
    rankedCandidates: rankedCandidates
  };
}

// Folder proposals and private profiles use the same bounded vocabulary as filing.
export const subjectTerms = text => tokens(safeText(text, MAX_QUERY_CHARS)).filter(topical);
