import {
  isCalendarWord,
  parseRecallCalendar,
  scoreSourceCalendar,
  sourceCalendar,
} from "./check-2a7ad1fc22356daf-recall-calendar.mjs";

// Compute query-specific token alignment against the account's authored texts.
// Vectors and document frequencies are disposable and never leave the worker.
const explanations =
  /\b(?:why|what (?:made|caused|led)|caus(?:e|ed)|reason|because|due to|led to|resulted from|meant that|after (?:it|the))\b/iu;
const verification =
  /\b(?:verif(?:y|ied)|confirm(?:ed)?|check(?:ed)?|test(?:ed)?|prov(?:e|ed)|result|outcome|worked|helped|fixed|resolved|succeeded|stopped|no longer|how I|what finally|how everyone)\b/iu;
const lexical = (text) =>
  String(text)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .match(/[\p{L}\p{N}]+/gu) || [];
const root = (word) => word.replace(/ies$/u, "y").replace(/([^s])s$/u, "$1");
const generic = new Set(
  "entry entries note notes wrote write remember describe describes mentioned mention find tell told say said notice noticed something happening thought think after before result outcome verified identify happened check checked afterwards".split(
    " ",
  ),
);
const attributedSpeech = /(?:^|[^\p{L}\p{M}])([\p{L}][\p{L}\p{M}'’-]*)(?:[ \t]+(?:had|has|have|then|also|first|later|quietly|finally|explicitly)){0,3}[ \t]+(?:said|says|told|asked|asks|requested|suggested|recommended|proposed|answered|replied|explained|mentioned|reported|noticed|observed|wrote|warned|agreed|insisted|reminded|confirmed)\b/giu;
const speakerLabel = /^[ \t]*(\p{Lu}\p{Ll}{2,}(?:[ \t]+\p{Lu}\p{Ll}{2,})?)[ \t]*:[ \t]*\S/gmu;
const capitalizedWord = /(?<![\p{L}\p{M}])\p{Lu}\p{Ll}{2,}(?![\p{L}\p{M}])/gu;

function sourceSpeakers(text) {
  const source = text.normalize("NFC");
  const attributions = [...source.matchAll(attributedSpeech), ...source.matchAll(speakerLabel)];
  return new Set(attributions.flatMap((match) => lexical(match[1]).map(root)));
}

const identifierLabels = "case|claim|confirmation|invoice|order|receipt|reference|serial|tracking";
const identifierRequest = new RegExp(`^(?:what|which)\\s+(?:(?:is|was)\\s+(?:the|my|our)\\s+)?(${identifierLabels})\\s+(?:number|code|id|identifier)\\b`, "iu");
const identifierValue = "(?:(?:number|code|id|identifier|no\\.?)\\s*)?(?:(?:is|was)\\s+)?\\s*[:=#]?\\s*(?:[a-z]{1,10}[-_]?)?\\d[\\da-z]*(?:[-_.][\\da-z]+)*\\b";
const moneyRequest = /^(?:what|which)\s+(?:(?:is|was)\s+(?:the|my|our)\s+)?(?:price|cost|fee|fare|stipend|deposit|reimbursement|payout)\b|^how much\s+(?:(?:did|do)\s+.{1,45}\s+)?(?:charge|cost|earn|pay|reimburse|spend)\b/iu;
const moneyValue = /(?:[$€£¥]|\b(?:USD|CAD|AUD|GBP|EUR|JPY)\s*)\s*\d|\b\d[\d,.]*\s*(?:dollars?|euros?|pounds?|yen|USD|CAD|AUD|GBP|EUR|JPY)\b/iu;
const sentences = typeof Intl.Segmenter === "function" && new Intl.Segmenter("en", {granularity: "sentence"});
const sourceStatements = source => sentences ? Array.from(sentences.segment(source), ({ segment }) => segment) :
  source.split(/(?<=[.!?])\s+/u);
const possessiveContinuation = /^\s*(?:its|their)\s+(?:(?:purchase|total|final|quoted)\s+)?(?:invoice|serial|order|reference|tracking|case|claim|receipt|confirmation|price|cost|fee|fare|stipend|deposit|reimbursement|payout)\b/iu;
const spokenContinuation = /^\s*(?:he|she|they)\s+(?:(?:had|also|then|later)\s+)?(?:suggested|recommended|said|told|asked|explained)\b/iu;
const namedParties = (statement) => [...statement.matchAll(capitalizedWord)].map(([name]) => name)
  .filter(name => !isCalendarWord(name) && !/^(?:The|This|These|Those|Our|When|After|Before)$/u.test(name));

// A concrete value needs direct evidence. With no such request, ordinary
// paraphrase and context can still supply relevant passages.
export function requestedValueEvidence(query) {
  const subject = parseRecallCalendar(query).subject;
  const identifier = identifierRequest.exec(subject)?.[1]?.toLowerCase();
  let value;
  if (identifier) {
    const label = identifier === "serial" ? "(?:serial|s/n)" : identifier;
    value = new RegExp(`\\b${label}(?=[\\s:=#])\\s*${identifierValue}`, "iu");
  } else if (moneyRequest.test(subject)) {
    value = moneyValue;
  }
  if (!value) return null;

  // Keep the value attached to the requested subject. A price for one task
  // and a separate mention of a second task do not establish its price.
  const target = /\b(?:for|of|on|about|to)\s+([^.!?]+)[.!?]*$/iu.exec(subject)?.[1];
  const anchors = lexical(target || "").filter((word) => word.length >= 3 && !generic.has(word) && word !== "the")
    .slice(-2).map(root);
  return (passage) => {
    if (!value.test(passage)) return false;
    if (!anchors.length) return true;
    const statements = sourceStatements(passage);
    const namesTarget = (statement) => {
      const terms = new Set(lexical(statement).map(root));
      return anchors.every((word) => terms.has(word));
    };
    return statements.some((statement, index) => {
      if (!value.test(statement)) return false;
      if (namesTarget(statement)) return true;
      if (!index || !possessiveContinuation.test(statement)) return false;
      const antecedent = lexical(statements[index - 1]).map(root);
      return anchors.every((word, offset) => word === antecedent.at(offset - anchors.length)) &&
        !antecedent.some((word) => word === "and" || word === "or");
    });
  };
}

// A date narrows the set of sources. The original words still need to
// establish the person, item, or outcome the question asks about.
export function preliminarySourceRequirements(query) {
  const subject = parseRecallCalendar(query).subject;
  const actor = /^who\s+(?!did\b|was\b|is\b|could\b|would\b|were\b)([\p{L}]+)/iu.exec(subject)?.[1];
  const object = /^which\s+(?!(?:notes?|entr(?:y|ies)|records?|passages?|documents?)\b)((?:[\p{L}-]+\s+){0,5}[\p{L}-]+)\s+(?:did|was|is|were)\b/iu.exec(subject)?.[1];
  const speaker = /^[Ww]hat (?:did|has) (\p{Lu}[\p{Ll}'’-]+) (?:suggest|say|tell|recommend|ask)\b/u.exec(subject)?.[1];
  const asksOutcome = /^what did .{1,20}? learn\b/iu.test(subject);
  const allowParaphrase = /^(?:how did|how could|why did|what did .*?(?:change|suggest|learn))\b/iu.test(subject);
  const stem = (word) => word.length > 4 ? word.replace(/(?:ed|es|s)$/u, "") : word;
  const actorVerb = actor && stem(actor.toLowerCase());
  const requiredTerms = lexical(object || "").map(stem).filter(word =>
    word.length >= 3 && !generic.has(word) && !["type", "kind", "sort", "the"].includes(word));
  const speakerName = speaker && root(speaker.toLowerCase());

  return {
    allowParaphrase,
    matches(passage) {
      if (requiredTerms.length) {
        const terms = new Set(lexical(passage).map(stem));
        if (!requiredTerms.every(term => terms.has(term))) return false;
      }
      if (actorVerb) {
        if (!lexical(passage).map(stem).includes(actorVerb)) return false;
        const providesActor = sourceStatements(passage).some(statement =>
          lexical(statement).map(stem).includes(actorVerb) &&
          !/\b(?:no one|nobody|not|never|refused|declined|wondered who|asked who)\b/iu.test(statement) &&
          namedParties(statement).length);
        if (!providesActor) return false;
      }
      if (speakerName && !sourceSpeakers(passage).has(speakerName)) {
        const continuesSpeaker = sourceStatements(passage).some((statement, index, statements) => {
          if (!index || !spokenContinuation.test(statement)) return false;
          const people = namedParties(statements[index - 1]);
          return people.length === 1 && root(lexical(people[0])[0]) === speakerName;
        });
        if (!continuesSpeaker) return false;
      }
      return !asksOutcome || /\b(?:learn(?:ed|t)|found|realized|concluded|reported|observed|revealed|showed)\b/iu.test(passage);
    },
  };
}

function cosine(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}
function unit(v) {
  const n = Math.sqrt(cosine(v, v)) || 1;
  return v.map((x) => x / n);
}

export function localSourceSupport(docs, stop, encode) {
  const vocab = new Map(),
    counts = new Map();
  const words = (text) => [
    ...new Set(
      lexical(text)
        .filter((w) => w.length > 1 && !stop.has(w) && !generic.has(w))
        .map(root),
    ),
  ];
  const rows = docs.map((d) => {
    const title = words(d.title),
      sections = d.passages.map((p) => words(p.text));
    const headingTerms = d.passages.map((p) =>
      words(Array.isArray(p.heading) ? p.heading.join(" ") : p.heading || ""),
    );
    const terms = new Set([...title, ...sections.flat(), ...headingTerms.flat()]);
    for (const t of terms) counts.set(t, (counts.get(t) || 0) + 1);
    return {
      title,
      sections,
      headingTerms,
      speakers: d.passages.map((p) => sourceSpeakers(p.text)),
      calendar: sourceCalendar(d),
      terms,
    };
  });
  const vector = (t) => {
    let v = vocab.get(t);
    if (!v) {
      v = unit(encode(t));
      if (vocab.size < 16000) vocab.set(t, v);
    }
    return v;
  };
  const idf = (t) => Math.max(1, Math.log1p(docs.length / (counts.get(t) || 1)));
  return (cue, query, independentCues = false) => {
    const ownCalendar = independentCues ? parseRecallCalendar(cue).clues : [];
    const calendarQuery = parseRecallCalendar(query);
    const clues = ownCalendar.length ? ownCalendar : calendarQuery.clues;
    const subject = calendarQuery.subject.normalize("NFC");
    let names = [...subject.matchAll(capitalizedWord)]
      .filter((m) => m.index > 0 || /^[’']s\b/u.test(subject.slice(m[0].length)))
      .flatMap((m) => lexical(m[0]).map(root))
      .filter(
        (t) =>
          !stop.has(t) && !isCalendarWord(t) && counts.has(t) && counts.get(t) <= Math.max(8, docs.length / 5),
      );
    const explicitNames = names.filter((n) => lexical(cue).map(root).includes(n));
    if (explicitNames.length) names = explicitNames;
    const focus = words(cue).filter(
      (w) => !isCalendarWord(w) && !/^(?:19|20)\d{2}$/u.test(w) && !names.includes(w),
    );
    const total = focus.reduce((s, w) => s + idf(w), 0) || 1;
    const cache = new Map();
    function strength(a, b) {
      if (a === b) return 1;
      if ((a.length > 4 && b.startsWith(a)) || (b.length > 4 && a.startsWith(b))) return 0.88;
      let m = cache.get(a);
      if (!m) cache.set(a, (m = new Map()));
      if (!m.has(b)) m.set(b, Math.max(0, cosine(vector(a), vector(b))));
      return m.get(b);
    }
    const temporal = clues.length;
    const asksCause = explanations.test(query),
      asksResult = verification.test(query);
    const conjunctive = asksCause && asksResult;
    const asksSpeaker =
      names.length > 0 &&
      /\b(?:said|say|says|told|tell|ask(?:ed|s)?|request(?:ed|s)?|noticed?|observe|suggest(?:ed|s|ion)?|recommend(?:ed|s|ation)?|propos(?:e[sd]?|al)|want(?:s|ed)?|remember|show|wrote|write|warn(?:ed|s|ing)?|explain(?:ed|s)?|confirm(?:ed|s)?)\b/iu.test(
        query,
      );
    // Direct questions ask for a property of a particular subject. Ground both ends
    // in one source so a relevant subject and an unrelated answer cannot combine.
    // Separate recollections can point to different notes. A qualifier of one
    // recollection cannot impose its object or property on the other one.
    const relationText = independentCues ? parseRecallCalendar(cue).subject : calendarQuery.subject;
    const attributeFirst =
      /^\s*(?:which|what)\s+((?:[\p{L}'-]+\s+){0,2}[\p{L}'-]+)\s+(?:did|does|was|were|is|are|had|has|do)\b/iu.exec(
        relationText,
      );
    const predicateFirst =
      /^\s*(?:what|when|where|which)\s+(?:was|were|is|are)\s+(?:the\s+|my\s+|our\s+)?(.+?)\s+(?=of\b|for\b|on\b|about\b|in\b)/iu.exec(
        relationText,
      );
    const rememberedAttribute =
      /\b(?:about|down|find|remember)\s+(?:the|my|our)\s+((?:[\p{L}-]+\s+){0,3}[\p{L}-]+)\s+(?=for\s+(?:the|my|our|a)\b|on\s+the\b|of\s+the\b)/iu.exec(
        relationText,
      );
    const possessive =
      /\bthe\s+((?:[\p{L}-]+\s+){0,2}[\p{L}-]+)['’]s\s+([\p{L}-]+(?:\s+[\p{L}-]+){0,2})(?=[?!.]|$)/iu.exec(
        relationText,
      );
    const request = predicateFirst || attributeFirst || rememberedAttribute;
    const requestedTerms = request ? words(request[1]) : possessive ? words(possessive[2]) : [];
    // Wording for the type of statement is separate from a concrete property
    // the source must contain. An attributed warning may appear as "warned."
    const requestedType = request?.[1] || possessive?.[2] || "";
    const asksForExplanation =
      /\b(?:cause|reason|explanation|feeling|fear|concern|view|belief|attitude|experience|understanding|effect|impact|result|fix|solution|outcome|difference|idea|meaning|lesson|connection|way)\b/iu.test(
        requestedType,
      ) || (asksSpeaker && /^(?:advice|change|adjustment|warning|recommendation|request|suggestion|proposal)\b/iu.test(requestedType));
    const objects =
      possessive && !request
        ? [words(possessive[1])]
        : requestedTerms.length && request
          ? [
              ...relationText
                .slice(request.index + request[0].length)
                .matchAll(/\b(?:on|in|of|about|for)\s+(.+?)(?=\s+(?:on|in|of|about|for)\b|[?!.]|$)/giu),
            ]
              .map((m) => words(m[1]).filter((w) => !names.includes(w)))
              .filter((terms) => terms.length)
          : [];
    const independent = /\b(?:or|either)\b/iu.test(query);
    return rows.map((doc, i) => {
      const calendar = scoreSourceCalendar(clues, doc.calendar);
      const when = !calendar || calendar.strength > 0;
      const who =
        !names.length ||
        (independent ? names.some((n) => doc.terms.has(n)) : names.every((n) => doc.terms.has(n)));
      const explicit = Boolean(names.length || temporal);
      const requiresValue = requestedTerms.length > 0 && !asksForExplanation;
      const refersTo = (terms) =>
        terms.every(
          (t) =>
            doc.terms.has(t) || [...doc.terms].some((w) => strength(t, w) >= (counts.has(t) ? 0.83 : 0.68)),
        );
      const valueSupported = !requiresValue || (who && refersTo(requestedTerms) && objects.every(refersTo));
      const scores = doc.sections.map((section, index) => {
        const supported = focus.map((term) => {
          const body = Math.max(0, ...section.map((w) => strength(term, w)));
          const title = Math.max(0, ...doc.title.map((w) => strength(term, w)));
          return Math.max(body, title * 0.78);
        });
        const alignment = supported.reduce((s, v, j) => s + idf(focus[j]) * v, 0) / total;
        const weakest = supported.length ? Math.min(...supported) : 0;
        const namedPassage = names.some((n) => section.includes(n) || doc.headingTerms[index].includes(n));
        const attributedPassage = asksSpeaker && names.some((n) => doc.speakers[index].has(n));
        const text = docs[i].passages[index].text;
        const cause = asksCause && explanations.test(text),
          result = asksResult && verification.test(text);
        return {
          alignment,
          datedPassage: calendar?.byPassage[index] || 0,
          weakest,
          namedPassage,
          attributedPassage,
          cause,
          result,
          score: alignment + 0.2 * weakest + 0.22 * Number(namedPassage),
        };
      });
      return {
        scores,
        when,
        who,
        calendar,
        valueSupported,
        requiresValue,
        explicit,
        asksSpeaker,
        namedParticipant:
          names.length > 0 && /\b(?:with|alongside|together with)\s+\p{Lu}\p{Ll}+\b/u.test(query),
        conjunctive,
        hasTime: Boolean(temporal),
        hasNames: names.length > 0,
        focus: focus.length,
      };
    });
  };
}
