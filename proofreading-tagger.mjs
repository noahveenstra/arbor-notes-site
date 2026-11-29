// A small English part-of-speech tagger. Offsets remain in the original note.
const TOKEN = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*|\d+(?:[.,]\d+)*|[^\s]/gu;

function tokenizeForGrammar(text) {
  const tokens = [];
  for (const match of text.matchAll(TOKEN)) {
    const word = match[0];
    const contraction = word.match(/(.+?)(n['’]t|['’](?:re|ve|ll|s|d|m))$/iu);
    const parts = contraction ? contraction.slice(1) : [word];
    let start = match.index;
    for (const part of parts) {
      tokens.push({ text: part, lower: part.toLowerCase().replace(/’/gu, "'"), start, end: start + part.length });
      start += part.length;
    }
  }
  return tokens;
}

function normalized(word) {
  return /\d/u.test(word) ? "<number>" : word.toLowerCase().replace(/’/gu, "'");
}

function grammarFeatures(words, index, previous, earlier) {
  const current = words[index];
  const word = normalized(current);
  const left = index ? normalized(words[index - 1]) : "<start>";
  const right = index + 1 < words.length ? normalized(words[index + 1]) : "<end>";
  return ["bias", "w=" + word, "l=" + left, "r=" + right,
    "wl=" + word + " " + left, "wr=" + word + " " + right,
    "p=" + word.slice(0, 3), "s=" + word.slice(-2), "s3=" + word.slice(-3),
    "ls=" + left.slice(-3), "rs=" + right.slice(-3),
    "tag=" + previous, "tags=" + earlier + " " + previous, "wt=" + word + " " + previous,
    "st=" + word.slice(-3) + " " + previous,
    "shape=" + (/^\p{Lu}{2}/u.test(current) ? "upper" : /^\p{Lu}/u.test(current) ? "title" : "other")];
}

function tagForGrammar(tokens, model) {
  const words = tokens.map(token => token.text);
  let previous = "<start>";
  let earlier = "<start>";
  const scores = new Int32Array(model.tags.length);
  return tokens.map((token, index) => {
    scores.fill(0);
    for (const feature of grammarFeatures(words, index, previous, earlier)) {
      const row = Object.hasOwn(model.weights, feature) ? model.weights[feature] : [];
      for (let i = 0; i < row.length; i += 2) scores[row[i]] += row[i + 1];
    }
    let best = 0;
    let second = -Infinity;
    for (let i = 1; i < scores.length; i++) {
      if (scores[i] > scores[best]) {
        second = scores[best];
        best = i;
      } else {
        second = Math.max(second, scores[i]);
      }
    }
    earlier = previous;
    previous = model.tags[best];
    return { ...token, tag: previous, margin: scores[best] - second };
  });
}

export { grammarFeatures, tagForGrammar, tokenizeForGrammar };
