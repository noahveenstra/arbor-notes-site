(function attachArborContractions(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ArborContractions = api;
})(globalThis, function createArborContractions() {
  // Generate the missing-apostrophe spelling from the standard English form.
  const forms = new Map();
  function addForms(stems, endings) {
    for (const stem of stems.split(" ")) {
      for (const ending of endings.split(" ")) {
        const form = stem + ending;
        forms.set(form.replace("'", "").toLowerCase(), form);
      }
    }
  }
  addForms("do does did is are was were has have had could should would must need might dare", "n't");
  addForms("can won shan", "'t");
  addForms("I", "'m 'd 'll 've");
  addForms("you we they", "'re 've 'll 'd");
  addForms("he she it", "'s 'll 'd");
  addForms("that there here what where who how why when", "'s");
  addForms("could should would might must", "'ve");
  addForms("let", "'s");

  const activePronoun = /(?<![\p{L}\p{N}_'])(?:i|you|we|they|he|she|it)[ \t]+$/u;
  const clauseStart = /(?:^|[.!?…\r\n])\s*["'“‘(]*$/u;
  const subordinate = /\b(?:if|when|while|because|unless|although|though|since|once)\s+$/u;
  const complement = /\b(?:think|thinks|thought|believe|believes|believed|guess|guesses|guessed|know|knows|knew|realize|realizes|realized|suspect|suspects|suspected|hope|hopes|hoped|expect|expects|expected|find|finds|found|notice|notices|noticed|see|sees|saw|say|says|said|hear|hears|heard|feel|feels|felt|imagine|imagined|assume|assumed|learn|learns|learned|learnt|sure)\s+(?:that\s+)?$/u;
  const baseVerb = /^(?:(?:really|probably|just|still|also|rather|always|never|soon)\s+)*(?:add|answer|ask|be|bring|build|call|change|check|come|consider|continue|do|drink|eat|explain|feel|find|finish|follow|get|give|go|have|hear|help|hold|join|keep|know|leave|let|like|look|love|make|meet|miss|move|need|open|pick|play|prefer|put|read|reach|remember|reply|respond|return|review|run|say|see|send|share|show|sit|speak|start|stay|stop|study|take|talk|tell|test|think|try|use|visit|wait|walk|want|watch|win|work|write)\b/u;
  const continuousOrState = /^(?:(?:not|still|already|just|all|both|really)\s+)*(?:[a-z]{3,}ing|in|at|on|with|without|out|up|down|about|behind|ahead|under|over|here|there|ready|done|late|early|new|fine|okay|ok|right|wrong|sorry|sure|interested|able|available|supposed|going)\b/u;
  const completedPredicate = /^(?:already\s+|never\s+|just\s+|really\s+)*(?:been|gone|done|got|had|heard|known|seen|met|left|read|made|said|taken|thought|written|[a-z]{3,}ed)\b/u;
  const contractionLead = /^(?:the|a|an|any|no|one|some|my|your|our|their|its|his|her|this|that|not|so|just|how|why|what|where|when|someone|something|[a-z]{3,}ing|[0-9]+)\b/u;

  // These spellings can also be ordinary words, names, or identifiers. Only
  // recommend a replacement when the surrounding clause supports that reading.
  function negativeAuxiliary(left, right, subjectSlot, atStart) {
    if (activePronoun.test(left)) return true;
    if (!atStart) return false;
    if (baseVerb.test(right)) return true;
    const inverted = /^(?:i|you|we|they|he|she|it)\s+/u.exec(right);
    return Boolean(inverted && right.includes("?") && baseVerb.test(right.slice(inverted[0].length)));
  }

  const contextual = new Map([
    ["id", (left, right, subjectSlot) => subjectSlot && (baseVerb.test(right) || completedPredicate.test(right))],
    ["were", (left, right, subjectSlot) => subjectSlot && continuousOrState.test(right)],
    ["its", (left, right, subjectSlot) => subjectSlot && /^(?:already\s+|just\s+|never\s+|not\s+)*(?:been|going to|time to|the same as|too (?:late|early)|hard to|safe to)\b(?![-–—])/u.test(right)],
    ["lets", (left, right, subjectSlot, atStart) => (atStart || /\b(?:now|then)[, ]+$/u.test(left)) && baseVerb.test(right)],
    ["cant", negativeAuxiliary],
    ["wont", negativeAuxiliary]
  ]);
  for (const form of ["ill", "well", "hell", "shell", "itll"]) {
    contextual.set(form, (left, right, subjectSlot) => subjectSlot && baseVerb.test(right));
  }
  for (const form of ["wed", "hed", "shed", "itd"]) {
    contextual.set(form, (left, right, subjectSlot) => subjectSlot && (baseVerb.test(right) || completedPredicate.test(right)));
  }
  function followsContraction(right) {
    return contractionLead.test(right) || continuousOrState.test(right) || completedPredicate.test(right);
  }

  for (const form of ["hes", "shes", "theres", "heres"]) {
    contextual.set(form, (left, right, subjectSlot) => subjectSlot && followsContraction(right));
  }
  const questionSubject = /^(?:i|you|we|they|he|she|it)\b/u;
  for (const form of ["whats", "wheres", "whos", "hows", "whens", "whys"]) {
    contextual.set(form, (left, right) => questionSubject.test(right) || followsContraction(right));
  }

  const matchingToken = new RegExp(
    "(?<![\\p{L}\\p{M}\\p{N}_'’@#/-])(?:" + Array.from(forms.keys()).join("|") +
    ")(?![\\p{L}\\p{M}\\p{N}_'’@#/-])", "giu"
  );

  function safePrefix(before) {
    return !/[\p{L}\p{M}\p{N}_@#./-]$/u.test(before) &&
      !/(?:^|\s)(?:[\w.+-]+@|[a-z]+:\/\/|www\.)\S*$/iu.test(before);
  }

  function recognize(word, before, after, continuesSentence) {
    const key = word.toLowerCase();
    const value = forms.get(key);
    if (!value || /\p{Lu}/u.test(word.slice(1)) || !safePrefix(before) ||
        /^(?:[\p{L}\p{M}\p{N}_@#/\-]|\.[\p{L}\p{N}])/u.test(after)) return null;

    const left = before.slice(-160).toLowerCase();
    const right = after.slice(0, 96).trimStart().toLowerCase();
    const atStart = (!continuesSentence || /[.!?…\r\n]/u.test(left)) && clauseStart.test(left);
    if (word !== key && !atStart) return null;
    const rule = contextual.get(key);
    const subjectSlot = Boolean(atStart || subordinate.test(left) || complement.test(left));
    if (rule && !rule(left, right, subjectSlot, atStart)) return null;
    const automatic = !rule || ((key === "cant" || key === "wont") && activePronoun.test(left));
    const replacement = word === key ? value : value[0].toUpperCase() + value.slice(1);
    return { replacement, automatic };
  }

  function suggestions(text, continuesSentence) {
    const result = [];
    for (const match of text.matchAll(matchingToken)) {
      const start = match.index;
      const word = match[0];
      const end = start + word.length;
      const correction = recognize(word, text.slice(0, start), text.slice(end), continuesSentence);
      if (correction) result.push({ start, end, word, ...correction });
    }
    return result;
  }

  return Object.freeze({
    hasForm: word => forms.has(word.toLowerCase()),
    isUnambiguous: word => forms.has(word) && !contextual.has(word),
    recognize,
    safePrefix,
    suggestions
  });
});
