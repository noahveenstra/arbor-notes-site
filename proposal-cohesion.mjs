// Colours, relative positions and routine steps can support a subject named by
// other evidence. On their own they make unrelated projects look alike.
const modifiers = new Set((
  "black blue brown gold gray green grey orange pink purple red silver white yellow big little large small high low light dark warm cold hot cool " +
  "sample around beside before after below above near inside outside final first last middle second next new old left right better enough " +
  "water day morning early late front back dry wet short long loose clear print return count"
).split(" "));

const membershipKey = members => JSON.stringify([...members].map(item => item.note.id).sort());

function countTerms(members) {
  const counts = new Map();
  for (const item of members) {
    for (const term of item.terms) counts.set(term, (counts.get(term) || 0) + 1);
  }
  return counts;
}

function smallLibraryGroups(groups, postings) {
  const candidates = new Map(groups);
  for (const [anchor, members] of postings) {
    if (members.size < 3 || modifiers.has(anchor)) continue;
    const counts = countTerms(members);
    const corroboration = new Set();
    for (const member of members) {
      const peerTerm = [...member.terms].find(term => term !== anchor && !modifiers.has(term) && counts.get(term) > 1);
      if (!peerTerm) {
        corroboration.clear();
        break;
      }
      corroboration.add(peerTerm);
    }
    if (corroboration.size < 2) continue;
    const key = membershipKey(members);
    if (!candidates.has(key)) candidates.set(key, { items: members, key, terms: [anchor, ...corroboration] });
  }
  return [...candidates.values()];
}

// One cosine matrix serves both semantic clustering and membership review.
// Large libraries and missing or invalid vectors use the lexical detector.
export function proposalSimilarities(items, vectors) {
  if (!vectors || items.length < 3 || items.length > 150) return null;
  const rows = items.map(item => vectors.get(item.note.id));
  if (rows.some(row => row?.length !== 384 || !row.every(Number.isFinite))) return null;
  const matrix = rows.map(() => new Float64Array(rows.length));
  for (let i = 0; i < rows.length; i++) {
    matrix[i][i] = 1;
    for (let j = 0; j < i; j++) {
      let dot = 0;
      for (let k = 0; k < rows[i].length; k++) dot += rows[i][k] * rows[j][k];
      matrix[i][j] = matrix[j][i] = dot;
    }
  }
  return matrix;
}

// A narrow group needs corroboration from individual peers. In a broad
// project the same member can instead be supported by multiple related terms
// spread across different peers.
function supported(fit) {
  if (fit.ambiguous) return false;
  if (fit.outsideCore && fit.second < .88) return false;
  if (fit.strongAnchor || fit.pairedAnchors && fit.second >= .79) return true;
  if (fit.peers <= 3) {
    return fit.margin >= .04 && (fit.matches >= 3 || fit.second >= .855 && (fit.repeated || fit.matches >= 2));
  }
  if (fit.second < .80) return false;
  return fit.matches >= 3 && fit.margin >= .01 ||
    fit.matches >= 2 && fit.second >= .83 && fit.margin >= .025 ||
    !fit.missingAnchor && fit.repeated && fit.second >= .835 && fit.margin >= .04 ||
    fit.second >= .872 && fit.margin >= .07;
}

