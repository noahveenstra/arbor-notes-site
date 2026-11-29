import { tagForGrammar, tokenizeForGrammar } from "./proofreading-tagger.mjs";
import { NO_PLURAL } from "./proofreading-lexicon.mjs";
import { pluralOf } from "./proofreading-agreement.mjs";
import { FORMS as MISSING_APOSTROPHES } from "./proofreading-contractions.mjs";
import { functionWordPrefix } from "./proofreading-spans.mjs";

const MODALS = new Set("can could may might must shall should will would ca wo sha".split(" "));
const DO = new Set(["do", "does", "did"]);
const HAVE = new Set(["have", "has", "had", "'ve"]);
const AUXILIARY_BASES = new Set(["be", "do", "have"]);
const PRONOUN_NUMBER = new Map([["i", "first"], ["you", "plural"], ["we", "plural"], ["they", "plural"], ["he", "singular"], ["she", "singular"], ["it", "singular"]]);
const AUXILIARY_FORMS = new Map([
  ["am", ["am", "is", "are"]], ["is", ["am", "is", "are"]], ["are", ["am", "is", "are"]],
  ["was", ["was", "was", "were"]], ["were", ["was", "was", "were"]],
  ["has", ["have", "has", "have"]], ["have", ["have", "has", "have"]],
  ["does", ["do", "does", "do"]], ["do", ["do", "does", "do"]]
]);
const COLLECTIVE = new Set("audience band board choir class club committee company family government group jury majority minority orchestra pair party personnel police public staff team youth".split(" "));
const QUANTITY_HEAD = new Set("all amount any both couple dozen half lot lots most none number part percent percentage plenty portion rest some third total variety".split(" "));
const PLURAL_MARKERS = new Set("both few many multiple several these those".split(" "));
const UNAMBIGUOUS_PLURALS = new Set("children feet geese men mice people teeth women".split(" "));
const ADVERB = /^RB(?:R|S)?$/u;
const ADVERBIAL_TIME = new Set("today yesterday tomorrow tonight nowadays".split(" "));
const NOUN = /^(?:NN|NNS|NNP|NNPS)$/u;
const MODIFIER = /^(?:DT|PDT|PRP\$|JJ[RS]?|RB[RS]?|CD|POS)$/u;
const PREPOSITIONS = new Set("of from with in on under between among inside outside near beside".split(" "));
const CLAUSE_OPENERS = new Set("although because if once unless until when whenever whereas while".split(" "));
const VERB = /^VB[DPZNG]?$/u;
const NOMINAL_PREFIX = new Set("the my your his her its our their thy these those a an this that each every both many few several some".split(" "));
const QUOTED = /"[^"\r\n]+"|“[^”\r\n]+”|‘[^’\r\n]+’|(?<!\p{L})'[^'\r\n]+'(?!\p{L})/gu;
const INFINITIVE_VERBS = new Set("agree aim arrange attempt choose decide deserve expect fail hesitate hope learn manage need plan prepare pretend promise refuse seek seem struggle tend threaten try volunteer wait want wish".split(" "));
const OBJECT_PRONOUNS = new Set("me you him her us them".split(" "));

function createGrammarContext(model) {
  const inflections = new Map();
  const participles = new Set();
  for (const [base, [past, gerund, participle, third]] of Object.entries(model.verbs)) {
    for (const form of [base, past, gerund, participle, third]) {
      if (!form) continue;
      if (!inflections.has(form)) inflections.set(form, new Set());
      inflections.get(form).add(base);
    }
    if (participle) participles.add(participle);
  }
  return { model, inflections, participles };
}

function matchInitialCase(word, replacement) {
  return /^\p{Lu}/u.test(word) ? replacement[0].toUpperCase() + replacement.slice(1) : replacement;
}

function suggestion(token, replacement, ruleId, message) {
  return {
    start: token.start, end: token.end, replacement: matchInitialCase(token.text, replacement),
    kind: "grammar", ruleId, transformClass: ruleId, patternText: ruleId, message, trusted: true, priority: 55
  };
}

