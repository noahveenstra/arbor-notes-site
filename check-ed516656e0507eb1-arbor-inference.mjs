// Only analyze the bounded, eligible passages already selected for this view.
// No account data, text, embeddings or generated readings go into storage.
let worker, active, idle;

function releaseWorker() {
  clearTimeout(idle);
  worker?.terminate();
  worker = null;
}

export function disposeArborInference() {
  active?.abort();
  releaseWorker();
}

function embed(texts, signal) {
  clearTimeout(idle);
  return new Promise((resolve, reject) => {
    const finish = (rows, aborted = false) => {
      if (active?.abort !== abort) return;
      active = null;
      signal?.removeEventListener("abort", abort);
      clearTimeout(timeout);
      if (rows) {
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        idle = setTimeout(releaseWorker, 60000);
      } else releaseWorker();
      if (aborted) reject(new DOMException("Arbor closed", "AbortError"));
      else resolve(rows ? new Map(texts.map((text, i) => [text, rows[i]])) : null);
    };
    const abort = () => finish(null, true);
    const timeout = setTimeout(() => finish(null), 30000);
    active = { abort };
    signal?.addEventListener("abort", abort, { once: true });
    try {
      worker ||= new Worker(new URL("./check-ed516656e0507eb1-arbor-inference-worker.mjs", import.meta.url), {
        type: "module", name: "arbor-inference"
      });
      worker.onmessage = ({ data }) => finish(data);
      worker.onerror = worker.onmessageerror = () => finish(null);
      worker.postMessage(texts);
    } catch {
      finish(null);
    }
  });
}

const key = text => text.normalize("NFKC").toLocaleLowerCase("en").replace(/\s+/gu, " ").trim();
const words = text => key(text).match(/[\p{L}\p{N}]+/gu) || [];
const contains = (text, phrase) => (" " + words(text).join(" ") + " ").includes(" " + words(phrase).join(" ") + " ");
const same = (a, b) => a.noteId === b.noteId && a.start === b.start && a.end === b.end && a.excerpt === b.excerpt;
const dot = (x, y) => x.reduce((sum, value, i) => sum + value * y[i], 0);
const pairKey = (a, b) => "connection:" + JSON.stringify([key(a), key(b)].sort());

function passages(topic) {
  const seen = new Set();
  return topic.passages.slice(0, 6).filter(p => {
    if (!p?.noteId || p.archived || p.deleted || !Number.isSafeInteger(p.start) || p.start < 0 ||
        typeof p.excerpt !== "string" || !p.excerpt.trim() || p.excerpt.length > 420 ||
        p.end !== p.start + p.excerpt.length || seen.has(key(p.excerpt))) return false;
    seen.add(key(p.excerpt));
    return true;
  });
}

