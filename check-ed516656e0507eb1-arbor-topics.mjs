import { discoveryPassages, key } from "./check-ed516656e0507eb1-arbor-discovery-passages.mjs";
import { topical } from "./check-ed516656e0507eb1-organization-features.mjs";

const MAX_TOPICS = 12;
const MAX_EVIDENCE = 6;
const MAX_CANDIDATES = 32768;
const MAX_SAMPLES = 16;
const contrast = /\b(?:but|however|yet|unsure|doubt|never|not|disagree|without)\b|n['’]t\b|\?/iu;
const common = new Set((
  "about after again against also always among another around asked away back became because before been being between both bring came cannot come could day days does down during each even every everyone everything feel felt find first found from gave give going good have having help here into just keep kept kind knew know last later like look made make many might more most much myself never nothing instead neither either often once only other otherwise over people really remember return said same says seen should since some someone something sometimes still such take than that their them then there these they thing things think thinking this those thought three through though time times today together told took under until very want wanted week well were what when whenever where whether which while will with without would wrote year your yourself " +
  "answer answers background conclusion context detail details diary draft entry entries idea ideas introduction item journal list meeting minutes note notes overview personal question questions open reading reference references reflection reflections resources response problem problems session source story summary talk task thoughts todo update"
).split(" "));
const words = /\p{L}[\p{L}\p{M}]*(?:['’-][\p{L}\p{M}]+)*/gu;
const useful = word => word.length >= 4 && word.length <= 32 && !common.has(word) && topical(word) &&
  !/(?:n't|['’](?:ve|re|ll|d|m|s))$/u.test(word);
const modifier = word => /(?:ed|ful|ous|ive|able|ially|ically|ously|ently|ingly|fully)$/u.test(word);
const nominal = word => /(?:ship|dom|ness|ity|tion|sion|ment|ance|ence|ism|ology|tude|hood|ure|ics)$/u.test(word);
const determiner = /^(?:the|a|an|my|our|their|his|her|of|about|without|with|toward|for|through|in|into|on|from|between|your)$/u;
const capitalize = id => id.charAt(0).toUpperCase() + id.slice(1);
const contains = (label, term) => (" " + label + " ").includes(" " + term + " ");

function nominate(note) {
  const title = key((note.title || "").slice(0, 240));
  const subjects = new Map();
  const lead = title.split(/\s+[-–—]\s+|[:|]/u)[0].trim();
  for (const { passage, text, headings } of discoveryPassages(note)) {
    const prose = key(text);
    const terms = prose.match(words);
    if (!terms || terms.length < 3) continue;
    const fingerprint = terms.join(" ");
    const row = { passage, fingerprint, contrast: contrast.test(text) };
    function add(id, label, weight, heading = false, context = null) {
      const named = contains(title, id);
      const score = weight + (named ? 4 : 0);
      const prior = subjects.get(id);
      if (!prior || score > prior.score || (score === prior.score && row.contrast && !prior.row.contrast)) {
        subjects.set(id, { row, label, score, named, heading, context });
      }
    }
    for (const label of headings) {
      const id = key(label);
      if (!id.split(" ").some(useful) && !/^\p{Lu}{2,3}$/u.test(label)) continue;
      if (lead && id.endsWith(" " + lead) && lead.split(" ").some(useful)) add(lead, capitalize(lead), 6, true);
      else add(id, label, 6, true);
    }
    // Ignore duplicate sentences embedded in otherwise different paragraphs.
    for (const sentence of prose.split(/[.!?]+/u)) {
      const tokens = [...sentence.matchAll(words)];
      const sentenceKey = tokens.map(token => token[0]).join(" ");
      for (let i = 0; i < tokens.length; i++) {
        const [word] = tokens[i];
        if (!useful(word)) continue;
        const before = tokens[i - 1]?.[0];
        const after = tokens[i + 1]?.[0];
        // Nominal morphology, sentence position and adjacent function words
        // are independent evidence. A title alone cannot nominate a passage.
        const context = nominal(word) || determiner.test(before) || i === 0 ||
          /^(?:is|was|are|were|can|has|had|means|seems|and|or|may|might)$/u.test(after);
        const last = i === tokens.length - 1;
        if (!modifier(word) || nominal(word) || contains(title, word)) {
          add(word, capitalize(word), context ? 2 : last || word.endsWith("ing") ? 1 : 0, false, sentenceKey);
        }
        // Stay inside a phrase. Combining words across a comma, a conjunction
        // or two sentences manufactures labels the writer did not use.
        if (!after || !useful(after) || /(?:ed|[^s]s)$/u.test(word) || modifier(after)) continue;
        const id = word + " " + after;
        if (!sentence.startsWith(id, tokens[i].index)) continue;
        const anchored = determiner.test(before) || contains(title, id);
        if (anchored || (i === 0 && !/[^s]s$/u.test(after))) add(id, capitalize(id), 3, false, sentenceKey);
        else if (!/[^s]s$/u.test(after)) add(id, capitalize(id), 1, false, sentenceKey);
      }
    }
  }
  return subjects;
}

// Independent evidence matters more than repeated copies, dated boilerplate or
// the same quotation pasted in several notes. Compare bounded samples only.
function nearCopy(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 30 || Math.min(a.length, b.length) < Math.max(a.length, b.length) * 0.7) return false;
  // A single changed negative can reverse the meaning.
  const negative = /\b(?:not|never|without|no)\b|n['’]t\b/u;
  if (negative.test(a) !== negative.test(b)) return false;
  const left = a.split(" "), right = b.split(" ");
  const limit = Math.min(left.length, right.length);
  let head = 0, tail = 0;
  while (head < limit && left[head] === right[head]) head++;
  while (tail + head < limit && left.at(-1 - tail) === right.at(-1 - tail)) tail++;
  return head + tail >= Math.max(left.length, right.length) * 0.85;
}

function record(candidates, id, hit) {
  let candidate = candidates.get(id);
  if (!candidate) {
    if (candidates.size >= MAX_CANDIDATES) {
      // Reserve room for new subjects even at the end of a large library.
      const floor = [...candidates.values()].map(item => item.count).sort((a, b) => a - b)[MAX_CANDIDATES / 4];
      for (const [label, item] of candidates) {
        if (item.count <= floor) candidates.delete(label);
        if (candidates.size <= MAX_CANDIDATES * 0.75) break;
      }
    }
    candidate = { id, title: hit.label, samples: [], count: 0, named: 0, headings: 0, weight: 0 };
    candidates.set(id, candidate);
  }
  if (hit.context && candidate.samples.some(sample => sample.context === hit.context)) return;
  if (candidate.samples.some(sample => nearCopy(sample.fingerprint, hit.row.fingerprint))) return;
  candidate.count++;
  if (hit.heading) { candidate.headings++; candidate.title = hit.label; }
  if (hit.named) candidate.named++;
  candidate.weight += hit.score;
  const sample = { ...hit.row, context: hit.context };
  if (candidate.samples.length < MAX_SAMPLES) candidate.samples.push(sample);
  else candidate.samples[MAX_SAMPLES - 1] = sample;
}

function rank(candidate) {
  const { id, count, named, headings, weight } = candidate;
  if (count < 2 || (!headings && !named && weight < count)) return 0;
  return Math.min(3, named) * 3 + Math.min(3, headings) * 2 +
    Math.log2(Math.min(32, count)) + weight / count + (id.includes(" ") ? 1 : 0);
}

function sameEvidence(a, b) {
  const shared = a.samples.filter(item => b.samples.some(other => item.passage.noteId === other.passage.noteId));
  return shared.length >= 0.8 * Math.max(a.samples.length, b.samples.length);
}

function representatives(topic, selected) {
  const samples = topic.samples;
  if (samples.length <= MAX_EVIDENCE) return samples.map(item => item.passage);
  const keep = new Set([samples[0]]);
  // Give both a qualification and a different voice a chance to be seen,
  // without characterizing either as proof of a change of mind.
  const take = predicate => {
    const row = samples.find(predicate);
    if (row && keep.size < MAX_EVIDENCE) keep.add(row);
  };
  take(reflection);
  take(row => row.contrast);
  take(row => row.passage.voice === "first-person");
  take(row => ["quoted", "attributed"].includes(row.passage.voice));
  for (const other of selected) {
    if (other !== topic) take(row => other.samples.some(item => item.passage === row.passage));
  }
  take(row => row === samples.at(-1));
  for (const row of samples) if (keep.size < MAX_EVIDENCE) keep.add(row);
  return samples.filter(item => keep.has(item)).map(item => item.passage);
}

// A lexical match can help find a passage. It cannot establish a recurring
// thought. Require a stance in the matching sentence, independently per note.
const stance = /\b(?:i (?:think|thought|believe|realized?|realised?|wonder|noticed?|see|saw|learn(?:ed|t)?|practice|struggle|used to|keep|feel|felt|value|fear|doubt|hope|find|found|understand|question)|to me|for me|my (?:view|understanding|experience)|means to me)\b/u;
function reflection(sample) {
  return sample.passage.voice === "first-person" && stance.test(sample.context || sample.fingerprint);
}

export function suggestArborTopics(notes, { discovery = true } = {}) {
  const candidates = new Map(), seen = new Set();
  for (const note of notes) {
    if (!note.noteId || note.archived || note.deleted || note.revoked || note.complete === false ||
        seen.has(note.noteId) || typeof note.body !== "string") continue;
    seen.add(note.noteId);
    for (const [id, hit] of nominate(note)) record(candidates, id, hit);
  }
  const ranked = [];
  for (const candidate of candidates.values()) {
    const score = rank(candidate);
    if (!score) continue;
    const personal = candidate.samples.filter(reflection);
    if (discovery && personal.length < 2) continue;
    const primary = candidate.count >= 3 && personal.length >= 2;
    ranked.push({ ...candidate, score, primary, personal });
  }
  ranked.sort((a, b) => (discovery && b.primary - a.primary) || b.score - a.score || a.id.localeCompare(b.id, "en"));
  const selected = [];
  for (const item of ranked) {
    if (discovery && !item.primary && !selected.some(other =>
      other.samples.some(a => item.samples.some(b => a.passage === b.passage)))) continue;
    const similar = selected.find(other => sameEvidence(item, other));
    if (similar && (contains(item.id, similar.id) || contains(similar.id, item.id))) continue;
    if (discovery && similar) item.primary = false;
    selected.push(item);
    if (selected.length === MAX_TOPICS) break;
  }
  const topics = selected.map(item => ({
    ...(discovery && { primary: item.primary }),
    id: item.id, title: item.title, noteCount: item.count, passages: representatives(item, selected), connections: []
  }));
  if (discovery) {
    const used = new Set();
    for (const [index, topic] of topics.entries()) {
      if (!topic.primary) continue;
      const preview = selected[index].personal.find(({ passage }) =>
        topic.passages.includes(passage) && !used.has(key(passage.excerpt)));
      if (preview) {
        topic.preview = preview.passage.excerpt;
        used.add(key(topic.preview));
      }
    }
  }
  // Sharing a note is insufficient. Readers can inspect the exact same passage
  // from either end of every edge, including after the evidence cap is applied.
  for (const topic of topics) {
    for (const other of topics) {
      if (topic === other) continue;
      const shared = topic.passages.filter(passage => other.passages.includes(passage));
      if (shared.length) topic.connections.push({ topicId: other.id, noteIds: shared.map(item => item.noteId) });
    }
    topic.connections.sort((a, b) => b.noteIds.length - a.noteIds.length);
  }
  return topics;
}