function nominal(tokens, start, modifierObject = false) {
  const first = tokens[start];
  if (!first || MISSING_APOSTROPHES.has(first.lower)) return null;
  if (PRONOUN_NUMBER.has(first.lower)) return { next: start + 1, head: first, number: PRONOUN_NUMBER.get(first.lower) };
  if (first.lower === "one" && tokens[start + 1]?.lower === "of") return { next: start + 1, head: first, number: "singular" };
  if (!modifierObject && !NOMINAL_PREFIX.has(first.lower) && !/^NNP/u.test(first.tag) && first.tag !== "NNS") return null;
  let head;
  let index = start;
  for (; index < tokens.length && index < start + 7; index++) {
    const token = tokens[index];
    if (MISSING_APOSTROPHES.has(token.lower) || (head && ADVERBIAL_TIME.has(token.lower))) break;
    if (NOMINAL_PREFIX.has(token.lower) && index === start) continue;
    if (!head && /^(?:DT|PRP\$)$/u.test(token.tag) && index > start) return null;
    if (NOUN.test(token.tag) && token.margin >= 5) head = token;
    else if (head || (!MODIFIER.test(token.tag) && !/^(?:VBN|VBG)$/u.test(token.tag))) break;
  }
  if (!head) return null;
  const prefix = tokens.slice(start, index);
  const singularMany = first.lower === "many" && /^(?:a|an)$/u.test(tokens[start + 1]?.lower ?? "");
  const explicitlyPlural = !singularMany && prefix.some(token => PLURAL_MARKERS.has(token.lower));
  const ambiguous = COLLECTIVE.has(head.lower) || QUANTITY_HEAD.has(head.lower) || NO_PLURAL.has(head.lower);
  const number = explicitlyPlural || UNAMBIGUOUS_PLURALS.has(head.lower) ? "plural" : ambiguous ? null :
    head.tag === "NNS" || head.tag === "NNPS" ? "plural" : "singular";
  return { next: index, head, number };
}

function afterAdverbs(tokens, index, lexicon) {
  while (tokens[index] && !MISSING_APOSTROPHES.has(tokens[index].lower) &&
    (tokens[index].lower === "n't" || ADVERBIAL_TIME.has(tokens[index].lower) ||
      (ADVERB.test(tokens[index].tag) && lexicon?.has(tokens[index].lower)))) index++;
  return index;
}

function subjectPhrase(tokens, start, lexicon) {
  const main = nominal(tokens, start);
  if (!main || !main.number) return null;
  let next = main.next;
  let number = main.number;
  while (PREPOSITIONS.has(tokens[next]?.lower)) {
    const modifier = nominal(tokens, next + 1, true);
    if (!modifier) return null;
    next = modifier.next;
    // The coordination may belong to the modifier instead of the subject.
    if (tokens[next]?.lower === "and") return null;
  }
  if (tokens[next]?.lower === "and") {
    const other = nominal(tokens, next + 1);
    if (!other || !other.number || main.head === other.head) return null;
    // Repeated determiners or separate pronouns/names distinguish entities
    // from single roles or things described with a compound name.
    const distinct = tokens[next + 1]?.tag === "DT" || tokens[next + 1]?.tag === "PRP$" ||
      PRONOUN_NUMBER.has(tokens[next + 1]?.lower) || /^NNP/u.test(tokens[next + 1]?.tag ?? "");
    if (!distinct || main.head.lower === other.head.lower) return null;
    next = other.next;
    number = "plural";
  }
  return { next: afterAdverbs(tokens, next, lexicon), number };
}

function agreementEdit(tokens, start, context, lexicon) {
  const subject = subjectPhrase(tokens, start, lexicon);
  const verb = subject && tokens[subject.next];
  if (!verb || !VERB.test(verb.tag)) return null;
  if (verb.lower === "were" && subject.number !== "plural" && (start !== 0 || tokens[subject.next + 1]?.lower === "to")) return null;
  if (tokens[subject.next + 1]?.lower === "n't") return null;
  const auxiliary = AUXILIARY_FORMS.get(verb.lower);
  let form;
  if (auxiliary) {
    form = auxiliary[subject.number === "first" ? 0 : subject.number === "singular" ? 1 : 2];
  } else if (/^(?:VB|VBP|VBZ)$/u.test(verb.tag) && verb.margin >= 16) {
    const base = uniqueBase(verb, context);
    if (base && !AUXILIARY_BASES.has(base)) {
      const [past, , , third] = context.model.verbs[base];
      if (past && past !== base && third && (verb.lower === base || verb.lower === third)) {
        form = subject.number === "singular" ? third : base;
      }
    }
  }
  return !form || form === verb.lower ? null : suggestion(verb, form, "context-subject-verb", "Match the verb to its subject");
}