export function cohesiveCandidates(items, groups, similarities, postings, profiles = []) {
  if (items.length <= 6) return smallLibraryGroups(groups, postings);
  if (!similarities) return [...groups.values()];
  const establishedTerms = new Set(profiles.flatMap(profile => [...profile.counts].filter(([, n]) => n >= 2).map(([term]) => term)));
  const index = new Map(items.map((item, i) => [item, i]));
  const baseline = similarities.map(row => Float64Array.from(row).sort()[Math.floor(row.length * .22)]);
  const summaries = new WeakMap();
  function summary(members) {
    if (!summaries.has(members)) summaries.set(members, { counts: countTerms(members), fits: new Map() });
    return summaries.get(members);
  }

  // Leave the item out of its own evidence. A representative term must occur
  // mainly in this group; a common modifier cannot explain a membership.
  function fit(item, members) {
    const { counts, fits } = summary(members);
    if (fits.has(item)) return fits.get(item);
    const included = members.has(item) ? 1 : 0;
    const peers = members.size - included;
    let matches = 0, peak = 0, repeatedTerms = 0, anchor = false;
    const jointlySupported = new Set(), evidenceTerms = [];
    for (const term of item.terms) {
      if (modifiers.has(term)) continue;
      const count = (counts.get(term) || 0) - included;
      if (count <= 0 || count < .5 * Math.max(1, postings.get(term).size - 1)) continue;
      matches++;
      evidenceTerms.push(term);
      for (const peer of postings.get(term)) if (peer !== item && members.has(peer)) jointlySupported.add(peer);
      peak = Math.max(peak, count);
      if (count >= 2) repeatedTerms++;
      if (count >= Math.max(2, peers * .6)) anchor = true;
    }
    const required = Math.max(3, Math.ceil(peers * .78));
    const missingAnchor = [...counts].some(([term, count]) =>
      count >= required && !item.terms.has(term) && !modifiers.has(term));
    const i = index.get(item);
    let first = -Infinity, second = -Infinity, sum = 0;
    for (const peer of members) {
      if (peer === item) continue;
      const similarity = similarities[i][index.get(peer)];
      sum += similarity;
      if (similarity >= first) { second = first; first = similarity; }
      else if (similarity > second) second = similarity;
    }
    const margin = sum / Math.max(1, peers) - baseline[i];
    const outsideCore = peers >= 5 && [...counts].some(([term, count]) =>
      count === peers && !item.terms.has(term) && !modifiers.has(term)) && peak * 2 < peers;
    // One nearly universal subject plus a separate peer term can
    // corroborate a logistics note even when the whole library is topical.
    const pairedAnchors = anchor && repeatedTerms >= 2 ||
      peak >= required && matches >= 2 && second >= .84;
    // Repeated words borne by exactly the same peers may be a single
    // phrase. It supplies one piece of context, regardless of its length.
    const ambiguous = evidenceTerms.length >= 2 && repeatedTerms >= 2 && peers >= 5 && jointlySupported.size === peak && peak * 2 < peers && second < .85 ||
      evidenceTerms.length === 1 && establishedTerms.has(evidenceTerms[0]) ||
      peers <= 3 && missingAnchor && evidenceTerms.length === 1 && second < .83;
    const result = { ambiguous, matches, repeated: repeatedTerms > 0, peers, second, margin, missingAnchor, outsideCore,
      pairedAnchors, majority: peak * 2 >= peers,
      strongAnchor: anchor && margin >= .058 && second >= .815 };
    fits.set(item, result);
    return result;
  }

  const candidates = new Map(), studied = new Set();
  function add(members) {
    if (members.size < 2) return;
    const key = membershipKey(members);
    if (studied.has(key)) return;
    studied.add(key);
    if (members.size >= 4) {
      const clean = new Set([...members].filter(item => {
        const vote = fit(item, members);
        // Merging two cores must not turn a single incidental word
        // into membership when the whole note is a weak peer of the union.
        if (vote.ambiguous) return false;
        if (vote.outsideCore && vote.second < .88) return false;
        if (vote.matches < 2 && !vote.majority && (vote.second < .835 || vote.margin < .04)) return false;
        return vote.strongAnchor || vote.pairedAnchors || !vote.missingAnchor || vote.matches >= 2 || vote.second >= .87;
      }));
      if (clean.size < members.size) {
        if (clean.size >= 3) add(clean);
        return;
      }
    }
    const counts = [...summary(members).counts];
    const terms = counts.filter(([term, count]) =>
      count >= Math.max(2, Math.ceil(members.size * .25)) && count >= .5 * postings.get(term).size)
      .sort(([a, n], [b, m]) => m - n || postings.get(a).size - postings.get(b).size || a.localeCompare(b))
      .map(([term]) => term);
    if (!terms.length || !counts.some(([term, count]) => term !== terms[0] && count >= 2 && !modifiers.has(term))) return;
    candidates.set(key, { items: members, key, terms, affinity: groups.get(key)?.affinity });
  }

  const seeds = new Map([...groups].map(([key, group]) => [key, group.items]));
  for (const [term, members] of postings) {
    if (!modifiers.has(term) && members.size >= 3) seeds.set(membershipKey(members), members);
  }
  // A dense, ambiguous library can produce quadratic alternatives. Abstain
  // as a whole if this exceeds the worker's bounded review budget.
  if (seeds.size > 512) return [];
  for (const seed of seeds.values()) {
    if (seed.size === 2) { add(seed); continue; }
    const core = new Set([...seed].filter(item => supported(fit(item, seed))));
    if (core.size < 3) continue;
    add(core);
    const extended = new Set(core);
    for (const item of items) {
      if (core.has(item)) continue;
      const vote = fit(item, core);
      if (supported(vote) && (vote.repeated || vote.matches >= 3 || vote.second >= .87)) extended.add(item);
    }
    add(extended);
  }

  // A subproject can use different words from its parent. Join it only if it
  // has its own independent peer support and an explicit link to the parent.
  if (candidates.size > 256) return [];
  const initial = [...candidates.values()];
  const connected = initial.filter(group => group.items.size >= 3 &&
    [...group.items].every(item => supported(fit(item, group.items))));
  for (const root of initial) {
    if (root.items.size < 4) continue;
    const anchors = root.terms.slice(0, 3).filter(term => !modifiers.has(term));
    for (const child of connected) {
      if (child.items.size > root.items.size) continue;
      const extra = [...child.items].filter(item => !root.items.has(item));
      if (!extra.length || ![...child.items].some(item => anchors.some(term => item.terms.has(term)))) continue;
      if (extra.some(item => fit(item, root.items).second < .79)) continue;
      add(new Set([...root.items, ...extra]));
      if (studied.size > 2048) return [];
    }
  }
  return [...candidates.values()];
}
