import {safeText,tokens,topical,organizationFeatures} from "./organization-features.mjs";
export {subjectTerms} from "./organization-features.mjs";
const MAX_FOLDERS = 200;
const MAX_EVIDENCE_RECORDS = 400;
const MAX_QUERY_CHARS = 12_000;
const MAX_EVIDENCE_CHARS = 4_000;
const MAX_RETURNED_CANDIDATES = 5;

// Explicit alternatives are a poor basis for a move even if one option is
// described using more of a folder's vocabulary than the other.
const unresolvedChoice = /\b(?:undecided|unresolved|unsure|uncertain|either|whether|versus|vs\.?|torn between|(?:choose|choosing|decide|deciding|choice|split) between|not (?:sure|clear|decided)|(?:could|might) (?:also )?(?:be|belong|fit|go) (?:in|under)|which (?:folder|project|team)|(?:belongs?|file|filing|put) (?:it )?(?:in|under) .{1,55} or)\b/iu;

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
    const recordTerms = new Set((entry.organization || organizationFeatures(entry.title,entry.text)).evidenceTerms);
    // Copies of one note cannot independently corroborate a placement.
    const signature = [...recordTerms].sort().join(" ");
    if (!signature || profile.signatures.has(signature)) continue;
    profile.signatures.add(signature);
    profile.evidenceRecords.push(recordTerms);
    for (const token of recordTerms) profile.evidenceTerms.add(token);
  }

  const queryTerms = (note.organization || organizationFeatures(note.title,note.body)).queryTerms;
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
  let totalWeight = Array.from(weights.values()).reduce(function (sum, weight) { return sum + weight; }, 0);

  // A long transcript can overlap a folder on dozens of unrelated words.
  // Limit each term to its strongest *local* support: a match within one
  // example is more useful than vocabulary pooled across a large folder.
  const passages = note.body.split(/[.!?;\n]+/u).map(tokens).filter(t=>t.length>=2);
  const coverage = new Map();
  for (const part of passages) for (const t of part) coverage.set(t,1+(coverage.get(t)||0));
  if (passages.length>=4) {
    for (const t of queryTerms) {
      // Repetition across many contexts is not independent evidence.
      weights.set(t,weights.get(t)/Math.sqrt(Math.max(1,coverage.get(t)||0)));
    }
    totalWeight = [...weights.values()].reduce((sum,w)=>sum+w,0);
  }
  const ranked = profiles.map(function (profile) {
    const matchedTerms = queryTerms.filter(function (term) {
      return profile.pathTerms.has(term) || profile.evidenceTerms.has(term);
    });
    const evidenceTerms = matchedTerms.filter(function (term) { return profile.evidenceTerms.has(term); });
    const pathTerms = matchedTerms.filter(function (term) { return profile.pathTerms.has(term); });
    const weightOf = terms => terms.reduce((sum,term)=>sum+weights.get(term),0);
    const pooled = weightOf(matchedTerms);
    const strongest = profile.evidenceRecords.reduce((high,record)=>Math.max(high,
      weightOf(matchedTerms.filter(t=>record.has(t)||profile.pathTerms.has(t)))),0);
    const matchedWeight = passages.length>=4 ? .25*pooled + .75*strongest : pooled;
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
