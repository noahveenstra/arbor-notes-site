import { parseRecallCalendar, scoreSourceCalendar, sourceCalendar } from "./check-0465f1cb0036707d-recall-calendar.mjs";
import { attributedRecallCue, recallAttributedEpisode } from "./check-0465f1cb0036707d-recall-episode.mjs";
import { localSourceSupport, requestedValueEvidence } from "./check-0465f1cb0036707d-recall-source-support.mjs";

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

const calendarMonths = "january february march april may june july august september october november december".split(" ");
const seasons = {winter:[11,0,1], spring:[2,3,4], summer:[5,6,7], fall:[8,9,10], autumn:[8,9,10]};
const dateHint = /\s+(?:(?:around|during|in|the following|the previous|last|next)\s+)(january|february|march|april|may|june|july|august|september|october|november|december|winter|spring|summer|autumn|fall)(?:,?\s+I think)?[.?!]?$/iu;

export function recallQueryCues(text, version = 1) {
  const query = String(text || "").trim();
  const datedPrefix =
    /^(?:in|around|during)\s+(?:january|february|march|april|may|june|july|august|september|october|november|december|spring|summer|autumn|fall|winter)(?:\s+\d{4})?[,;:]?\s+/iu;
  let focus =
    (version === 2 ? parseRecallCalendar(query.replace(datedPrefix, "")).subject : query)
      .replace(
        /^(?:(?:what|where|when|which)\b.{0,52}?\b(?:about|mentions?|describes?|regarding|recorded)\s*|find\s+(?:the\s+)?)/iu,
        "",
      )
      .replace(/^(?:the\s+)?(?:notes?|entries)\s+(?:about|on)\s+/iu, "")
      .replace(/[.!?]+$/u, "")
      .trim() || query;
  if (version === 2) {
    const cleanLead = (text) =>
      text
        .replace(
          /^(?:I (?:want to find|remember|am looking for)|I['’]m (?:trying to find|looking for))\s+/iu,
          "",
        )
        .trim();
    focus = cleanLead(focus).replace(
      /[.!?;]\s*(?:show|find|open|give me|bring up)\s+(?:both|all)(?:\s+(?:notes|entries|accounts|sources|records|passages))?\s*$/iu,
      "",
    ).trim();
    // A remembered alternative may follow a clarification about the first event.
    // Resolve the outer alternative before interpreting dependent follow-up questions.
    const alternatives = focus.split(
      /(?:,?\s+or\s+(?:maybe\s+|perhaps\s+|(?:it|that)\s+(?:might|could|may)\s+(?:have been|be)\s+))/iu,
    );
    if (alternatives.length === 2 && alternatives.every((part) => terms(part).size >= 2)) {
      return alternatives.map((part) => recallQueryCues(part, 2)[0]);
    }
    const attributedEpisode = attributedRecallCue(parseRecallCalendar(query).subject);
    if (attributedEpisode && terms(attributedEpisode).size >= 2) return [attributedEpisode];
    // Two named people can share a single predicate. Preserve it in both
    // searches so that each person's account can supply its own passage.
    const speakers =
      /\b(\p{Lu}[\p{Ll}’'-]+)\s+(?:or|and)\s+(\p{Lu}[\p{Ll}’'-]+)\s+(?:say|tell|notice|observe|write|suggest|recommend|remember|report|think|recall)\w*\b/u.exec(
        query,
      );
    if (speakers) return [speakers[1] + " " + focus, speakers[2] + " " + focus];

    // Keep the speaker in the embedding when the question names one.
    if (/\b(?:what|when) did (?!I\b|we\b).+? (?:say|tell)\b/iu.test(query)) {
      focus = query.replace(/^(?:what|when) did /iu, "").replace(/[.!?]+$/u, "");
    }
    // Actions taken in response belong to the described event. Reuse the
    // first subject for retrieval and let the source ranker find the response.
    const response =
      /(?:,|\band)\s+(?:and\s+)?(?:what did I (?:change|do|try|decide)|how did I (?:respond|react|follow up))\b/iu.exec(
        query,
      );
    if (response && !/\bor\b/iu.test(query)) {
      return recallQueryCues(query.slice(0, response.index), 2);
    }

    // A list of questions can refer to several events in one note or across
    // notes. Keep an explicit third clause even when it uses a pronoun.
    const questions = focus.split(
      /\s*[,;]\s*(?=(?:(?:and|or)\s+)?(?:what|why|where|when|how|which|whether)\b)/iu,
    );
    if (questions.length === 3 && questions.every((part) => terms(part).size >= 1)) {
      return questions.map((part) => part.replace(/^(?:and|or)\s+/iu, "").trim());
    }
    // A follow-up asking what happened to "it" needs evidence from the
    // same subject. Searching the follow-up alone would discard that subject.
    const followUp =
      /\s+and\s+(?:how|what|why|whether|where|when)\b[^.!?;]{0,65}?\b(?:it|that|this|the (?:result|outcome|problem|change|decision|repair|fix))\b/iu.exec(
        focus,
      );
    if (followUp && terms(focus.slice(0, followUp.index)).size >= 2) focus = focus.slice(0, followUp.index);
    else {
      const dependent =
        /\s+and\s+(?:(?:what|which|how)\s+(?:(?:finally|eventually|actually)\s+)?(?:helped|worked|fixed|resolved|stopped|changed|made (?:it|that)|I (?:made|fixed|stopped|recovered|blocked)|everyone got)|(?:the|which)\s+(?:trick|adjustment|change)\s+that|the way I)/iu.exec(
          focus,
        );
      if (dependent && terms(focus.slice(0, dependent.index)).size >= 2)
        focus = focus.slice(0, dependent.index);
    }
    const withoutDate = parseRecallCalendar(focus.replace(dateHint, "")).subject;
    if (terms(withoutDate).size >= 2) focus = withoutDate;
    const content = focus
      .replace(/^(?:notes?|entries)\s+about\s+/iu, "")
      .replace(/;\s*(?:could|do|how|are|might)\b.*$/iu, "");
    // Prefer a conjunction that introduces a new clause. A noun pair such
    // as "time and attention" can stay inside one of the independent cues.
    const boundary = /\s+(?:and|or)\s+(?=(?:whether|how|why|my|our|what|being|having|[\p{L}]+ing)\b)/giu;
    const split = [...content.matchAll(boundary)];
    if (split.length && split.length <= 2) {
      const parts = [];
      let start = 0;
      for (const boundary of split) {
        parts.push(
          content
            .slice(start, boundary.index)
            .replace(/^both\s+/iu, "")
            .replace(/,\s*$/u, "")
            .trim(),
        );
        start = boundary.index + boundary[0].length;
      }
      parts.push(content.slice(start).trim());
      if (parts.every((part) => terms(part).size >= 2)) return parts;
    }
    focus = content;
  }
  const clauses = focus.replace(/^both\s+/iu, "").split(/\s+(?:and|or)\s+/iu);
  if (clauses.length === 2 && clauses.every((clause) => terms(clause).size >= 2)) return clauses;
  if (version === 2) {
    const pair = /\bboth\s+(.+?)\s+and\s+(.+?)[.?!]*$/iu.exec(focus);
    if (pair && terms(pair[1]).size && terms(pair[2]).size) return [pair[1].trim(), pair[2].trim()];
  }
  return [focus];
}

const order = (left, right) => right.score - left.score ||
  (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);

export const RECALL_RANKING = Object.freeze({floor: 0.8, minCoverage: 0.51, weight: 0.1, highFloor: 0.93});

function constrainSourceRows(rows, cue, query, independent) {
  const cueDate = parseRecallCalendar(cue).clues;
  const clues = cueDate.length ? cueDate : parseRecallCalendar(query).clues;
  const valueEvidence = requestedValueEvidence(independent ? cue : query);
  if (!clues.length && !valueEvidence) return rows;
  const dates = new Map();
  if (clues.length) {
    for (const row of rows) {
      if (!dates.has(row.id)) dates.set(row.id, []);
      dates.get(row.id).push(row);
    }
    for (const [id, passages] of dates) {
      const {createdAt, editedAt} = passages[0];
      const calendar = scoreSourceCalendar(clues, sourceCalendar({createdAt, editedAt, passages}));
      dates.set(id, {
        ...calendar, strengthByRange: new Map(passages.map((row, index) => [row.range, calendar.byPassage[index]])),
      });
    }
  }
  return rows.flatMap((row) => {
    const date = dates.get(row.id);
    if (date?.excludes || (valueEvidence && !valueEvidence(row.text))) return [];
    const datedPassage = date?.strengthByRange.get(row.range) || 0;
    return [{...row, dateSupport: date ? 0.4 * date.strength + 0.6 * datedPassage : 0}];
  });
}

function groundedSmallLibraryEpisodes(rows, cue, query) {
  if (!query || !attributedRecallCue(query)) return [];
  const grouped = new Map();
  for (const row of rows) {
    if (!grouped.has(row.id)) grouped.set(row.id, []);
    grouped.get(row.id).push(row);
  }
  const docs = Array.from(grouped.values(), (passages) => {
    passages.sort((a, b) => a.range.start - b.range.start);
    const {title, createdAt, editedAt} = passages[0];
    return {title, createdAt, editedAt, passages};
  });
  const supports = localSourceSupport(docs, stopWords, () => [])(cue, query);
  return docs.flatMap(({passages}, index) => {
    const ranked = passages.map((passage, passageIndex) => ({passage, passageIndex, value: passage.score}));
    const episode = recallAttributedEpisode(query, ranked, supports[index]);
    if (!episode || episode.primary.score < RECALL_RANKING.floor) return [];
    return [{...episode.primary, score: episode.primary.score + 0.5,
      additionalRanges: episode.additional.map((passage) => passage.range)}];
  });
}

export function rankRecallPassages(cues, candidates, exactIDs, options = RECALL_RANKING, query = "") {
  const rankings = cues.map((cue, index) => {
    const intervention = query && /^(?:which|what) (?:change|adjustment|action) (?:made|helped|let)\s+/iu.exec(cue);
    const subject = intervention ? cue.slice(intervention[0].length).replace(/\b(?:stop|start)\s+(?=\p{L}+ing\b)/giu, "") : cue;
    const wanted = [...terms(subject)];
    if (!wanted.length) return [];
    const sourceRows = candidates[index].filter(row => row.range);
    const constrained = query ? constrainSourceRows(sourceRows, cue, query, cues.length > 1) : sourceRows;
    const episodes = groundedSmallLibraryEpisodes(constrained, cue, query).filter(row => !exactIDs.has(row.id));
    const shortlist = constrained.sort(order).slice(0, 40);
    const supported = new Set();
    const scored = shortlist.map(row => {
      const sourceTerms = terms(row.title + "\n" + row.text);
      const matches = wanted.filter(term => sourceTerms.has(term));
      matches.forEach(term => supported.add(term));
      const overlap = matches.length / wanted.length;
      return {...row, score: row.score + options.weight * overlap + 0.075 * (row.dateSupport || 0), cosine: row.score};
    });
    if (supported.size / wanted.length < options.minCoverage &&
        !scored.some(row => row.cosine >= options.highFloor)) return episodes.sort(order);
    const eligible = scored.filter(row => row.cosine >= options.floor && !exactIDs.has(row.id));
    if (!query) return eligible.sort(order);
    const byNote = new Map();
    for (const row of eligible.sort(order)) {
      if (!byNote.has(row.id)) byNote.set(row.id, []);
      byNote.get(row.id).push(row);
    }
    const primary = Array.from(byNote.values(), ([first, ...other]) => ({
      ...first, additionalRanges: other.filter(({range}) =>
        range.end <= first.range.start || range.start >= first.range.end).slice(0, 2).map(({range}) => range),
    }));
    return [...episodes, ...primary].sort(order);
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

// Relate independently relevant passages through distinctive words in their
// authored titles. Build bounded postings so even large libraries avoid an
// all-pairs comparison. An empty or ubiquitous title provides no support.
function titleNeighborhood(documents) {
  const postings = new Map();
  for (const document of documents) {
    for (const term of document.titleTerms) {
      if (!postings.has(term)) postings.set(term, []);
      postings.get(term).push(document);
    }
  }
  const norms = new Map(), links = new Map();
  const limit = Math.min(64, Math.max(4, Math.ceil(documents.length * 0.12)));
  for (const members of postings.values()) {
    if (members.length > limit) continue;
    const weight = Math.log((documents.length + 1) / members.length) ** 2;
    for (const source of members) {
      norms.set(source, (norms.get(source) || 0) + weight);
      if (members.length < 2) continue;
      let neighbors = links.get(source);
      if (!neighbors) links.set(source, neighbors = new Map());
      for (const other of members) {
        if (other !== source) neighbors.set(other, (neighbors.get(other) || 0) + weight);
      }
    }
  }
  for (const [source, neighbors] of links) {
    for (const [other, dot] of neighbors) {
      neighbors.set(other, dot / Math.sqrt(norms.get(source) * norms.get(other)));
    }
  }
  return links;
}

const passageFeatures = new WeakMap();
function sourceFeatures(row) {
  let found = passageFeatures.get(row.range);
  if (found?.text === row.text) return found;
  const words = row.text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const phrases = new Set();
  for (let i = 0; i + 3 < words.length; i += 2) phrases.add(words.slice(i,i+4).join(" "));
  found = {text:row.text, tokens:terms(row.text), phrases};
  passageFeatures.set(row.range,found);
  return found;
}

export function rankSourcePassages(cues, candidates, exactIDs, trace, query = cues.join(" ")) {
  const timeCue = query.match(dateHint)?.[1]?.toLowerCase();
  const months = timeCue && (seasons[timeCue] || [calendarMonths.indexOf(timeCue)]);
  const speaker = query.match(/\b(?:what|when) did (?!I\b|we\b)([\p{L} ’'-]{2,40}?) (?:say|tell)\b/iu)?.[1]?.trim().toLowerCase();
  const seeksSpeaker = /\b(?:who said|what did .{2,30} (?:say|tell)|speaker|quoted|quotation)\b/iu.test(query);
  const seeksReflection = !seeksSpeaker && /\b(?:my|I|me|our)\b/iu.test(query);
  const documents = new Map();
  const phraseCounts = new Map(), titleCounts = new Map();
  for (const row of candidates[0] || []) {
    if (!documents.has(row.id)) {
      const title = (row.title || "").trim().toLowerCase();
      documents.set(row.id, {id:row.id, title, titleTerms:terms(title), phrases:new Set()});
      titleCounts.set(title,(titleCounts.get(title) || 0)+1);
    }
    const document = documents.get(row.id);
    for (const phrase of sourceFeatures(row).phrases) document.phrases.add(phrase);
  }
  for (const document of documents.values()) {
    for (const term of document.phrases) phraseCounts.set(term,(phraseCounts.get(term) || 0)+1);
  }
  const neighborhood = titleNeighborhood([...documents.values()]);
  const lists = cues.map((cue, index) => {
    const wanted = [...terms(cue)], rows = constrainSourceRows(candidates[index], cue, query, cues.length > 1);
    if (!wanted.length || !rows.length) return [];
    const frequency = new Map(), sourceTerms = new Map();
    let sum = 0, squares = 0;
    for (const row of rows) {
      const tokens = sourceFeatures(row).tokens;
      sourceTerms.set(row, tokens);
      for (const term of wanted) {
        if (tokens.has(term)) frequency.set(term, (frequency.get(term) || 0) + 1);
      }
      sum += row.score;
      squares += row.score ** 2;
    }
    const mean = sum / rows.length;
    const deviation = Math.max(0.01, Math.sqrt(Math.max(0, squares / rows.length - mean ** 2)));
    const weights = wanted.map(term => Math.log1p(rows.length / (1 + (frequency.get(term) || 0))));
    const total = weights.reduce((a,b) => a+b, 0);
    const sources = new Map();
    for (const row of rows) {
      const document = documents.get(row.id), tokens = sourceTerms.get(row);
      const matches = wanted.filter(term => tokens.has(term) || document.titleTerms.has(term));
      let overlap = 0;
      wanted.forEach((term, i) => {
        if (tokens.has(term)) overlap += 3 * weights[i];
        if (document.titleTerms.has(term)) overlap += 1.5 * weights[i];
      });
      overlap /= total;
      const quotation = /[“‘"]|\b(?:said|told me|told us|according to)\b/u.test(row.text);
      const personal = /\b(?:I|my|we|our)\b/iu.test(row.text);
      const voice = seeksSpeaker ? Number(quotation) : seeksReflection ? Number(personal && !quotation) - Number(quotation) : 0;
      const month = months && row.createdAt ? new Date(row.createdAt).getUTCMonth() : -1;
      const dateSupport = row.dateSupport ?? (month < 0 ? 0 : Math.max(...months.map(m => Math.cos((month-m)*Math.PI/6))));
      const phrases = sourceFeatures(row).phrases;
      let distinctive = 0;
      for (const phrase of phrases) distinctive += 1 / (phraseCounts.get(phrase) || 1);
      distinctive = phrases.size ? distinctive / phrases.size : 1;
      const namedSpeaker = speaker && row.text.toLowerCase().includes(speaker) ? 2.5 : 0;
      const cosine = (row.score - mean) / deviation;
      const direct = cosine + 0.3 * (row.noteScore - mean) / deviation + overlap +
        namedSpeaker + 0.55 * voice + 0.75 * dateSupport - (seeksSpeaker ? 0.6 : 3) * (1 - distinctive);
      let note = sources.get(document);
      if (!note) sources.set(document, note = {bestEvidence:-Infinity, bestCosine:-Infinity, passages:[]});
      const titleCoverage = [...document.titleTerms].filter(term => tokens.has(term)).length / Math.max(1,document.titleTerms.size);
      const sourceVoice = seeksSpeaker ? 2.7 * Number(quotation) + namedSpeaker : 0.3 * voice;
      const passageScore = (0.55 + 0.3 * distinctive) * cosine + overlap + 4 * distinctive + titleCoverage + sourceVoice + 0.75 * dateSupport;
      note.passages.push({row, passageScore, matches});
      note.bestEvidence = Math.max(note.bestEvidence,direct);
      note.bestCosine = Math.max(note.bestCosine,cosine);
    }
    const candidatesByNote = [];
    for (const [document, note] of sources) {
      const titleWeight = 1 / Math.sqrt(titleCounts.get(document.title));
      let support = 0;
      for (const [other, affinity] of neighborhood.get(document) || []) {
        const neighbor = sources.get(other);
        if (neighbor) support = Math.max(support, affinity * neighbor.bestEvidence / Math.sqrt(titleCounts.get(other.title)));
      }
      support *= titleWeight;
      // Overlap between the note and its neighbors is one signal. Count its
      // shared contribution only once. Each result retains its own best span.
      const noteScore = 0.85 * note.bestCosine + 2 * support - Math.min(note.bestCosine,support) + 1.3 * titleWeight;
      const winner = note.passages.reduce((best,p) => p.passageScore > best.passageScore ? p : best);
      const additionalRanges = note.passages.filter(p => p.row.score >= RECALL_RANKING.floor &&
        (p.row.range.end <= winner.row.range.start || p.row.range.start >= winner.row.range.end))
        .sort((a,b) => b.passageScore-a.passageScore).slice(0,2).map(p => p.row.range);
      candidatesByNote.push({...winner.row,additionalRanges,score:noteScore + winner.passageScore,cosine:winner.row.score,matches:winner.matches});
    }
    const pool = candidatesByNote.sort(order).slice(0, 64);
    const coverage = new Set(pool.flatMap(row => row.matches)).size / wanted.length;
    const strong = pool.some(row => row.cosine >= RECALL_RANKING.highFloor);
    const localSupport = pool.slice(0,12).some(row => row.matches.length >= Math.min(2,wanted.length) || row.cosine >= 0.85);
    const supported = strong || coverage >= RECALL_RANKING.minCoverage && localSupport;
    const eligible = supported ? pool.filter(row =>
      !exactIDs.has(row.id) && (row.cosine >= RECALL_RANKING.floor ||
        row.cosine >= RECALL_RANKING.floor - 0.035 && row.score > 8)) : [];
    trace?.({cue:index, pool, eligible});
    return eligible;
  });
  return selectRecallAlternatives(lists);
}

// Give every supported cue a source, then spend the remaining visible slots
// on the most probable unresolved interpretation. Keep the winning cue's range.
function assignDistinctRanges(rows) {
  const options = rows.map((row) => [
    { range: row.range, value: row.bestRangeValue, text: row.text },
    ...(row.candidateRanges || []).map((entry) => entry.range ? entry : { range: entry }),
  ].filter((entry) => entry.range));
  let best = { assignment: [], count: -1, merit: -Infinity };
  function visit(index, assigned, count, merit) {
    if (index === options.length) {
      if (count > best.count || (count === best.count && merit > best.merit)) {
        best = { assignment: assigned, count, merit };
      }
      return;
    }
    for (const [rank, entry] of options[index].entries()) {
      const next = entry.range;
      if (assigned.some((item) => item && item.range.end > next.start && next.end > item.range.start)) continue;
      const bestValue = options[index][0].value;
      const relative = Number.isFinite(entry.value) && Number.isFinite(bestValue) ? entry.value - bestValue : -rank;
      visit(index + 1, [...assigned, entry], count + 1, merit + relative);
    }
    visit(index + 1, [...assigned, null], count, merit);
  }
  visit(0, [], 0, 0);
  return best.assignment.filter(Boolean);
}

export function selectRecallAlternatives(lists, limit = 5) {
  const selected = new Map();
  const sameNote = new Map();
  const distributions = lists.filter(rows => rows.length).map(rows => {
    const leading = rows.slice(0,12);
    const weights = leading.map(row => Math.exp(row.score - leading[0].score));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    return leading.map((row, index) => ({row, probability:weights[index]/total}));
  });
  for (const entries of distributions) {
    const first = entries[0].row;
    const existing = selected.get(first.id);
    if (!existing) {
      const { additionalRanges, ...primary } = first;
      selected.set(first.id, distributions.length > 1 && additionalRanges?.length ? primary : first);
      sameNote.set(first.id, [first]);
    }
    else if (existing.range && first.range && existing.sourceRevision === first.sourceRevision && sameNote.get(first.id).length < 3) {
      sameNote.get(first.id).push(first);
    }
    if (selected.size === limit) break;
  }
  for (const [id, story] of sameNote) {
    if (story.length < 2) continue;
    const [main, ...other] = assignDistinctRanges(story);
    if (!main) continue;
    const item = selected.get(id);
    selected.set(id, {
      ...item, range: main.range, text: main.text ?? item.text,
      ...(other.length ? { additionalRanges: other.map((entry) => entry.range) } : {}),
    });
  }
  while (selected.size < limit) {
    let best = null, highest = -1;
    for (const entries of distributions) {
      const remaining = entries.reduce((sum, item) => sum + (selected.has(item.row.id) ? 0 : item.probability), 0);
      for (const {row, probability} of entries) {
        if (selected.has(row.id)) continue;
        const repeatsTitle = row.title && [...selected.values()].some(other => other.title === row.title);
        const gain = probability * remaining * (repeatsTitle ? 0.5 : 1);
        if (gain > highest) { highest = gain; best = row; }
      }
    }
    if (!best) break;
    selected.set(best.id,best);
  }
  return [...selected.values()].map(({ candidateRanges, bestRangeValue, ...row }) => row);
}
