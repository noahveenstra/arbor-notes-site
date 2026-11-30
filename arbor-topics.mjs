const genericHeadings = new Set(["background", "conclusion", "context", "draft", "introduction", "notes", "overview", "references", "resources", "summary", "todo"]);
const genericSingleTerms = new Set(["question", "questions", "reference", "references"]);
const MAX_SUGGESTIONS = 12;
const MAX_PASSAGE_LENGTH = 360;
const sentences = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("en", { granularity: "sentence" }) : null;
const commonWords = new Set(("about after again along also always another around away back because before being between both bring came come could day days does down during each even every feel felt find first from gave give going good have here into just keep knew know last later like look made make many might more most move much need next notes notice often once only other over part really remember return said same seen should since some still such take than that them then there these they thing things think this those thought three through time today together told took under until very want wanted week well were what when where which while will with work would wrote year your").split(" "));

function topicKey(label) {
  return label.normalize("NFKC").toLocaleLowerCase("en").replace(/\s+/g, " ").trim();
}

function collectPassages(note) {
  const headings = new Map();
  const passages = [];
  let heading = "";
  let fence = "";
  for (const line of note.body.matchAll(/[^\n]+/g)) {
    const text = line[0].trim();
    const marker = /^(`{3,}|~{3,})/u.exec(text)?.[0];
    if (marker && !fence) { fence = marker; continue; }
    if (fence) {
      if (marker?.startsWith(fence)) fence = "";
      continue;
    }
    const match = /^(#{1,6})\s+(.+?)\s*#*$/u.exec(text);
    if (match) {
      const label = match[2].trim();
      heading = topicKey(label);
      if (genericHeadings.has(heading) || label.length > 60 || !/^\p{L}[\p{L}\p{N} '’–-]+$/u.test(label)) heading = "";
      if (heading) headings.set(heading, label);
      continue;
    }
    const start = line.index + line[0].indexOf(text);
    const prefix = /^(?:> ?|[-+*] +(?:\[[ xX]\] +)?|\d+[.)] +)/u.exec(text)?.[0] || "";
    const prose = text.slice(prefix.length);
    const parts = sentences && prose.length > MAX_PASSAGE_LENGTH
      ? sentences.segment(prose) : [{ segment: prose, index: 0 }];
    for (const part of parts) {
      const excerpt = part.segment.trim();
      if (excerpt.length < 20 || excerpt.length > MAX_PASSAGE_LENGTH || !/^[\p{L}\p{N}“"‘]/u.test(excerpt)) continue;
      const offset = start + prefix.length + part.index + part.segment.indexOf(excerpt);
      passages.push({ noteId: note.noteId, heading, excerpt, start: offset, end: offset + excerpt.length });
    }
  }
  return { headings, passages };
}

function topicTerms(text) {
  const words = topicKey(text).match(/\p{L}[\p{L}'’-]*/gu) || [];
  const terms = new Set();
  const useful = word => word.length >= 4 && !commonWords.has(word) && !genericHeadings.has(word);
  for (let start = 0; start < words.length; start += 1) {
    if (!useful(words[start])) continue;
    terms.add(words[start]);
    for (let end = start + 1; end < Math.min(start + 3, words.length); end += 1) {
      if (useful(words[end])) terms.add(words.slice(start, end + 1).join(" "));
    }
  }
  return terms;
}

function suggestProseTopics(notes, byNote, headingIDs) {
  const candidates = new Map();
  for (const note of notes) {
    if (note.archived || note.deleted) continue;
    const passages = byNote.get(note.noteId);
    if (!passages) continue;
    const title = topicKey(note.title || "");
    const titleTerms = topicTerms(title);
    for (const passage of passages) {
      for (const term of topicTerms(passage.excerpt)) {
        if (headingIDs.has(term)) continue;
        if (!candidates.has(term)) candidates.set(term, { notes: new Map(), titles: new Set() });
        const candidate = candidates.get(term);
        if (!candidate.notes.has(note.noteId)) candidate.notes.set(note.noteId, passage);
        if (titleTerms.has(term)) candidate.titles.add(title);
      }
    }
  }

  const maxCoverage = Math.max(10, Math.ceil(byNote.size * 0.08));
  const ranked = [];
  for (const [id, candidate] of candidates) {
    const wordCount = id.split(" ").length;
    const titleCount = candidate.titles.size;
    if (candidate.notes.size > maxCoverage || candidate.notes.size < 2) continue;
    if (wordCount === 1 && (titleCount < 2 || genericSingleTerms.has(id))) continue;
    if (wordCount > 1 && !titleCount && candidate.notes.size < 3) continue;
    const excerpts = new Set();
    const passages = Array.from(candidate.notes.values()).filter(passage => {
      const key = topicKey(passage.excerpt);
      if (excerpts.has(key)) return false;
      excerpts.add(key);
      return true;
    });
    if (passages.length >= 2) ranked.push({
      id, title: id[0].toLocaleUpperCase("en") + id.slice(1), passages,
      score: 4 * Math.min(4, titleCount) + Math.min(3, passages.length) + wordCount
    });
  }
  return ranked.sort((left, right) => right.score - left.score || left.title.localeCompare(right.title));
}

export function suggestArborTopics(notes) {
  const labels = new Map();
  const byNote = new Map();
  for (const note of notes) {
    if (note.archived || note.deleted || typeof note.body !== "string") continue;
    const { headings, passages } = collectPassages(note);
    for (const [key, label] of headings) {
      if (!labels.has(key) && passages.some(passage => passage.heading === key)) labels.set(key, label);
    }
    byNote.set(note.noteId, passages);
  }

  const suggestions = [];
  for (const [id, title] of labels) {
    const passages = [];
    const excerpts = new Set();
    const term = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const phrase = new RegExp("(?:^|[^\\p{L}\\p{N}])" + term + "(?=$|[^\\p{L}\\p{N}])", "u");
    for (const candidates of byNote.values()) {
      const passage = candidates.find(item => item.heading === id && !excerpts.has(topicKey(item.excerpt))) ||
        candidates.find(item => phrase.test(topicKey(item.excerpt)) && !excerpts.has(topicKey(item.excerpt)));
      if (!passage) continue;
      excerpts.add(topicKey(passage.excerpt));
      passages.push(passage);
    }
    if (passages.length >= 2) suggestions.push({ id, title, passages });
  }
  suggestions.sort((left, right) => right.passages.length - left.passages.length || left.title.localeCompare(right.title));
  if (suggestions.length >= MAX_SUGGESTIONS) return suggestions.slice(0, MAX_SUGGESTIONS);
  for (const { score, ...topic } of suggestProseTopics(notes, byNote, labels)) {
    if (suggestions.length >= MAX_SUGGESTIONS) break;
    const noteIDs = new Set(topic.passages.map(passage => passage.noteId));
    const redundant = suggestions.some(existing => (
      existing.id.includes(topic.id) || topic.id.includes(existing.id)
    ) && existing.passages.filter(passage => noteIDs.has(passage.noteId)).length >= Math.min(noteIDs.size, existing.passages.length) * 0.8);
    if (!redundant) suggestions.push(topic);
  }
  return suggestions;
}
