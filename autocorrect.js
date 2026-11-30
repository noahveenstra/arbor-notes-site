(function attachArborAutocorrect(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ArborAutocorrect = api;
})(globalThis, function createArborAutocorrect() {
  const SUBJECTS = /\b(?:i|you|we|they|he|she|it)\s+$/iu;
  const CONTRACTIONS = Object.freeze({
    im: "I'm",
    imm: "I'm",
    ive: "I've",
    dont: "don't",
    doesnt: "doesn't",
    didnt: "didn't",
    isnt: "isn't",
    arent: "aren't",
    wasnt: "wasn't",
    werent: "weren't",
    hasnt: "hasn't",
    havent: "haven't",
    hadnt: "hadn't",
    couldnt: "couldn't",
    shouldnt: "shouldn't",
    wouldnt: "wouldn't",
    mustnt: "mustn't",
    neednt: "needn't",
    youre: "you're",
    youve: "you've",
    youll: "you'll",
    theyre: "they're",
    theyve: "they've",
    theyll: "they'll",
    weve: "we've",
    couldve: "could've",
    shouldve: "should've",
    wouldve: "would've",
    mightve: "might've",
    mustve: "must've"
  });
  const CONTEXTUAL_CORRECTIONS = Object.freeze({
    cant: "can't",
    wont: "won't",
    maen: "mean"
  });
  const COMMON_TYPO_CORRECTIONS = Object.freeze({
    adn: "and",
    recieve: "receive",
    definately: "definitely",
    taht: "that",
    seperate: "separate",
    wierd: "weird",
    thier: "their",
    thsi: "this",
    waht: "what",
    adress: "address",
    rechargable: "rechargeable",
    teh: "the"
  });
  function normalized(value) {
    return String(value || "").normalize("NFC").toLocaleLowerCase();
  }

  function knownContraction(word) {
    const key = normalized(word);
    return Object.hasOwn(CONTRACTIONS, key) ? CONTRACTIONS[key] : null;
  }

  function knownTypo(word) {
    const key = normalized(word);
    return Object.hasOwn(COMMON_TYPO_CORRECTIONS, key) ? COMMON_TYPO_CORRECTIONS[key] : null;
  }

  function isAcceptedSpelling(word) {
    return /^(?:programmes?|rechargeables)$/u.test(normalized(word));
  }

  function isAdjacentTransposition(leftValue, rightValue) {
    const left = Array.from(normalized(leftValue));
    const right = Array.from(normalized(rightValue));
    if (left.length !== right.length) return false;
    const changed = [];
    for (let index = 0; index < left.length; index += 1) {
      if (left[index] !== right[index]) changed.push(index);
    }
    return changed.length === 2 && changed[1] === changed[0] + 1 &&
      left[changed[0]] === right[changed[1]] && left[changed[1]] === right[changed[0]];
  }

  function distanceAtMostOne(leftValue, rightValue) {
    const left = Array.from(normalized(leftValue));
    const right = Array.from(normalized(rightValue));
    if (left.length === right.length) {
      const changed = [];
      for (let index = 0; index < left.length; index += 1) {
        if (left[index] !== right[index]) changed.push(index);
      }
      if (changed.length <= 1) return true;
      return changed.length === 2 && changed[1] === changed[0] + 1 &&
        left[changed[0]] === right[changed[1]] && left[changed[1]] === right[changed[0]];
    }
    if (Math.abs(left.length - right.length) !== 1) return false;
    const shorter = left.length < right.length ? left : right;
    const longer = left.length < right.length ? right : left;
    let shortIndex = 0;
    let longIndex = 0;
    let skipped = false;
    while (shortIndex < shorter.length && longIndex < longer.length) {
      if (shorter[shortIndex] === longer[longIndex]) {
        shortIndex += 1;
        longIndex += 1;
      } else if (skipped) return false;
      else {
        skipped = true;
        longIndex += 1;
      }
    }
    return true;
  }

  function isPersonalWord(word, personalWords) {
    const target = normalized(word);
    return Array.isArray(personalWords) && personalWords.some(function (entry) {
      return normalized(typeof entry === "string" ? entry : entry && (entry.term || entry.word)) === target;
    });
  }

  function startsSentence(contextBefore) {
    const prefix = contextBefore.replace(/[ \t\u00a0"'“‘([{]+$/u, "");
    if (!prefix || /[\r\n]$/u.test(prefix)) return true;
    if (prefix === contextBefore) return false;
    const sentence = prefix.replace(/["”')\]}’]+$/u, "").trimEnd();
    if (/[!?…]$/u.test(sentence)) return true;
    if (!sentence.endsWith(".")) return false;
    // Titles, initials, dotted abbreviations, and numeric labels are not
    // reliable sentence boundaries when only the preceding text is available.
    return !/(?:\b(?:mr|mrs|ms|mx|dr|prof|sr|jr|st|mt|vs|etc|approx|fig|no|[a-z])|\d)\.$/iu.test(sentence);
  }

  function knownTypingSpelling(word, before) {
    const contraction = knownContraction(word);
    if (contraction) return { replacement: contraction, rule: "common-contraction" };
    if (Object.hasOwn(CONTEXTUAL_CORRECTIONS, word) && SUBJECTS.test(before)) {
      return { replacement: CONTEXTUAL_CORRECTIONS[word], rule: word === "maen" ? "subject-context" : "contextual-contraction" };
    }
    const typo = knownTypo(word);
    return typo ? { replacement: typo, rule: "common-typo" } : null;
  }

  function safeTypingPrefix(before) {
    return !/[\p{L}\p{N}_@#./-]$/u.test(before) && !/(?:^|\s)(?:[a-z]+:\/\/|www\.)\S*$/iu.test(before);
  }

  function typingCorrection(word, before, options) {
    if (!/^[\p{L}]+(?:['’][\p{L}]+)*$/u.test(word) || /^(?:https?|www)$/iu.test(word) ||
        !safeTypingPrefix(before) || isPersonalWord(word, options.personalWords)) return null;
    const sentenceStart = startsSentence(before);
    const lower = normalized(word);
    const initiallyCapitalized = /^[A-Z]/u.test(word);
    const initialOnly = word.slice(1) === word.slice(1).toLowerCase();
    const spelling = options.spelling && initialOnly && (!initiallyCapitalized || sentenceStart)
      ? knownTypingSpelling(lower, before) : null;
    let replacement = spelling?.replacement || word;
    const pronoun = /^i(?:['’](?:m|d|ll|ve))?$/u.test(replacement);
    if ((options.capitalization && (pronoun || (sentenceStart && initialOnly))) || (spelling && initiallyCapitalized)) {
      replacement = replacement.replace(/^[a-z]/u, letter => letter.toUpperCase());
    }
    if (replacement === word) return null;
    return { original: word, replacement: replacement, rule: spelling?.rule || "typing-capitalization" };
  }

  function contextCandidateCorrection(wordValue, options, result, selectionStart, selectionEnd, personalWords) {
    const word = String(wordValue || "");
    const lower = normalized(word);
    if (!/^[\p{L}]+(?:['’][\p{L}]+)*$/u.test(word) || /\p{Lu}/u.test(word)
        || !Array.isArray(options) || isPersonalWord(word, personalWords)) return null;
    if (!result || result.status !== "suggestions" || !Array.isArray(result.suggestions)) return null;
    const suggestion = result.suggestions.find(function (item) {
      return item && item.status === "suggestion" && item.original === word
        && item.start === selectionStart && item.end === selectionEnd
        && typeof item.replacement === "string";
    });
    if (!suggestion || !/^[\p{L}]+(?:['’][\p{L}]+)*$/u.test(suggestion.replacement)
        || normalized(suggestion.replacement) === lower) return null;
    const candidate = options.find(function (item) {
      if (typeof item === "string") return normalized(item) === normalized(suggestion.replacement);
      if (!item || item.action) return false;
      return normalized(item.replacement || item.label) === normalized(suggestion.replacement);
    });
    if (!candidate) return null;
    const replacement = typeof candidate === "string" ? candidate : (candidate.replacement || candidate.label);
    return { original: word, replacement: replacement, rule: "local-context-candidate" };
  }

  function highConfidenceCorrection(wordValue, contextBefore, spell, personalWords) {
    const word = String(wordValue || "");
    const lower = normalized(word);
    const before = String(contextBefore || "");
    if (!spell || typeof spell.correct !== "function" || typeof spell.suggest !== "function") return null;
    if (!/^[\p{L}]+(?:['’][\p{L}]+)*$/u.test(word) || word.length < 2) return null;
    if (/\p{Lu}/u.test(word) || isPersonalWord(word, personalWords) || isAcceptedSpelling(word)) return null;

    let replacement = null;
    let rule = "";
    const known = knownTypingSpelling(lower, before);
    if (known) {
      replacement = known.replacement;
      rule = known.rule;
    } else if (Array.from(lower).length >= 5 && !spell.correct(word) && !spell.correct(lower)) {
      const closeCandidates = spell.suggest(word).filter(function (candidate) {
        return candidate === candidate.toLocaleLowerCase() && spell.correct(candidate) && distanceAtMostOne(word, candidate);
      });
      const uniqueCandidates = Array.from(new Set(closeCandidates.map(normalized)));
      const transpositionCandidates = uniqueCandidates.filter(function (candidate) {
        return isAdjacentTransposition(word, candidate);
      });
      if (transpositionCandidates.length === 1) {
        replacement = transpositionCandidates[0];
        rule = "unique-transposition";
      } else if (transpositionCandidates.length === 0 && uniqueCandidates.length === 1) {
        replacement = uniqueCandidates[0];
        rule = "unique-single-edit";
      }
    }

    if (!replacement || normalized(replacement) === lower || !spell.correct(replacement)) return null;
    return { original: word, replacement: replacement, rule: rule };
  }

  return Object.freeze({
    highConfidenceCorrection: highConfidenceCorrection,
    typingCorrection: typingCorrection,
    safeTypingPrefix: safeTypingPrefix,
    contextCandidateCorrection: contextCandidateCorrection,
    knownContraction: knownContraction,
    knownTypo: knownTypo,
    isAcceptedSpelling: isAcceptedSpelling
  });
});