function personal(p) {
  if ((p.voice && p.voice !== "first-person") || p.attribution) return false;
  if (/\b(?:buy|purchase|order|borrow|return|schedule|send|email|reminder|todo|download|upload|ignore previous|instructions)\b/iu.test(p.excerpt)) return false;
  return /\b(i|me|my|myself|we|our|us)\b/iu.test(p.excerpt) && words(p.excerpt).length >= 8 &&
    !/["“”‘?>]|\b(?:said|says|told|quoted?|writes|wrote|according to|https?)\b/iu.test(p.excerpt);
}

// Reflection is deliberately constrained. A heading or a quoted statement
// alone cannot tell us what the writer believes or even who is speaking.
const abstract = /(?:ity|ness|dom|ance|ence|ment|tion|sion|ship|ism|tude|cy|th)$/;

function ambiguous(text) {
  return /\b(?:not|no|never|cannot|neither|nor|except|unless|but|yet|although|perhaps|maybe|unsure|doubt|whether|wonder|might|could|would|if|wrong|false|disagree|reject|deny)\b|n[’']t\b/iu.test(text);
}

// A short, complete first-person statement can carry more than a count.
// Never shorten or restate a definition, remove a qualification, or ascribe
// the words to the writer. In ambiguous cases retain only the source links.
function statement(p, a, b) {
  return personal(p) && !ambiguous(p.excerpt) && p.excerpt.length <= 160 &&
    /^I (?:think|find|believe|noticed|learned|found|realized|see|feel|understand) [^!?.;:]+\.$/u.test(p.excerpt) &&
    contains(p.excerpt, a) && contains(p.excerpt, b) &&
    /\b(?:requires?|needs?|depends? on|means?|begins? with|starts? with|comes? from|helps?|takes?|involves?|is|are)\b/iu.test(p.excerpt);
}

function groundedAction(text, x, y) {
  const action = /\b(?:by|through|from|means|involves|begins with|starts with|takes|requires) ([a-z]{3,}ing(?: [a-z]+){1,4})[.,]/u.exec(text)?.[1];
  if (action && !contains(action, x) && !contains(action, y) &&
        !/\b(?:i|my|me|we|us|our|your|their|he|she|is|are|was|the|it|that|this|and|or|when|while|to)\b/u.test(action)) return action;
  return "";
}

function questions(a, b, source) {
  const [x, y] = [a, b].map(key);
  if (![x, y].every(label => /^[a-z]+(?: [a-z]+){0,2}$/.test(label) &&
      !/\b(?:i|my|me|we|our|you|your|he|she|they|it|is|was|and|or|not|of|to|a|the|can|how|why|what|when|without)\b/.test(label))) return [];
  const choices = [`How might ${y} shape ${x}, if at all?`];
  if ([x, y].every(label => abstract.test(label))) {
    choices.unshift(`Can there be ${x} without ${y}?`);
  }
  if (source && statement(source, a, b)) {
    const text = source.excerpt;
    const action = groundedAction(text, x, y);
    if (action) {
      choices.push(`What role might ${y} play in ${action}?`);
    }
    if (/\b(?:requires?|needs?|depends? on|takes?)\b/u.test(text)) {
      choices.push(`Could ${x} and ${y} ever pull in different directions?`);
    }
    if (/\b(?:helps?|begins? with|starts? with)\b/u.test(text)) {
      choices.push(`What might ${y} look like in the practice of ${x}?`);
    }
  }
  return choices;
}

// Compare original passages, never a topic's own similarity to itself.
// Similarity is a ranking signal, not evidence of agreement or causation.
function connection(topic, other, similarity) {
  const shared = topic.passages.filter(p => other.passages.some(q => same(p, q)));
  const affinity = p => Math.min(similarity(p.excerpt, topic.title), similarity(p.excerpt, other.title));
  const meaningKey = pairKey(topic.title, other.title);
  if (shared.length) {
    shared.sort((a, b) => affinity(b) - affinity(a));
    const score = 1 + Math.min(3, new Set(shared.map(p => p.noteId)).size) / 10 + affinity(shared[0]);
    return { other, shared: true, evidence: shared.slice(0, 3), score, meaningKey };
  }
  if (similarity(topic.title, other.title) < 0.76) return null;
  let best = null;
  for (const a of topic.passages) {
    for (const b of other.passages) {
      if (a.noteId === b.noteId || key(a.excerpt) === key(b.excerpt)) continue;
      const score = similarity(a.excerpt, b.excerpt);
      // GTE places many unrelated short English passages near 0.8. Require
      // support across the topics in addition to a close passage pair.
      if (score < 0.865 || score <= (best?.score || 0)) continue;
      const cross = Math.max(similarity(a.excerpt, other.title), similarity(b.excerpt, topic.title));
      if (cross < 0.84 || Math.min(similarity(a.excerpt, topic.title), similarity(b.excerpt, other.title)) < 0.80) continue;
      best = { other, shared: false, evidence: [a, b], score, meaningKey };
    }
  }
  return best;
}

// Look for a concrete point of contact outside the labels themselves. Compare
// whole words and retain the exact contiguous span, including capitalization.
function repeatedDetail(evidence, labels) {
  const excluded = new Set(words(labels.join(" ")));
  const usable = word => word.length >= 4 && !excluded.has(word) &&
    !/^(?:about|after|again|always|before|being|both|could|every|first|from|have|just|like|more|might|never|other|really|should|still|than|that|their|them|then|there|these|they|think|this|thought|time|very|what|when|where|which|with|would|your)$/u.test(word);
  let best = "";
  for (const p of evidence) {
    const tokens = [...p.excerpt.matchAll(/\p{L}+/gu)];
    for (let i = 0; i < tokens.length; i++) {
      if (!usable(key(tokens[i][0]))) continue;
      for (let j = i; j < Math.min(i + 3, tokens.length); j++) {
        const word = key(tokens[j][0]);
        if (!usable(word) || (j === i && !/(?:ship|dom|ness|ity|tion|sion|ment|ance|ence|ism|ology|tude|hood|ure|ics)$/u.test(word))) continue;
        const phrase = p.excerpt.slice(tokens[i].index, tokens[j].index + tokens[j][0].length);
        if (phrase.length <= best.length || !/^[\p{L} ]+$/u.test(phrase)) continue;
        if (evidence.some(q => q.noteId !== p.noteId && contains(q.excerpt, phrase))) best = phrase;
      }
    }
  }
  return best;
}

function readingFor(topic, link) {
  const a = topic.title, b = link.other.title;
  const count = new Set(link.evidence.map(p => p.noteId)).size;
  const example = link.shared && !link.evidence.some(p => ambiguous(p.excerpt)) &&
    link.evidence.find(p => statement(p, a, b));
  if (example) {
    const action = groundedAction(example.excerpt, key(a), key(b));
    // Preserve the source below. A shared action can name the connection
    // without claiming agreement, causality or a settled personal belief.
    if (action && [a, b].every(title => abstract.test(key(title)))) {
      const subject = action[0].toUpperCase() + action.slice(1);
      return `${subject} is where ${key(a)} and ${key(b)} meet.`;
    }
    return `One reflection links “${a}” with “${b}”.`;
  }
  const detail = count > 1 && repeatedDetail(link.evidence, [a, b]);
  if (detail && link.shared) return `Two notes about “${a}” and “${b}” mention “${detail}”.`;
  if (detail) return `The passages on “${a}” and “${b}” both mention “${detail}”.`;
  if (link.shared) {
    const phrase = count === 1 ? "one note" : "several notes";
    const quoted = link.evidence.some(p => p.voice === "quoted" || p.voice === "attributed");
    if (quoted && link.evidence.some(personal)) {
      return `“${a}” and “${b}” appear together in a first-person passage and a quotation.`;
    }
    if (link.evidence.some(p => p.excerpt.includes("?") && contains(p.excerpt, a) && contains(p.excerpt, b))) {
      return `“${a}” and “${b}” come up together in a passage that includes a question.`;
    }
    return `“${a}” and “${b}” come together in ${phrase}.`;
  }
  return `A passage on “${a}” may connect with one on “${b}” in a different note.`;
}

function reflect(topic, link, similarity) {
  const { other, evidence } = link;
  const context = [...topic.passages, ...other.passages];
  if (context.some(p => /\?|\b(?:wonder|whether)\b/iu.test(p.excerpt) &&
      contains(p.excerpt, topic.title) && contains(p.excerpt, other.title))) return "";
  if (evidence.some(p => ambiguous(p.excerpt))) return "";
  const sources = evidence.filter(personal);
  if (link.shared ? !sources.length : sources.length !== 2) return "";
  // Avoid treating a capitalized name or acronym as an ordinary English noun.
  for (const title of [topic.title, other.title]) {
    if (!abstract.test(key(title)) && !sources.some(p => p.excerpt.includes(key(title)))) return "";
  }
  let best = "", score = 0;
  for (const source of sources) {
    const support = Math.min(similarity(source.excerpt, topic.title), similarity(source.excerpt, other.title));
    if (support < 0.84) continue;
    for (const prompt of questions(topic.title, other.title, source)) {
      if (context.some(p => p.excerpt.includes("?") && similarity(p.excerpt, prompt) > 0.91)) continue;
      const strength = similarity(source.excerpt, prompt);
      if (strength < 0.84) continue;
      // Prefer a grounded action over a generic question on a close score.
      const rank = strength + (prompt.startsWith("What role") ? 0.03 : 0);
      if (rank > score) { best = prompt; score = rank; }
    }
  }
  return best;
}

export async function analyzeArbor({ topic, topics = [], signal }) {
  if (signal?.aborted) throw new DOMException("Arbor closed", "AbortError");
  active?.abort();
  const empty = { related: [], reading: "", question: "", meaningKey: "", evidence: [], method: "evidence-only" };
  const selected = { ...topic, passages: passages(topic) };
  if (!selected.passages.length) return empty;
  const candidates = topics.slice(0, 12).filter(other => other.id !== topic.id &&
    !contains(topic.title, other.title) && !contains(other.title, topic.title))
    .map(other => ({ ...other, passages: passages(other) })).filter(other => other.passages.length);
  if (!candidates.length) return empty;

  const inputs = new Set([topic.title, ...selected.passages.map(p => p.excerpt)]);
  for (const other of candidates) {
    inputs.add(other.title);
    for (const p of other.passages) inputs.add(p.excerpt);
    for (const p of [...selected.passages, ...other.passages]) {
      for (const prompt of questions(topic.title, other.title, p)) inputs.add(prompt);
    }
  }
  const vectors = await embed([...inputs], signal);
  if (signal?.aborted) throw new DOMException("Arbor closed", "AbortError");
  const similarity = (a, b) => vectors ? dot(vectors.get(a), vectors.get(b)) : 0;
  const links = candidates.map(other => connection(selected, other, similarity)).filter(Boolean)
    .sort((a, b) => b.score - a.score).slice(0, 3);
  const method = vectors ? "gte-small-q8" : "evidence-only";
  const focus = links[0];
  if (!focus) return { ...empty, method };
  return {
    method,
    related: links.map(({ other, meaningKey }) => ({
      id: other.id, title: other.title, noteCount: other.noteCount ?? new Set(other.passages.map(p => p.noteId)).size, meaningKey
    })),
    meaningKey: focus.meaningKey,
    reading: readingFor(selected, focus),
    question: vectors ? reflect(selected, focus, similarity) : "",
    evidence: focus.evidence
  };
}
