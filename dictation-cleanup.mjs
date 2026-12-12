// Display text only. The caller retains the original recognition result for recovery.
// Limit deletions to English hesitations and incomplete, immediately restarted phrases.
const hesitation = /^(?:[Uu]m+|[Uu]h+|[Ee]rm+)([,;.!?]?)$/;
const mention = /^(?:say|says|saying|said|spell|spelled|word|letter|sound|called|an)$/i;
const restart = /^(?:i|we|they|he|she|the|a|an|my|our|your|to|and|or)$/i;
const phrase = /^(?:i|we|they|he|she) (?:need|want|have|think|was|were|am|are|can|should|will|would|could|(?:was|were|am|are) (?:hoping|wondering|trying|thinking|planning)|(?:want|need|have) (?:a|an|the)|would like to|don't|don't want|need to|want to|have to|was going to|were going to)$/i;

function removeRestart(words) {
  // Keep the first spelling. Require a continuation
  // so a repeated sentence, a sign-off or a complete short reply survives.
  for (let size = Math.min(4, Math.floor(words.length / 2)); size > 0; size--) {
    const first = words.slice(-2 * size, -size).join(" ").replace(/,$/, "");
    if (!(size === 1 ? restart : phrase).test(first)) continue;
    const second = words.slice(-size).join(" ");
    if (first.toLowerCase() !== second.toLowerCase()) continue;
    words.length -= size;
    words[words.length - 1] = words.at(-1).replace(/,$/, "");
    return;
  }
}

function cleanSentence(sentence) {
  const tokens = sentence.split(" ");
  // Bare "um" is also a common word in German and Portuguese.
  const english = /\b(?:i|we|you|he|she|it|they|the|and|to|is|are|was|will|can|my|this|that|please)\b/i.test(sentence);
  const words = [];
  let quoted = false;
  for (const [index, token] of tokens.entries()) {
    const inside = quoted;
    if (/^["“‘']/.test(token)) quoted = true;
    if (/["”’'][.,!?;:]?$/.test(token)) quoted = false;
    const filler = hesitation.exec(token);
    if (!inside && filler && !mention.test(words.at(-1)) &&
        (english || !/^[Uu]m$/.test(token))) {
      const mark = filler[1];
      if (words.length && mark && ".!?".includes(mark)) {
        words[words.length - 1] = words.at(-1).replace(/[,;]$/, "") + mark;
      } else if (words.at(-1)?.endsWith(",") && mark === ",") {
        words[words.length - 1] = words.at(-1).slice(0, -1);
      }
      continue;
    }
    words.push(token);
    if (!inside && !quoted && index + 1 < tokens.length) removeRestart(words);
  }
  return words.join(" ");
}

export function cleanDictation(rawText) {
  const blocks = [];
  for (const line of rawText.trim().split(/[\r\n]+/)) {
    let paragraph = [];
    let length = 0;
    const text = line.trim().replace(/\s+/g, " ").replace(/ ([,.;:!?])/g, "$1");
    // Whisper can punctuate a false start as a complete sentence. Restrict
    // this repair to an unfinished infinitive and an immediate continuation.
    const joined = text.replace(/\b((?:I|we|they|he|she) (?:need|want|have|was going|were going) to)\. \1 (?=\p{L})/giu, "$1 ");
    for (const sentence of joined.split(/(?<!\b(?:Mr|Mrs|Ms|Dr|Prof|[A-Z])\.)(?<=[.!?]) /)) {
      const cleaned = cleanSentence(sentence);
      if (!cleaned) continue;
      if (paragraph.length === 3 || (length && length + cleaned.length > 420)) {
        blocks.push(paragraph.join(" "));
        paragraph = [];
        length = 0;
      }
      paragraph.push(cleaned);
      length += cleaned.length + 1;
    }
    if (paragraph.length) blocks.push(paragraph.join(" "));
  }
  return blocks.join("\n\n") || rawText.trim();
}
