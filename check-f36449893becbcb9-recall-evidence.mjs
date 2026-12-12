import { isCalendarWord, parseRecallCalendar } from "./check-f36449893becbcb9-recall-calendar.mjs";
import { recallAttributedEpisode } from "./check-f36449893becbcb9-recall-episode.mjs";
import { localSourceSupport, requestedValueEvidence } from "./check-f36449893becbcb9-recall-source-support.mjs";
// A corpus contains only currently readable, indexed source passages. Features
// describe source text, its local neighborhood, and its evidence for a clue.
const names = ["mrl1024", "e5"];
const words = (text) =>
  String(text || "")
    .toLowerCase()
    .match(/[a-z0-9]+/gu) || [];
const count = (map, key) => map.set(key, (map.get(key) || 0) + 1);
const sum = (a) => a.reduce((s, v) => s + v, 0);
const average = (a) => sum(a) / Math.max(1, a.length);
const dot = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};
const normalized = (a) => {
  const norm = Math.sqrt(dot(a, a)) || 1;
  return a.map((x) => x / norm);
};
const relative = (a) => {
  const m = average(a),
    sd = Math.sqrt(average(a.map((x) => (x - m) ** 2))) + 1e-5;
  return a.map((x) => (x - m) / sd);
};
const sparseDot = (a, b) => {
  if (a.size > b.size) return sparseDot(b, a);
  let n = 0;
  for (const [t, w] of a) n += w * (b.get(t) || 0);
  return n;
};
function textIndex(texts, stop, unigrams = false) {
  const df = new Map();
  function counts(text) {
    const tokens = words(text.normalize("NFKD").replace(/\p{M}+/gu, "")).filter(
      (t) => t.length >= (unigrams ? 3 : 2) && !stop.has(t),
    );
    const map = new Map();
    tokens.forEach((t, i) => {
      count(map, t);
      if (!unigrams && i) count(map, tokens[i - 1] + " " + t);
    });
    return map;
  }
  const all = texts.map(counts);
  for (const map of all) for (const t of map.keys()) count(df, t);
  function weight(map) {
    let squares = 0;
    for (const [t, n] of map) {
      if (!df.has(t)) {
        map.delete(t);
        continue;
      }
      const w = (1 + Math.log(n)) * (1 + Math.log((1 + texts.length) / (1 + df.get(t))));
      map.set(t, w);
      squares += w * w;
    }
    const norm = Math.sqrt(squares) || 1;
    for (const [t, w] of map) map.set(t, w / norm);
    return map;
  }
  return {
    df,
    vectors: all.map(weight),
    scores: (c) => {
      const q = weight(counts(c));
      return all.map((v) => sparseDot(q, v));
    },
  };
}
function closest(items, similarity, limit, neighbors) {
  return items.map((item, i) => {
    const ids = neighbors ? neighbors(i) : items.keys();
    const hits = [];
    for (const j of ids) if (j !== i) hits.push([j, similarity(item, items[j])]);
    hits.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    return hits.slice(0, limit);
  });
}
function meanVector(vectors) {
  const out = new Float32Array(vectors[0].length);
  for (const v of vectors) for (let i = 0; i < v.length; i++) out[i] += v[i] / vectors.length;
  return out;
}
function role(vector, prototypes) {
  const scores = prototypes.map((v) => dot(v, vector)),
    m = average(scores);
  return scores.map((v) => v - m);
}
function triples(w) {
  return w.slice(2).map((_, i) => w.slice(i, i + 3).join(" "));
}

