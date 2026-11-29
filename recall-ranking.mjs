const stopWords = new Set(("a about again all am an and are as at be been being both but by can could did do does " +
  "each for from had has have how i if in into is it its just me might more most my no note notes of on one " +
  "or our out said say she should so some than that the their them then there these they thing this those " +
  "through to too under up us very was way we were what when where which who why will with would write " +
  "wrote you your entry entries find mention record describe remember whether").split(" "));

function terms(text) {
  const tokens = String(text || "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  return new Set(tokens.filter(token => token.length >= 3 && !stopWords.has(token))
    .map(token => token.length >= 5 ? token.replace(/(ing|ed|s)$/u, "") : token));
}

export function recallQueryCues(text) {
  const query = String(text || "").trim();
  const focus = query
    .replace(/^(?:(?:what|where|when|which)\b.{0,52}?\b(?:about|mentions?|describes?|regarding|recorded)\s*|find\s+(?:the\s+)?)/iu, "")
    .replace(/^(?:the\s+)?(?:notes?|entries)\s+(?:about|on)\s+/iu, "")
    .replace(/[.!?]+$/u, "").trim() || query;
  const clauses = focus.replace(/^both\s+/iu, "").split(/\s+(?:and|or)\s+/iu);
  return clauses.length === 2 && clauses.every(clause => terms(clause).size >= 2) ? clauses : [focus];
}

const order = (left, right) => right.score - left.score ||
  (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);

export const RECALL_RANKING = Object.freeze({floor: 0.8, minCoverage: 0.51, weight: 0.1, highFloor: 0.93});

export function rankRecallPassages(cues, candidates, exactIDs, options = RECALL_RANKING) {
  const rankings = cues.map((cue, index) => {
    const wanted = [...terms(cue)];
    if (!wanted.length) return [];
    const shortlist = candidates[index].filter(row => row.range).sort(order).slice(0, 40);
    const supported = new Set();
    const scored = shortlist.map(row => {
      const sourceTerms = terms(row.title + "\n" + row.text);
      const matches = wanted.filter(term => sourceTerms.has(term));
      matches.forEach(term => supported.add(term));
      const overlap = matches.length / wanted.length;
      return {...row, score: row.score + options.weight * overlap, cosine: row.score};
    });
    if (supported.size / wanted.length < options.minCoverage &&
        !scored.some(row => row.cosine >= options.highFloor)) return [];
    return scored.filter(row => row.cosine >= options.floor && !exactIDs.has(row.id)).sort(order);
  });

  // Give each independently useful clue its own opportunity to contribute a source.
  const selected = new Map();
  const resultLimit = 5;
  const depth = Math.max(0, ...rankings.map(rows => rows.length));
  for (let index = 0; index < depth && selected.size < resultLimit; index++) {
    for (const rows of rankings) {
      const row = rows[index];
      if (row && !selected.has(row.id) && selected.size < resultLimit) selected.set(row.id, row);
    }
  }
  return Array.from(selected.values());
}