function uniqueBase(token, context) {
  const bases = context.inflections.get(token.lower);
  return bases?.size === 1 ? bases.values().next().value : null;
}

function auxiliaryEdit(tokens, index, context, lexicon) {
  const auxiliary = tokens[index];
  const modal = MODALS.has(auxiliary.lower);
  const doSupport = DO.has(auxiliary.lower);
  const perfect = HAVE.has(auxiliary.lower);
  if (!modal && !doSupport && !perfect) return null;
  if (modal ? auxiliary.tag !== "MD" : !VERB.test(auxiliary.tag)) return null;

  let next = afterAdverbs(tokens, index + 1, lexicon);
  if (index === 0 && PRONOUN_NUMBER.has(tokens[next]?.lower)) next = afterAdverbs(tokens, next + 1, lexicon);
  const verb = tokens[next];
  if (!verb || !VERB.test(verb.tag) || verb.margin < 5) return null;
  if (doSupport && AUXILIARY_FORMS.has(verb.lower)) return null;
  const base = uniqueBase(verb, context);
  if (!base || base === verb.lower && !perfect) return null;
  if (perfect) {
    if (context.participles.has(verb.lower)) return null;
    const [past, , participle] = context.model.verbs[base];
    // Only replace a known past form where English uses a different past
    // participle. In particular, leave 'had to', causative 'had cut' and
    // lexical uses such as 'have breakfast' to the other engines.
    if (!participle || past !== verb.lower || participle === verb.lower) return null;
    return suggestion(verb, participle, "context-perfect-verb", "Use the past participle after have");
  }
  const [past, , , third] = context.model.verbs[base];
  if (verb.lower !== past && verb.lower !== third) return null;
  return suggestion(verb, base, "context-base-verb", "Use the base form after the helping verb");
}

function addressEdit(text, tokens, protectedText, lexicon) {
  if (!text.trimEnd().endsWith("?")) return null;
  let end = 0;
  while (end < 3 && tokens[end] && /^\p{Lu}[\p{L}\p{M}]+/u.test(tokens[end].text) &&
    (/^NNP/u.test(tokens[end].tag) || lexicon?.isProper?.(tokens[end].text) ||
      protectedText.some(range => range.kind === "name" && range.start === tokens[end].start))) end++;
  if (!end || !PRONOUN_NUMBER.has(tokens[end + 1]?.lower) || !VERB.test(tokens[end + 2]?.tag ?? "")) return null;
  const question = tokens[end];
  if (!question || (!MODALS.has(question.lower) && !DO.has(question.lower))) return null;
  const start = tokens[0].start;
  const nameEnd = tokens[end - 1].end;
  const name = text.slice(start, nameEnd);
  return {
    ...suggestion({ start, end: nameEnd, text: name }, name + ",", "context-direct-address", "Add a comma after the name"),
    preservesPunctuationLiterals: true
  };
}

function questionContraction(text, tokens, lexicon) {
  const first = tokens[0];
  if (!first || (first.lower !== "cant" && first.lower !== "wont") || !text.trimEnd().endsWith("?")) return null;
  if (!PRONOUN_NUMBER.has(tokens[1]?.lower) || !VERB.test(tokens[afterAdverbs(tokens, 2, lexicon)]?.tag ?? "")) return null;
  return suggestion(first, MISSING_APOSTROPHES.get(first.lower), "contraction", "Missing apostrophe");
}