export function createEvidenceCorpus(notes, policy, encodeToken) {
  const stop = new Set(policy.stop),
    docs = [],
    passages = [];
  const titles = new Map(),
    tokenGroups = new Map(),
    termCount = new Map(),
    tripleCount = new Map();
  for (const note of notes) {
    if (!note.passages.length) continue;
    const i = docs.length;
    const doc = {
      ...note,
      start: passages.length,
      groups: [],
      subject: new Set(words(note.title)),
      roles: {},
    };
    docs.push(doc);
    const title = note.title.toLowerCase();
    count(titles, title);
    for (const t of doc.subject) {
      if (t.length < 3 || stop.has(t) || ["notes", "note", "entries", "entry"].includes(t)) continue;
      if (!tokenGroups.has(t)) tokenGroups.set(t, []);
      tokenGroups.get(t).push(i);
    }
    const w = words(note.body);
    for (const t of new Set(w)) count(termCount, t);
    for (const t of new Set(triples(w))) count(tripleCount, t);
    for (const p of note.passages) passages.push({ ...p, doc: i, roles: {} });
  }
  if (!docs.length) return null;
  const titleIndex = textIndex(
      docs.map((d) => d.title),
      stop,
    ),
    bodyIndex = textIndex(
      docs.map((d) => d.body),
      stop,
    );
  const passageIndex = textIndex(
      passages.map((p) => p.text),
      stop,
    ),
    supportIndex = textIndex(
      passages.map((p) => docs[p.doc].title + " " + p.text),
      stop,
      true,
    );
  const uniqueGroups = new Map(docs.map((_, i) => [String(i), [i]]));
  for (const group of tokenGroups.values())
    if (group.length > 1 && group.length <= Math.min(96, docs.length * 0.18))
      uniqueGroups.set(group.join(","), group);
  const groups = [...uniqueGroups.values()].sort((a, b) => a.length - b.length || a[0] - b[0]);
  groups.forEach((g, j) => {
    if (g.length > 1) for (const i of g) docs[i].groups.push(j);
  });
  const candidates =
    docs.length > 800
      ? (i) => {
          const pool = new Set(docs[i].groups.flatMap((j) => groups[j]));
          // Bound related-source lookup for large libraries. Sample the library
          // in addition to same-subject sources to include differently titled notes.
          for (let j = 0; j < 128; j++) pool.add(Math.floor((i + (j * docs.length) / 128) % docs.length));
          return pool;
        }
      : null;
  const links = closest(titleIndex.vectors, sparseDot, 8, candidates);
  const nearPassages = closest(
    passageIndex.vectors,
    sparseDot,
    1,
    passages.length > 1800
      ? (i) => {
          const n = docs[passages[i].doc],
            pool = new Set();
          for (const j of n.groups)
            for (const k of groups[j]) {
              const d = docs[k];
              for (let p = 0; p < d.passages.length && pool.size < 192; p++) pool.add(d.start + p);
            }
          for (let j = 0; j < 64; j++)
            pool.add(Math.floor((i + (j * passages.length) / 64) % passages.length));
          return pool;
        }
      : null,
  );
  passages.forEach((p, i) => {
    const w = words(p.text),
      terms = new Set(w),
      tri = triples(w).filter((t) => tripleCount.has(t));
    const d = docs[p.doc];
    p.feature = {
      "title-in-body": [...d.subject].filter((t) => terms.has(t)).length / Math.max(1, d.subject.size),
      "source-distinctiveness": tri.length ? average(tri.map((t) => 1 / tripleCount.get(t))) : 1,
      "passage-distinctive-local": 1 - (nearPassages[i][0]?.[1] || 0),
      "title-specificity": 1 / Math.sqrt(titles.get(d.title.toLowerCase())),
      "specific passage":
        sum(
          [...terms]
            .filter((t) => !stop.has(t))
            .map((t) => Math.log((docs.length + 1) / (1 + (termCount.get(t) || 0)))),
        ) / Math.max(1, w.filter((t) => !stop.has(t)).length),
      "length evidence": Math.log1p([...p.text].length),
      "passage count": Math.min(12, d.passages.length),
      quotation: Number(/[“‘"]|\b(?:said|says|told me|according to)\b/iu.test(p.text)),
      "first-person": Number(/\b(?:I|my|our|we)\b/iu.test(p.text)),
    };
  });
  const modelData = {};
  for (const name of names) {
    const whole = docs.map((d) => d.views.whole[name]),
      title = docs.map((d) => d.views.title[name]);
    const mean = meanVector(whole);
    const centered = whole.map((v) => normalized(v.map((x, k) => x - mean[k])));
    const related = closest(centered, dot, 6, candidates);
    const centers = groups.map((g) => {
      const a = normalized(meanVector(g.map((i) => whole[i]))),
        b = normalized(meanVector(g.map((i) => title[i])));
      return normalized(a.map((x, i) => x + b[i]));
    });
    docs.forEach((d, i) => (d.roles[name] = role(whole[i], policy.roles[name])));
    passages.forEach((p) => (p.roles[name] = role(p.views.bare[name], policy.roles[name])));
    modelData[name] = { related, centers };
  }
  return {
    docs,
    passages,
    links,
    groups,
    titleIndex,
    bodyIndex,
    passageIndex,
    supportIndex,
    sourceTerms:sourceTermPostings(docs,stop),
    align:encodeToken ? localSourceSupport(docs,stop,encodeToken) : null,
    detailTerms:detailVocabulary(supportIndex,docs.map(d => d.title + " " + d.body + " " + String(d.createdAt))),
    modelData,
    policy,
    stop,
  };
}

const discourse = {
  uncertainty:
    /\b(maybe|unsure|uncertain|suppose|wonder|question|think|believe|might|feel|learned|realized|consider)\b/iu,
  attributed: /\b(said|asked|heard|told|mentioned|quoted|explained|showed)\b/iu,
  "time-reflect": /\b(before|after|since|now|began|used to|changed|instead|still)\b/iu,
  action: /\b(try|will|tried|want|plan|decided)\b/iu,
};
const months = "january february march april may june july august september october november december".split(
  " ",
);
function treePrediction(policy, features) {
  let score = policy.bias;
  for (const tree of policy.trees) {
    let n = tree[0];
    while (n.length > 1) n = tree[features[policy.features[n[0]]] <= n[1] ? n[2] : n[3]];
    score += n[0];
  }
  return score;
}
function topStats(values) {
  const ranked = [...values].sort((a, b) => b - a),
    at = (n) => ranked[Math.min(n - 1, ranked.length - 1)];
  return [at(1), at(3), at(10), at(1) - average(values), at(1) - at(10)];
}

export function supportFeatures(support, cue, stop) {
  const qTerms = [...new Set(words(cue).filter((w) => w.length >= 3 && !stop.has(w)))];
  const weight = (t) => Math.log1p(support.vectors.length / (support.df.get(t) || 1)),
    weights = qTerms.map(weight),
    total = sum(weights) || 1;
  const cover = average(qTerms.map((t) => Number(support.df.has(t))));
  const weighted = sum(qTerms.map((t, i) => (support.df.has(t) ? weights[i] : 0))) / total;
  const overlap = support.vectors.map((v) => sum(qTerms.map((t, i) => (v.has(t) ? weights[i] : 0))) / total);
  const sorted = support.scores(cue).sort((a, b) => b - a);
  return [
    weighted,
    overlap.reduce((max, x) => Math.max(max, x), 0),
    cover,
    ...[0, 2, 7].map((i) => sorted[Math.min(i, sorted.length - 1)]),
  ];
}

export { dot, relative, normalized, textIndex, topStats };

// A high whole-note similarity can survive the addition of an unrelated
// name, quantity or subject. Check those details against the local sources.
function wordRoot(word) {
  if (word.length < 5) return word;
  return word
    .replace(/ies$/u, "y")
    .replace(/(?:ing|ed|s)$/u, "")
    .replace(/(?<=[ts])ion$|(?<=.{4})ly$/u, "")
    .replace(/e$/u, "");
}

export function detailVocabulary(index, texts = []) {
  const known = new Set([...index.df.keys()].map(wordRoot));
  for (const text of texts)
    for (const match of String(text).matchAll(/\b\d[\d,]*(?:\.\d+)?\b/gu))
      known.add(match[0].replace(/,/gu, ""));
  return known;
}

// Exact local support for a requested transaction or compound object must
// occur in one note. Separate records can individually mention a buyer, an
// amount and an item without documenting that purchase.
export function sourceTermPostings(notes, stop) {
  const postings = new Map();
  const limit = Math.min(256, Math.max(4, Math.ceil(notes.length * 0.08)));
  for (const note of notes) {
    const text = note.title + " " + note.body;
    const roots = new Set(
      words(text)
        .filter((t) => (t.length >= 3 || /\d/u.test(t)) && !stop.has(t))
        .map(wordRoot),
    );
    for (const root of roots) {
      if (postings.get(root) === null) continue;
      let ids = postings.get(root);
      if (!ids) postings.set(root, (ids = new Set()));
      ids.add(note.id);
      if (ids.size > limit) postings.set(root, null);
    }
  }
  return postings;
}

export function sourceConstraint(cue, query, postings, stop) {
  const tokens = words(cue);
  const compoundNoun =
    /^(?:the|that|this|those|these)\s+/iu.test(cue) &&
    tokens.length >= 4 &&
    tokens.slice(1).every((t) => !stop.has(t));
  const relationship =
    /\d|\bhow (?:much|many)\b|\b(?:specifically|covered|covers|purchased|cost|price|invoice|serial number)\b/iu.test(
      query,
    );
  if (!compoundNoun && !relationship) return null;
  const parts = [
    ...new Set(tokens.filter((t) => !stop.has(t) && (t.length >= 3 || /\d/u.test(t))).map(wordRoot)),
  ];
  const postingsForTerms = parts.map((t) => postings.get(t)).filter(Boolean);
  if (compoundNoun && parts.length >= 3 && !postings.has(parts.at(-1))) return new Set();
  if (postingsForTerms.length < 2) return null;
  const counts = new Map();
  for (const ids of postingsForTerms) for (const id of ids) count(counts, id);
  const needed = Math.ceil(postingsForTerms.length * 0.8);
  return new Set([...counts].filter(([, n]) => n >= needed).map(([id]) => id));
}

export function supportedQueryDetails(cue, query, known, stop, paraphrase = false) {
  const normalized = (value) => value.toLowerCase().replace(/[, ]/gu, "");
  const numbers = query.match(/\b\d[\d,]*(?:\.\d+)?\b/gu) || [];
  if (numbers.some((n) => !known.has(normalized(n)))) return false;
  // A named person or project inside a sentence is a concrete constraint.
  const names = [...query.matchAll(/(?<![.!?] )\b[\p{Lu}][\p{Ll}]{2,}\b/gu)]
    .filter((m) => m.index > 0)
    .map((m) => m[0].toLowerCase());
  for (const name of names) {
    const stem = wordRoot(name);
    if (stop.has(name) || isCalendarWord(name) || known.has(stem)) continue;
    // A one-letter typo in a name can still nominate its actual source. The
    // excerpt always retains the original spelling and attribution.
    const near =
      stem.length >= 4 &&
      [...known].some((term) => {
        if (term.length < 3 || term[0] !== stem[0] || Math.abs(term.length - stem.length) > 1) return false;
        let i = 0,
          j = 0,
          edits = 0;
        while (i < term.length && j < stem.length) {
          if (term[i] === stem[j]) {
            i++;
            j++;
            continue;
          }
          if (++edits > 1) return false;
          if (term.length >= stem.length) i++;
          if (stem.length >= term.length) j++;
        }
        return edits + (term.length - i) + (stem.length - j) <= 1;
      });
    if (!near) return false;
  }
  if (paraphrase) return true;
  const parts = words(cue).filter((t) => t.length >= 3 && !stop.has(t));
  if (parts.length < 3) return true;
  const matches = parts.map((part) => known.has(wordRoot(part)));
  // Two missing terms at the end of a grounded subject often name the
  // particular detail sought. A match on its leading subject is insufficient.
  return !matches.some(Boolean) || matches.at(-1) || matches.at(-2);
}

export function scoreEvidenceCue(corpus, cue, query, queryViews, compound, exactIDs, trace) {
  const { docs, passages, groups, links, policy, stop } = corpus;
  const valueEvidence = requestedValueEvidence(compound ? cue : query);
  const title = corpus.titleIndex.scores(cue),
    body = corpus.bodyIndex.scores(cue),
    lex = corpus.passageIndex.scores(cue);
  const admission = supportFeatures(corpus.supportIndex, cue, stop);
  const asks = Number(
    /\b(who said|say|speaker|pastor.s words|quot(?:e|ed|ation)|friend.s words)\b/iu.test(query),
  );
  const personal = Number(/\b(I|my|we|our)\b/iu.test(query));
  const month = months.findIndex((m) => new RegExp("\\b" + m + "\\b", "iu").test(query));
  const features = passages.map((p, i) => {
    const d = docs[p.doc];
    const f = {
      ...p.feature,
      "title-lex": title[p.doc],
      "body-lex": body[p.doc],
      "passage-lex": lex[i],
      "asks-attribution": asks,
      "authored-cue": personal,
      "independent intentions": Number(compound),
      "requested-month":
        month < 0 ? 0 : Math.cos(((new Date(d.createdAt).getUTCMonth() - month) * Math.PI) / 6),
    };
    for (const [key, pat] of Object.entries(discourse)) {
      f[key] = Number(pat.test(p.text));
      f["request " + key] = Number(pat.test(cue));
    }
    return f;
  });
  for (const name of names) {
    const q = queryViews[name],
      roleQ = role(q, policy.roles[name]),
      { centers, related } = corpus.modelData[name];
    const raw = {},
      scaled = {};
    for (const k of ["p", "whole", "bare", "title"]) {
      const source = k === "p" || k === "bare" ? passages : docs;
      raw[k] = source.map((row) => dot(q, row.views[k][name]));
      admission.push(...topStats(raw[k]));
      scaled[k] = relative(raw[k]);
    }
    const maxByDoc = (arr) => docs.map((d) => Math.max(...arr.slice(d.start, d.start + d.passages.length)));
    const best = maxByDoc(scaled.p);
    const evidence = best.map(
      (x, i) =>
        (scaled.whole[i] + 0.7 * x + 2 * body[i]) * passages[docs[i].start].feature["title-specificity"],
    );
    const supportByDoc = docs.map((_, i) => Math.max(0, ...links[i].map(([j, v]) => evidence[j] * v)));
    const sem = docs.map((_, i) =>
      Math.max(0, ...related[i].map(([j, v]) => evidence[j] * Math.max(v, 0) ** 3)),
    );
    const note = maxByDoc(
      passages.map((p, i) => scaled.p[i] + 0.3 * scaled.bare[i] + 0.45 * scaled.whole[p.doc]),
    );
    const means = [],
      tops = [],
      seconds = [];
    for (const g of groups) {
      const ordered = g.map((i) => note[i]).sort((a, b) => b - a);
      means.push(average(ordered));
      tops.push(ordered[0]);
      seconds.push(ordered[Math.min(1, ordered.length - 1)]);
    }
    const cent = relative(centers.map((v) => dot(q, v)));
    const gs = relative(means.map((x, i) => 0.5 * x + 0.4 * tops[i] + 0.65 * seconds[i])).map(
      (x, i) => x + 0.4 * cent[i],
    );
    const selected = docs.map((d, i) =>
      d.groups.length ? d.groups.reduce((a, b) => (gs[a] >= gs[b] ? a : b)) : i,
    );
    passages.forEach((p, i) => {
      const k = p.doc,
        j = selected[k],
        f = features[i];
      for (const field of ["p", "bare", "title", "whole"]) {
        const ix = field === "p" || field === "bare" ? i : k;
        f[name + " " + field] = raw[field][ix];
        f[name + " " + field + " relative"] = scaled[field][ix];
      }
      const values = {
        "best-source": best[k],
        "within-note": scaled.p[i] - best[k],
        "other-title-evidence": supportByDoc[k],
        "related-notes": sem[k],
        "related mean": means[j],
        "related max": tops[j],
        "related corroboration": seconds[j],
        centroid: cent[j],
        "vs context": note[k] - gs[j],
        "intent alignment": dot(roleQ, p.roles[name]),
      };
      for (const [label, value] of Object.entries(values)) f[name + " " + label] = value;
      for (let v = 0; v < roleQ.length; v++) {
        f[name + " role source " + v] = p.roles[name][v];
        f[name + " role note " + v] = docs[k].roles[name][v];
      }
    });
  }
  const support = corpus.align?.(cue, query, compound);
  const followup =
    /\b(?:how|why|whether|what)\b.{0,40}\b(?:result|outcome|after|fix|repair|verified|check)\b/iu.test(query);
  const asksForSequence =
    /\b(?:why|what (?:made|caused)|reason)\b/iu.test(query) &&
    /\band\s+(?:how|what|which|the (?:trick|change|adjustment))\b/iu.test(query);
  const asksForResponse =
    !compound &&
    /(?:,|\band)\s+(?:and\s+)?(?:what did I (?:change|do|try|decide)|how did I (?:respond|react|follow up))\b/iu.test(
      query,
    );
  const asksForOutcome =
    /\b(?:turn out|what happened (?:next|after)|whether (?:it|that) worked|the next test|the result|the outcome)\b/iu.test(
      query,
    );
  const asksForMultipleSources =
    /\b(?:both|each|alongside|compare|respectively|as well as|first.+then|before.+after)\b/iu.test(query) ||
    /(?:what|where|how|why).+\band\s+(?:what|where|how|why)\b/iu.test(query);
  const confidence = 1 / (1 + Math.exp(-policy.gate.bias - dot(admission, policy.gate.weights)));
  // A well-separated passage can be a strong match in an unfamiliar library even
  // when the overall distribution differs from the ranker's training corpus.
  const direct = features.map(
    (f) =>
      0.55 * f["e5 bare relative"] +
      0.25 * f["e5 p relative"] +
      0.15 * f["mrl1024 bare relative"] +
      0.05 * f["e5 whole relative"],
  );
  const peak = direct.reduce((highest, value) => Math.max(highest, value), -Infinity);
  const passageWeight = confidence >= policy.gate.threshold ? 0.06 : 1.35;
  const pool = docs
    .map((d, k) => {
      const match = support?.[k];
      let score = -Infinity,
        best,
        directPeak = -Infinity,
        directRaw = 0;
      const ranked = [];
      for (let i = d.start; i < d.start + d.passages.length; i++) {
        const source = match?.scores[i - d.start];
        directPeak = Math.max(directPeak, direct[i]);
        directRaw = Math.max(directRaw, features[i]["e5 bare"], features[i]["e5 p"]);
        const value =
          treePrediction(policy, features[i]) +
          Math.max(0, direct[i] - 1.4) * passageWeight +
          (source
            ? (match.explicit || match.conjunctive ? 2.4 : 0.45) * source.score +
              1.8 * Number(match.hasNames && source.namedPassage) +
              1.5 * Number(source.attributedPassage === true && source.alignment >= 0.25) +
              (match.calendar ? 2 * match.calendar.strength + 1.4 * source.datedPassage : 0) +
              (match.explicit ? 0.65 * Number(match.who && match.when) : 0)
            : 0);
        const passage = passages[i];
        ranked.push({ passage, value, passageIndex: i - d.start, features: features[i] });
        if (value > score) {
          score = value;
          best = passage;
        }
      }
      if ((match?.asksSpeaker || match?.namedParticipant) && match.who) {
        const named = ranked.filter((r) => match.scores[r.passageIndex].namedPassage);
        const stated = named.filter((r) => match.scores[r.passageIndex].attributedPassage && match.scores[r.passageIndex].alignment >= 0.25);
        const supported = stated.length ? stated : named;
        if (supported.length) best = supported.reduce((a, b) => (a.value >= b.value ? a : b)).passage;
      }
      let nominated = [];
      if (match?.conjunctive) {
        const nominees = ["cause", "result"]
          .map(
            (role) =>
              ranked.filter((r) => match.scores[r.passageIndex][role]).sort((a, b) => b.value - a.value)[0],
          )
          .filter(Boolean);
        if (nominees.length === 2) {
          score += 4;
          best = nominees[0].passage;
          nominated = nominees
            .slice(1)
            .map((r) => r.passage)
            .filter((p) => p !== best);
        }
      }
      const requestsOutcome = asksForOutcome && !compound && match?.asksSpeaker && /\band\b/iu.test(query);
      if (asksForResponse || requestsOutcome) {
        const attributed = match?.asksSpeaker
          ? ranked.find((row) => row.passage === best && match.scores[row.passageIndex].namedPassage)
          : ranked.find((row) => row.passage === best);
        const after = attributed && ranked.filter((row) => row.passageIndex > attributed.passageIndex);
        const actions =
          after &&
          after.filter((row) =>
            /\b(?:I|we)\s+(?!said\b|wrote\b|wondered\b|logged\b)[\p{L}]+(?:ed|t)\b/iu.test(row.passage.text),
          );
        const changed = asksForResponse ? actions?.[0] : null;
        const tested =
          after &&
          asksForOutcome &&
          after.find(
            (row) =>
              row.passageIndex > (changed?.passageIndex ?? attributed.passageIndex) &&
              /\b(?:test|result|after|later|then|when|follow-up|check|next)\b/iu.test(row.passage.text),
          );
        if (asksForResponse && changed) {
          score += 0.7 + Number(Boolean(tested));
          nominated = [changed.passage, ...(tested ? [tested.passage] : [])];
        } else if (requestsOutcome && tested) {
          score += 0.7;
          nominated = [tested.passage];
        }
      }
      const episode = !compound && recallAttributedEpisode(query, ranked, match);
      if (episode) {
        score += 1.5 + .75 * episode.additional.length;
        best = episode.primary;
        nominated = episode.additional;
      }
      // In a short account of a problem and its outcome, the second excerpt can
      // be essential even if it uses different words from the original clue.
      if (asksForSequence && ranked.length === 2 && !nominated.length) {
        const [first, second] = ranked;
        if (
          first.features["e5 bare"] >= 0.75 &&
          second.features["e5 bare"] >= 0.73 &&
          !/^(?:I (?:wrote this down|want to remember this)|this is a reminder)\b/iu.test(second.passage.text)
        ) {
          best = first.passage;
          if (!compound) nominated = [second.passage];
        }
      }
      if (valueEvidence) {
        const supported = ranked.filter(({ passage }) => valueEvidence(passage.text));
        if (supported.length) {
          const winner = supported.reduce((left, right) => left.value >= right.value ? left : right);
          best = winner.passage;
          score = winner.value;
        }
      }
      const otherPassages =
        compound || (match?.explicit && !followup && !asksForMultipleSources)
          ? []
          : ranked
              .filter(
                ({ passage, features: f }) =>
                  passage.range &&
                  best.range &&
                  (passage.range.end <= best.range.start || passage.range.start >= best.range.end) &&
                  passage.text !== best.text &&
                  (!valueEvidence || valueEvidence(passage.text)) &&
                  (followup || f["source-distinctiveness"] > 0.28) &&
                  (f["passage-lex"] > 0 || Math.max(f["e5 bare relative"], f["mrl1024 bare relative"]) > 0.65),
              )
              .sort((a, b) => b.value - a.value)
              .slice(0, 2);
      const candidateRanges = compound
        ? ranked
            .filter(
              (r) =>
                r.passage !== best && (!valueEvidence || valueEvidence(r.passage.text)) &&
                (r.features["passage-lex"] > 0 || direct[r.passageIndex + d.start] > 0.8),
            )
            .sort((a, b) => b.value - a.value)
            .slice(0, 3)
            .map((r) => ({ range: r.passage.range, value: r.value, text: r.passage.text }))
        : undefined;
      return {
        id: d.id,
        support: match,
        candidateRanges,
        directPeak,
        directRaw,
        episode: Boolean(episode),
        title: d.title,
        text: best.text,
        bestRangeValue: ranked.find((row) => row.passage === best)?.value,
        sourceRevision: d.sourceRevision,
        range: best.range,
        additionalRanges: [...new Set([...nominated, ...otherPassages.map((row) => row.passage)])]
          .filter((p) => p !== best)
          .slice(0, 2)
          .map((p) => p.range),
        score,
      };
    })
    .sort((a, b) => b.score - a.score || String(a.id).localeCompare(String(b.id)))
    .slice(0, 64);
  // Keep room for competing notes when their evidence is similarly strong.
  for (let i = 0; i < pool.length; i++) {
    if (
      !followup &&
      !asksForResponse &&
      !pool[i].episode &&
      pool[i].additionalRanges.length > 1 &&
      pool[i].score - (pool[i + 1]?.score ?? -Infinity) < 1
    ) {
      pool[i].additionalRanges.length = 1;
    }
  }
  const calendarCue = parseRecallCalendar(cue).subject;
  const calendarSubject = parseRecallCalendar(query).subject;
  const constraint = sourceConstraint(calendarCue, calendarSubject, corpus.sourceTerms, stop);
  const details = supportedQueryDetails(
    calendarCue,
    calendarSubject.replace(/\b(?:19|20)\d{2}\b/gu, ""),
    corpus.detailTerms,
    stop,
  );
  const flexible =
    /\b(?:why|how|what (?:made|led|changed)|what helped|which (?:change|adjustment)|remember|described)\b/iu.test(
      cue + " " + query,
    );
  const groundedDetails =
    details ||
    (flexible && supportedQueryDetails(calendarCue, calendarSubject, corpus.detailTerms, stop, true));
  const eligible = pool.filter((row) => {
    if (exactIDs.has(row.id) || !groundedDetails || (constraint && !constraint.has(row.id)) ||
        (valueEvidence && !valueEvidence(row.text))) return false;
    const m = row.support;
    if (!m) return confidence >= policy.gate.threshold;
    if (m.calendar?.excludes || !m.valueSupported) return false;
    if (!m.who && (m.namedParticipant || confidence < policy.gate.threshold)) return false;
    if (m.hasTime && !m.when && !details) return false;
    const strong = m.scores.some((s) => s.alignment >= 0.48 && (s.weakest >= 0.22 || s.namedPassage));
    const directMatch =
      (flexible || m.requiresValue || m.calendar?.strength >= 0.65) &&
      row.directRaw >= 0.785 &&
      row.directPeak >= Math.max(1.65, peak - 1.7);
    const speaker = m.asksSpeaker && m.scores.some((s) => s.namedPassage && s.alignment >= 0.3);
    const sequence =
      m.conjunctive && m.scores.some((s) => s.cause) && m.scores.some((s) => s.result && s.alignment >= 0.4);
    return (
      (confidence >= policy.gate.threshold && details) ||
      directMatch ||
      (m.explicit && strong) ||
      speaker ||
      sequence
    );
  });
  trace?.({ pool, eligible });
  return eligible.map(({ support, directPeak, directRaw, episode, ...row }) => row);
}
