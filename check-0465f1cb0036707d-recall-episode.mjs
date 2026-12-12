const requests = /\b(?:ask(?:s|ed)?|request(?:s|ed)?|suggest(?:s|ed|ion)?|recommend(?:s|ed|ation)?|propos(?:e[sd]?|al)|want(?:s|ed)?|thought we should)\b/iu;
const actionQuestion = /\b(?:what (?:did I|did we) (?:change|do|try|decide)|(?:which|what) (?:change|adjustment) (?:did I|did we)|how (?:did I|did we) (?:respond|react|follow up|try))\b/iu;
const outcomeQuestion = /\b(?:turn out|what happened (?:next|after|later|when|in)|whether (?:it|that) worked|did (?:it|that|the [\p{L}]+) (?:work|hold|help|solve|stop|last)|the (?:next test|result|outcome)|what (?:did|does) (?:the|my|our) [\p{L} ]{1,25} (?:show|reveal)|how did (?:the|my|our) [\p{L} ]{1,32} (?:go|end|work))\b/iu;
const acted = /\b(?:I|we)\s+(?!thought\b|wondered\b|said\b|decided to\b|wrote down a reminder\b)(?:[\p{L}]+(?:ed|t)|ran|put|took|set|left|wore|held|wrote|drew|came|brought)\b/iu;
const observed = /\b(?:showed|revealed|confirmed|proved|failed|succeeded|worked|held|cleared|stopped|blocked|disappeared|matched|could|didn['’]t|no longer|without)\b/iu;
const transitions = /\b(?:after (?:the|we|I|that)|later|following (?:test|week|day|trial)|next (?:test|check|attempt|pickup)|when we tried|by the end|as a result)\b/iu;
const bookkeeping = /\b(?:reminder|(?:leave|left) (?:a|the) note|wrote (?:it|this) down|made a note to|to remember|need to (?:try|check)|asked whether we should)\b/iu;
const labelledStatement = /^\s*\p{Lu}\p{Ll}{2,}(?:[ \t]+\p{Lu}\p{Ll}{2,})?[ \t]*:[ \t]*\S/u;

function sameSubject(left, right) {
  if (!left || !right) return 0;
  let score = 0;
  for (const [view, weight] of [["e5", 5], ["mrl1024", 1.5]]) {
    const a = left.passage.views?.bare?.[view], b = right.passage.views?.bare?.[view];
    if (a && b) score += weight * a.reduce((sum, value, i) => sum + value * b[i], 0);
  }
  return score;
}

export function attributedRecallCue(query) {
  if (!(outcomeQuestion.test(query) || actionQuestion.test(query)) || /\bor (?:maybe|perhaps)\b/iu.test(query)) return null;
  const boundary = /(?:[,;]\s+|\s+and\s+)(?:and\s+)?(?=(?:what|how|why|where|which|when|whether|did|could)\b)/giu;
  const [lead] = query.split(boundary, 1);
  const speaker = [...lead.matchAll(/\b\p{Lu}[\p{Ll}]{2,}\b/gu)].some((match) =>
    match.index > 0 || /^[’']s\b/u.test(lead.slice(match[0].length)),
  );
  if (lead === query || !requests.test(lead) || !speaker) return null;
  return lead.trim();
}

// A question may ask for the attributed proposal, what the writer did, and
// the observed outcome. Use separate passages of the same account for them.
export function recallAttributedEpisode(query, ranked, support) {
  if (!support?.asksSpeaker || !support.who || !requests.test(query)) return null;
  const wantsAction = actionQuestion.test(query);
  const wantsOutcome = outcomeQuestion.test(query);
  if (!wantsAction && !wantsOutcome) return null;
  const choose = (rows, score) => rows.reduce((best,row) => !best || score(row) > score(best) ? row : best, null);
  const detail = (row) => support.scores[row.passageIndex]?.alignment || 0;
  const request = choose(ranked.filter((row) => {
    const source = support.scores[row.passageIndex];
    return source?.attributedPassage && (requests.test(row.passage.text) || labelledStatement.test(row.passage.text));
  }), (row) => row.value + 2 * detail(row));
  if (!request) return null;
  const later = ranked.filter((row) => row.passageIndex > request.passageIndex && !bookkeeping.test(row.passage.text));
  const outcome = wantsOutcome ? choose(later.filter((row) => observed.test(row.passage.text) || transitions.test(row.passage.text)),
    (row) => 2 * detail(row) + Number(observed.test(row.passage.text)) + Number(transitions.test(row.passage.text)) + sameSubject(request,row)) : null;
  const action = wantsAction ? choose(later.filter((row) => (!outcome || row.passageIndex < outcome.passageIndex) && acted.test(row.passage.text)),
    (row) => detail(row) + sameSubject(request,row) + sameSubject(outcome,row) - .1 * (row.passageIndex - request.passageIndex)) : null;
  if ((wantsAction && !action) || (wantsOutcome && !outcome)) return null;
  return { primary: request.passage, additional: [action?.passage, outcome?.passage].filter(Boolean) };
}
