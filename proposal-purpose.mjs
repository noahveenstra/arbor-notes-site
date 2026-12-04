import { subjectTerms } from "./folder-matcher.mjs";

// These are actions, independent of the subject. Two notes can share a
// material, person or place without sharing a reason to file them together.
const activities = [
  ["maintenance", /\b(?:repairs?|repairing|maintenance|troubleshoot(?:ing)?|replac(?:e|ing|ement)|(?:re)?calibrat(?:e|ing|ion)|fix(?:es|ing)?)\b/iu],
  ["adjustment and testing", /\b(?:align(?:s|ed|ing|ment)?|(?:re)?calibrat(?:e|ed|ing|ion)|adjust(?:s|ed|ing|ment)?|clearance|troubleshoot(?:ing)?|fault|repairs?|repaired|snags?|jam(?:s|med)?|malfunction(?:s|ing)?|clogged|corroded|tripping|buzz(?:es|ing)|swap|replac(?:e|ing|ement)|loosen|tighten|fit(?:ting)?|tune|tuning|test(?:ing|s)?|rebound(?:s|ing)?|los(?:e|es|ing) (?:[\p{L}]+ ){0,3}(?:signal|power|pressure|contact|tension)|shift(?:ing)? (?:the|its)|(?:set|move|turn|slide) .+? (?:until|so that))\b/iu],
  ["preparing for publication", /\b(?:proof(?:read|ing|s)?|typeset(?:ting)?|publish(?:ed|ing)?|edit(?:ing|orial)?|revis(?:e|ing|ion)|print(?:ed|ing)?|approv(?:e|ing|al))\b/iu],
  ["monitoring", /\b(?:monitor(?:ing)?|track(?:ing)?|measur(?:e|ing|ement)|sampl(?:e|ing)|survey(?:ing)?)\b/iu],
  ["cleaning and conditioning", /\b(?:clean(?:s|ed|ing)?|wash(?:ed|ing)?|rinse|rinsing|brush(?:es|ed|ing)?|treat(?:ed|ment|ing)?|drying|decontaminat(?:e|ed|ion)|saniti[sz](?:e|ing|ation)|recondition(?:ed|ing)?)\b/iu],
  ["restoration", /\b(?:restor(?:e|ing|ation)|rehabilitat(?:e|ing|ion)|replant(?:ing)?)\b/iu],
  ["testing", /\b(?:test(?:ing|s)?|validat(?:e|ing|ion)|experiment(?:s|ing)?)\b/iu],
  ["training", /\b(?:train(?:ing)?|rehears(?:e|al|ing)|practic(?:e|ing)|drill(?:s|ing)?)\b/iu],
  ["planning", /\b(?:plan(?:s|ning)?|schedul(?:e|ing)|organiz(?:e|ing|ation)|itinerar(?:y|ies))\b/iu],
  ["budgeting", /\b(?:budget(?:s|ing)?|estimat(?:e|ing)|costing|reconcil(?:e|ing|iation))\b/iu],
  ["design", /\b(?:design(?:s|ing)?|prototyp(?:e|ing)|draft(?:s|ing)?)\b/iu],
  ["procurement", /\b(?:procur(?:e|ing|ement)|sourc(?:e|ing)|purchas(?:e|ing)|order(?:s|ing)?)\b/iu]
];

const incidental = new Set(["again", "broken", "equipment", "goal", "item", "need", "next", "plan", "project", "report", "step", "thing", "work"]);

function purposes(note) {
  const found = new Map();
  let previousSubjects = [];
  for (const clause of (note.title + "\n" + note.body).split(/[.!?;\n]+/u)) {
    const earlier = previousSubjects;
    previousSubjects = subjectTerms(clause).filter(term => !incidental.has(term));
    const actions = activities.filter(([,pattern]) => pattern.test(clause)).map(([name]) => name);
    // An explicit aim can name an activity outside the built-in vocabulary.
    for (const match of clause.matchAll(/\b(?:to|aim to|goal is to|in order to|we intend to|goal:\s*to)\s+(\p{L}{3,})\b/giu)) {
      if (!["be","do","get","go","have","make","use"].includes(match[1].toLowerCase())) actions.push(match[1].toLowerCase());
    }
    if (!actions.length) continue;
    const subjects = subjectTerms(clause).filter(term => !incidental.has(term) &&
      !actions.includes(term) && !activities.some(([,pattern]) => pattern.test(term)));
    // "Clean its contacts before recalibration" refers to the instrument in
    // the preceding sentence. A new sentence naming a different object does
    // not inherit that subject merely because both occur in one note.
    if (/\b(?:its|their|them|it|this (?:part|device|instrument)|that (?:part|device|instrument))\b/iu.test(clause)) subjects.push(...earlier);
    for (const action of actions) {
      if (!found.has(action)) found.set(action,new Set());
      for (const subject of subjects) found.get(action).add(subject);
    }
  }
  return found;
}

// Different activities can lead to the same explicitly stated outcome.
// Compare the authored goal clauses, independently of incidental vocabulary.
function statedGoals(note) {
  const goals = new Set();
  for (const clause of (note.title + "\n" + note.body).split(/[.!?;\n]+/u)) {
    const match = /\b(?:so (?:that )?(?:we|they|the team|the group) can|in order to|(?:our |the |my )?(?:goal|aim|objective)(?: is to|:\s*(?:to )?)|(?:we|they|I) (?:aim|intend) to)\s*(.+)/iu.exec(clause);
    if (!match) continue;
    // Preserve the verb, which the filing matcher ordinarily removes. A
    // shared material without the same intended outcome cannot establish it.
    const [verb] = match[1].trim().toLowerCase().match(/^[\p{L}][\p{L}-]*/u) || [];
    if (!verb || ["be","do","get","have","make","use"].includes(verb)) continue;
    for (const term of subjectTerms(match[1].slice(verb.length))) {
      if (!incidental.has(term)) goals.add(verb + " " + term);
    }
  }
  return goals;
}

export function narrowerPurpose(members, surrounding) {
  const childNotes = [...members].map(item => item.note);
  const parentNotes = [...surrounding].map(item => item.note);
  const goals = childNotes.map(statedGoals);
  for (const goal of goals[0] || []) {
    if (goals.every(terms => terms.has(goal)) && !parentNotes.some(note => statedGoals(note).has(goal))) return goal;
  }
  const inside = childNotes.map(purposes);
  if (!inside.length) return null;
  const outside = parentNotes.map(purposes);
  for (const goal of inside[0].keys()) {
    if (!inside.every(note => note.has(goal)) ||
        outside.filter(note => note.has(goal)).length > Math.floor(outside.length / 4)) continue;
    // Corroborate what the activity is for. Separate sentences about a common
    // material and unrelated repairs do not establish a shared repair project.
    const subjects = inside.map(note => note.get(goal));
    if (subjects.every((terms,index) => [...terms].some(term =>
      subjects.some((other,peer) => peer !== index && other.has(term))))) return goal;
  }
  return null;
}
