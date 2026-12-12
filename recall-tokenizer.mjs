export const MODEL_REVISION = "5927d1727bb12db490052a1b33265ad78058de08";
export const LOCAL_MODEL_ID = "gte-small@" + MODEL_REVISION;

let wordPieceVocabPromise;

export function loadWordPieceVocab() {
  if (wordPieceVocabPromise) return wordPieceVocabPromise;
  const url = new URL("./models/" + LOCAL_MODEL_ID + "/tokenizer.json", import.meta.url);
  wordPieceVocabPromise = readTokenizerText(url).then(function (text) {
    return new Map(Object.entries(JSON.parse(text).model.vocab));
  }).catch(function (error) {
    wordPieceVocabPromise = undefined;
    throw error;
  });
  return wordPieceVocabPromise;
}

async function readTokenizerText(url) {
  if (url.protocol === "file:") {
    const fs = await import("node:fs/promises");
    return fs.readFile(url, "utf8");
  }
  const response = await fetch(url.href, {
    integrity: "sha384-HeIPz/OAMjwtnfFErZ6kWdiJRpcbONSVdxzAE+biELjHwSEz+zKlWycqhKVwoUIm"
  });
  if (!response.ok) throw new Error("The on-device tokenizer could not be read from Arbor");
  return response.text();
}

function isBertControl(code) {
  if (code === 0x09 || code === 0x0a || code === 0x0d) return false;
  return /\p{C}/u.test(String.fromCodePoint(code));
}

function isBertWhitespace(code) {
  if (code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) return true;
  return /\p{Zs}/u.test(String.fromCodePoint(code));
}

function isBertPunctuation(char) {
  const code = char.codePointAt(0);
  if ((code >= 33 && code <= 47) || (code >= 58 && code <= 64) || (code >= 91 && code <= 96) || (code >= 123 && code <= 126)) return true;
  return /\p{P}/u.test(char);
}

function isChineseChar(code) {
  return (code >= 0x4E00 && code <= 0x9FFF)
    || (code >= 0x3400 && code <= 0x4DBF)
    || (code >= 0x20000 && code <= 0x2A6DF)
    || (code >= 0x2A700 && code <= 0x2B73F)
    || (code >= 0x2B740 && code <= 0x2B81F)
    || (code >= 0x2B820 && code <= 0x2CEAF)
    || (code >= 0xF900 && code <= 0xFAFF)
    || (code >= 0x2F800 && code <= 0x2FA1F);
}

function normalizeBertText(text) {
  let cleaned = "";
  for (const char of text) {
    const code = char.codePointAt(0);
    if (code === 0 || code === 0xFFFD || isBertControl(code)) continue;
    if (isBertWhitespace(code)) { cleaned += " "; continue; }
    if (isChineseChar(code)) { cleaned += " " + char + " "; continue; }
    cleaned += char;
  }
  return cleaned.toLowerCase().normalize("NFD").replace(/\p{M}+/gu, "");
}

function basicBertTokens(text) {
  const words = normalizeBertText(text).split(/\s+/).filter(Boolean);
  const tokens = [];
  words.forEach(function (word) {
    let current = "";
    for (const char of word) {
      if (isBertPunctuation(char)) {
        if (current) tokens.push(current);
        tokens.push(char);
        current = "";
      } else current += char;
    }
    if (current) tokens.push(current);
  });
  return tokens;
}

function wordPieceTokens(word, vocab) {
  if ([...word].length > 100) return ["[UNK]"];
  const chars = [...word];
  const pieces = [];
  let start = 0;
  while (start < chars.length) {
    let end = chars.length;
    let found = "";
    while (start < end) {
      const piece = (start === 0 ? "" : "##") + chars.slice(start, end).join("");
      if (vocab.has(piece)) { found = piece; break; }
      end -= 1;
    }
    if (!found) return ["[UNK]"];
    pieces.push(found);
    start = end;
  }
  return pieces;
}

export async function recallTokenizer() {
  const vocabulary = await loadWordPieceVocab();
  return text => basicBertTokens(text).flatMap(word => wordPieceTokens(word, vocabulary).map(piece => vocabulary.get(piece)));
}

export function countWordPieces(text, vocab) {
  return basicBertTokens(text).reduce(function (count, word) {
    return count + wordPieceTokens(word, vocab).length;
  }, 0);
}