function quantityEdit(text, tokens, index, lexicon) {
  const cue = tokens[index];
  const numeric = cue.tag === "CD" && /^\d{1,3}$/u.test(cue.lower) && Number(cue.lower) > 1;
  if (!numeric && !PLURAL_MARKERS.has(cue.lower)) return null;
  if (numeric && /[:./–—-]/u.test((text[cue.start - 1] || "") + (text[cue.end] || ""))) return null;
  let cursor = index + 1;
  while (cursor < index + 5 && /^(?:JJ[RS]?|RB[RS]?)$/u.test(tokens[cursor]?.tag ?? "")) cursor++;
  const head = tokens[cursor];
  const next = tokens[cursor + 1];
  if (!head || cursor === index + 1 || head.tag !== "NN" || head.margin < 12) return null;
  if (next && (NOUN.test(next.tag) || next.tag === "CD" || next.text === "-")) return null;
  if (!lexicon?.allowsPlural?.(head.lower) || COLLECTIVE.has(head.lower) || QUANTITY_HEAD.has(head.lower)) return null;
  const plural = pluralOf(head.lower, lexicon);
  return plural ? suggestion(head, plural, "context-quantity", "Use a plural noun for this quantity") : null;
}

function corroborateFunctionWord(text, edit, context, lexicon) {
  const insertion = functionWordPrefix(text.slice(edit.start, edit.end), edit.replacement);
  if (!insertion || !context || text.length > 700 || !/[.!?]\s*$/u.test(text) || text.match(QUOTED)) return false;
  const tokens = tagForGrammar(tokenizeForGrammar(text), context.model);
  const index = tokens.findIndex(token => token.start === edit.start && token.end === edit.end);
  if (index < 1 || !/^[ \t]+$/u.test(text.slice(tokens[index - 1].end, edit.start))) return false;
  const before = tokens[index - 1];
  if (insertion === "to") {
    const base = context.inflections.get(before.lower);
    if (!base || ![...base].some(word => INFINITIVE_VERBS.has(word))) return false;
    const target = tokens[index];
    const object = tokens[index + 1];
    const hasObject = /^(?:CD|DT|PRP\$?|WDT|WP|WRB)$/u.test(object?.tag ?? "");
    const ambiguous = NO_PLURAL.has(target.lower) || (lexicon?.allowsPlural(target.lower) && target.margin < 36);
    if (ambiguous && !hasObject) return false;
    return VERB.test(before.tag) && VERB.test(target.tag) && target.margin >= 5 &&
      Object.hasOwn(context.model.verbs, target.lower);
  }

  if (!lexicon) return false;
  const verbIndex = OBJECT_PRONOUNS.has(before.lower) && before.tag === "PRP" ? index - 2 : index - 1;
  const verb = tokens[verbIndex];
  // Require a subject before the verb, so an imperative or note fragment
  // can keep its shorthand. Then find the singular head of the noun phrase.
  if (!verb || !VERB.test(verb.tag) || !tokens.slice(0, verbIndex).some(token => token.tag === "PRP" || NOUN.test(token.tag))) return false;
  let headIndex = index;
  while (headIndex < index + 3 && /^JJ[RS]?$/u.test(tokens[headIndex]?.tag ?? "")) headIndex++;
  const head = tokens[headIndex];
  return head?.tag === "NN" && head.margin >= 8 && !NOUN.test(tokens[headIndex + 1]?.tag ?? "") &&
    !NO_PLURAL.has(head.lower) && !COLLECTIVE.has(head.lower) && lexicon.allowsPlural(head.lower);
}

function contextualSpans(text, context, protectedText, lexicon) {
  if (!context || !text || text.length > 700 || /[\r\n]/u.test(text)) return [];
  const tokens = tagForGrammar(tokenizeForGrammar(text), context.model);
  // Avoid applying sentence-level inferences inside a quotation or across
  // structured text. The regular span guard still checks each candidate.
  if (text.match(QUOTED) || protectedText.some(range => range.kind !== "name" && range.kind !== "digit")) return [];
  const spans = [addressEdit(text, tokens, protectedText, lexicon), agreementEdit(tokens, 0, context, lexicon),
    questionContraction(text, tokens, lexicon)];
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (CLAUSE_OPENERS.has(token.lower) && /^(?:IN|WRB)$/u.test(token.tag)) {
      spans.push(agreementEdit(tokens, index + 1, context, lexicon));
    }
    spans.push(auxiliaryEdit(tokens, index, context, lexicon), quantityEdit(text, tokens, index, lexicon));
  }
  return spans.filter(Boolean);
}

export { contextualSpans, corroborateFunctionWord, createGrammarContext };
