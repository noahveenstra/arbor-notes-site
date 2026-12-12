import { cleanDictation } from "./dictation-cleanup.mjs";
import { backtrack } from "./dictation-backtrack.mjs";
import { assembleCascade } from "./proofreading-cascade.mjs";

const capitalize = text => text.replace(/^\p{Ll}(?!\p{Lu})/u, ch => ch.toUpperCase());
const trimMark = text => text.trim().replace(/[,;:.]+$/, "").trim();
const ordinal = "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth".split(" ");
const cardinal = "one two three four five six seven eight nine ten eleven twelve".split(" ");
const introductions = /\b(?:list|things|items|priorities|steps|reasons|tasks|points|supplies|options|groceries|agenda|ingredients|checklist|action items|to-dos?)(?: (?:today|tomorrow|for (?:today|tomorrow|this week)))?\s*[:.,-]?$/i;
const explicit = /^(?:(?:please |i want to |let[’\x27]s )?(?:start|make|create|write|add|turn this into|i need)(?: a| an)? )?(?:(numbered|ordered|bullet(?:ed)?|check|task|to-do) list|checklist|bullet points?)\b(?: of\b)?[.,:; -]*/i;
const inventory = /\b(?:groceries|(?:shopping|packing|reading|grocery|supply|to-do|guest) list|ingredients|action items|agenda)(?: (?:is|are|includes?))?[.:, ]+\s*(?=[\p{L}\d])/iu;
const transition = /^(?:moving on to|switching (?:gears|topics)|on (?:another|a separate|a different) note|as for|in other news|next topic|separately|meanwhile|in conclusion|in summary|on the other hand|by the way)\b/i;
const literal = /"[^"]*"|“[^”]*”|‘[^’]*’|\x60[^\x60]*\x60|(?:https?:\/\/|www\.)\S+|[\w.+-]+@[\w.-]+\.\w+/gu;
const cues = {
  comma: ",", period: ".", "full stop": ".", "question mark": "?", "exclamation mark": "!",
  "exclamation point": "!", colon: ":", semicolon: ";", "semi colon": ";",
  "em dash": " —", "em-dash": " —", emdash: " —", "new line": "\n", "next line": "\n",
  "line break": "\n", "skip a line": "\n\n", "new paragraph": "\n\n", "start a new paragraph": "\n\n"
};
const cuePattern = new RegExp("\\b(" + Object.keys(cues).join("|") + ")\\b", "gi");

function commands(source) {
  return source.replace(cuePattern, (word, key, index) => {
    const before = source.slice(Math.max(0, index - 55), index);
    const after = source.slice(index + word.length, index + word.length + 40);
    if (/\b(?:a|an|the|this|that|each|every|your|my|our|last|first|second|grace|time|trial|pay|billing|during|remove|delete|words?|say|said|saying|type|called|literal|after|before|another|serial|oxford)\s+$/i.test(before) ||
        /^\s+(?:of|in|between|is|means|was|are|should|ends|starts|lasts|here|there|tracking|cancer|character|symbol|button|key|operator)\b/i.test(after)) return word;
    if (!before.trim() && !/line|paragraph/i.test(key)) return word;
    return cues[key.toLowerCase()];
  }).replace(/[,.;:!?]?[ \t]*\n(\n?)[ ,.;:]*/g, (_, extra, index, text) => {
    const previous = text[index];
    return (/[.?!:]/.test(previous) ? previous : "") + "\n" + extra;
  }).replace(/[ \t]+([,:;.?!])/g, "$1").replace(/([,;:?!])\.(?=\s|$)/g, "$1")
    .replace(/\.([?!])/g, "$1").replace(/([.!?])(?:[,.])(?=\s|$)/g,"$1").replace(/,\s*,/g, ",")
    .replace(/[,;]([?!:])/g, "$1").replace(/([?!])\1+/g, "$1");
}

// Respect exact spellings from the personal dictionary, including compound
// names heard as separate words. Do not fuzzy-match people or ordinary nouns.
function vocabulary(text, words) {
  const names = new Map();
  for (const word of words || []) {
    if (!/^[\p{L}\p{N}.'’ -]{2,64}$/u.test(word) || !/\p{Lu}/u.test(word)) continue;
    const key = word.toLowerCase().replace(/[ -]/g, "");
    if (key.length < 3 || /^(?:may|will|rose|bill|mark|grace|apple|march|us|you|her|she|him|mom|dad|the|and|your)$/.test(key)) continue;
    names.set(key, names.has(key) && names.get(key) !== word ? null : word);
  }
  if (!names.size) return text;
  const tokens = [...text.matchAll(/[\p{L}\p{N}]+(?:[’'][\p{L}\p{N}]+)*/gu)];
  let out = "", start = 0;
  for (let i = 0; i < tokens.length; i++) {
    const a = tokens[i].index;
    for (let j = Math.min(i + 2, tokens.length - 1); j >= i; j--) {
      const b = tokens[j].index + tokens[j][0].length;
      const original = text.slice(a, b);
      const name = names.get(original.toLowerCase().replace(/[ -]/g, ""));
      if (!name || original === name || (j > i && !/[a-z][A-Z]|[ -]|[A-Z]{2}/.test(name))) continue;
      out += text.slice(start, a) + name;
      start = b;
      i = j;
      break;
    }
  }
  return out + text.slice(start);
}

// “Then” alone often joins two clauses. Require a complete sequence with
// a final marker, and preserve the prose if its announced count disagrees.
function spokenSteps(text, kind) {
  const marks = [...text.matchAll(/(?:^|[.!?;:,]\s+|\s+and\s+)(?:and\s+)?(first(?:ly)?|then|next|finally|lastly|last of all|after that)[.,:]?\s+/gi)];
  if (marks.length < 3 || !/^first/i.test(marks[0][1]) ||
      !/^(?:finally|last)/i.test(marks.at(-1)[1]) ||
      marks.slice(1, -1).some(m => !/^(then|next|after that)$/i.test(m[1]))) return null;
  const intro = text.slice(0, marks[0].index);
  if (intro && !introductions.test(intro)) return null;
  const count = intro.match(/(\w+) (?:things|steps|items|tasks|priorities|points)\b/i)?.[1]?.toLowerCase();
  const expected = Number(count) || cardinal.indexOf(count) + 1;
  if (expected && marks.length !== expected) return null;
  const items = marks.map((m, i) => text.slice(m.index + m[0].length, marks[i+1]?.index).trim());
  if (items.some(item => !trimMark(item))) return null;
  const [last, ...tail] = items.pop().split(/(?<=[.!?])\s+(?=[A-Z])/);
  items.push(last);
  const lines = items.map((item,i) =>
    (kind === "task" ? "- [ ] " : kind === "bullet" ? "- " : (i+1)+". ") + capitalize(trimMark(item)));
  if (intro) lines.unshift(capitalize(trimMark(intro)) + ":");
  return lines.join("\n") + (tail.length ? "\n\n" + tail.join(" ") : "");
}

function listSections(text, context) {
  const kind = explicit.exec(text);
  if (!kind && /^bullet (?!point\b|proof\b|train\b|wound\b|hole\b|journal\b)/i.test(text) &&
      !/\bbullet\b/i.test(text.slice(7))) return "- " + capitalize(trimMark(text.slice(7)));
  const rest = text.slice(kind?.[0].length || 0);
  const steps = spokenSteps(rest, !kind ? context : /check|task|to-do/i.test(kind[0]) ? "task" :
    /bullet/i.test(kind[0]) ? "bullet" : "ordered");
  if (steps) return steps;
  const candidates = [...rest.matchAll(/(?:^|[,.:;!?\s]+)(?:and\s+)?(?:number\s+)?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:number\s+)?\d{1,2}|bullet(?: point)?|next item|next bullet|check ?box|(?:un)?checked box|new item)[.,:)-]*\s+/gi)];
  const number = marker => {
    const token = marker[1].toLowerCase();
    return (ordinal.indexOf(token) + 1) || (cardinal.indexOf(token) + 1) || Number(token.replace(/^number /,"")) || 0;
  };
  // Infer the spoken numbering convention before looking for successive
  // markers. In “first buy two tickets, second ...” two is a quantity.
  const ordinals = candidates.filter(m => ordinal.includes(m[1].toLowerCase()));
  const markers = ordinals.some((m, i) => number(m) === 1 && ordinals[i+1] && number(ordinals[i+1]) === 2)
    ? ordinals : candidates.filter(m => !ordinal.includes(m[1].toLowerCase()));
  const first = markers.findIndex((m, i) => number(m) === 1 && number(markers[i + 1] || ["",""]) === 2);
  let sequence = [];
  let ordered = /^(?:ordered|numbered)/i.test(kind?.[1]);
  if (first !== -1) {
    const intro = rest.slice(0, markers[first].index);
    const numbered = ordinal.includes(markers[first][1].toLowerCase());
    const startsSequence = !intro && markers.length >= 3 && number(markers[2]) === 3;
    const standalone = !intro && (numbered || startsSequence || /[.,:)]/.test(markers[first][0]));
    const separated = /[.,:)]/.test(markers[first + 1][0]);
    const announced = /[.!?:]/.test(markers[first][0]) && (numbered || separated);
    if (kind || introductions.test(intro) || standalone || announced) {
      for (const m of markers.slice(first)) {
        if (number(m) === sequence.length + 1) sequence.push(m);
        else if (!number(m)) break;
      }
      if (!kind && !introductions.test(intro) && !/[.,:)]/.test(sequence[0]?.[0] || "") &&
          (!numbered && (sequence.length < 3 || !separated) || numbered && !separated && sequence.length < 3)) return null;
      if (!kind && !introductions.test(intro) && sequence.some(m =>
          /^(?:day|week|month|year|time|place|person|class|hand|floor|half|quarter|grade|aid|impressions?)s?\b/i.test(rest.slice(m.index + m[0].length)))) return null;
      ordered = !kind || ordered;
    }
  }
  // Counted objects are not list markers. Never strip quantities from
  // recipes, ranges or measurements because their values happen to ascend.
  if (sequence.length && !ordinal.includes(sequence[0][1].toLowerCase()) &&
      sequence.some(m => !/[.,:)]\s*$/.test(m[0]) && !/\bnumber\b/i.test(m[0]) &&
        /^(?:cups?|tsp|tbsp|teaspoons?|tablespoons?|ounces?|grams?|kilograms?|pounds?|inches|feet|miles?|meters?|liters?|minutes?|hours?|days?|weeks?|months?|years?|dollars?|percent|tickets?|boxes|copies|people|bottles?|bags?|cans?|pairs?)\b/i.test(rest.slice(m.index + m[0].length)))) sequence = [];
  if (!sequence.length) sequence = candidates.filter(m => !number(m) && !/^\d+$/.test(m[1]));
  // Bare "one apple, two pears, three limes" describes amounts. For
  // inferred cardinal lists require punctuation or an action after a marker.
  if (sequence.length && !kind && !ordinal.includes(sequence[0][1].toLowerCase()) &&
      number(sequence[0]) && sequence.every(m => !/[.,:)]\s*$/.test(m[0]) && !/\bnumber\b/i.test(m[0]) &&
        !/^(?:send|call|buy|order|pick|email|write|read|finish|start|review|book|pay|clean|check|make|confirm|schedule|update|plan|test|take|get|go|follow|meet|ask|share|complete|drop|add|prepare|bring|visit|build|create|remove|return|pack|wash|dry|tell)\b/i.test(rest.slice(m.index + m[0].length)))) sequence = [];
  let lead = "", items = [];
  const inventoryLead = inventory.exec(rest);
  const task = /check|task|to-do/i.test(kind?.[0] || "") || /check(?:ed)? ?box/i.test(sequence[0]?.[1] || "") || context === "task";
  let initialItem = false;
  if (sequence.length && (kind || sequence.length > 1 || /^(?:bullet point|check ?box|(?:un)?checked box|new item)/i.test(rest))) {
    lead = rest.slice(0, sequence[0].index).trim();
    if (kind && lead && !ordered) { items.push(lead); lead = ""; initialItem = true; }
    sequence.forEach((m,i) => items.push(rest.slice(m.index + m[0].length, sequence[i+1]?.index).trim()));
  } else if (kind) {
    items = rest.split(rest.includes(", ") ? /,\s+(?:and\s+)?/iu : /[.;]\s+(?:and\s+)?/iu);
    if (!/[,.;]\s+and\s+/i.test(rest) && !/[.;]\s/.test(rest)) {
      const last = items.pop();
      const parts = last.split(/\s+and\s+/i);
      // A conjunction inside an earlier item stays with that item.
      if (parts.length === 2 && !/\b(?:salt and pepper|mac and cheese|research and development|bread and butter)\b/i.test(last))
        items.push(...parts);
      else items.push(last);
    }
  } else if (inventoryLead && /(?:[.:,]| (?:is|are|includes?) )/.test(inventoryLead[0])) {
    const at = inventoryLead.index + inventoryLead[0].length;
    lead = rest.slice(0, at).trim().replace(/ (?:is|are|includes?)[:,]?$/i, "");
    const contents = rest.slice(at);
    if (!contents.includes(",") || /[.!?]\s/.test(contents.split(",").slice(0,-1).join(","))) return null;
    items = contents.split(/,\s+(?:and\s+)?/iu);
    if (items.length === 2 && / and /i.test(items[1])) items.push(...items.pop().split(/ and /i));
    if (items.length < 3) return null;
  } else if (/\b(?:two|2) (?:things|steps|items|priorities|options|reasons|tasks|points):\s+[^,]+ and [^,]+$/i.test(rest)) {
    const at = rest.lastIndexOf(":");
    lead = rest.slice(0,at);
    items = rest.slice(at+1).split(/ and /i);
    if (items.length !== 2 || /\b(?:salt and pepper|mac and cheese|bread and butter)\b/i.test(rest)) return null;
  } else if (/\b(?:things|steps|items|priorities|options|reasons|tasks)[:,]\s+.+, /i.test(rest)) {
    if (/\b(?:two|2) (?:items|steps|things|tasks|priorities):[^,]+ and [^,]+, and /i.test(rest)) return null;
    const at = rest.search(/[:,]\s+[^:]*$/);
    lead = rest.slice(0, at);
    items = rest.slice(at+1).split(/,\s+(?:and\s+)?/iu);
    const count = lead.match(/(\w+) \w+$/)?.[1]?.toLowerCase();
    const wanted = Number(count) || cardinal.indexOf(count) + 1;
    if (items.length === wanted - 1 && / and /i.test(items.at(-1))) items.push(...items.pop().split(/ and /i));
    if (items.length < 2 || (wanted && wanted !== items.length) || (!wanted && rest[at] === ",")) return null;
  } else if (context) {
    items = rest.split(/,\s+(?:and\s+)?/iu);
    ordered = context === "ordered";
  } else return null;
  if (!items.length || items.some(s => !trimMark(s))) return null;
  const last = items.pop();
  const [finalItem, ...after] = last.split(/(?<=[.!?])\s+(?=[A-Z])/);
  items.push(finalItem);
  const lines = items.map((value,i) => {
    const label = trimMark(value);
    const checked = /^checked box$/i.test(sequence[i - Number(initialItem)]?.[1] || "");
    return (task ? (checked ? "- [x] " : "- [ ] ") : ordered ? (i + 1) + ". " : "- ") + capitalize(label);
  });
  if (lead) {
    lines.unshift(capitalize(trimMark(lead)) + ":");
  }
  return lines.join("\n") + (after.length ? "\n\n" + after.join(" ") : "");
}

function paragraphs(line, style) {
  if (!line) return "";
  const groups = [];
  const sentences = line.split(/(?<!\b(?:Mr|Mrs|Ms|Dr|Prof|St|[A-Z])\.)(?<=[.!?])\s+/u);
  for (const sentence of sentences) {
    const last = groups.at(-1);
    if (!last || transition.test(sentence) || last.length >= (style === "message" ? 5 : 3) ||
        last.join(" ").length + sentence.length > 420) groups.push([]);
    groups.at(-1).push(capitalize(sentence));
  }
  return groups.map(group => group.join(" ")).join("\n\n");
}

function formatSection(text, context) {
  if (!text) return "";
  if (context.inline && !context.list && !explicit.test(text)) {
    // Preserve fragment casing at the caret, but still break up longer speech.
    return /[.!?]\s/.test(text) ? paragraphs(text, context.style) : text;
  }
  const heading = text.match(/^(?:insert (?:a )?)?(heading two|heading three|subheading|new heading|section heading|heading)(?!\s+(?:to|out|back|home|for|into|there|down|up|north|south|east|west|toward|towards|across|straight|over|off)\b)[:., ]+(.+?)(?:[.!?]\s+|$)(.*)$/i);
  if (heading) {
    const marker = /sub|three/i.test(heading[1]) ? "### " : "## ";
    return marker + capitalize(trimMark(heading[2])) + (heading[3] ? "\n" + formatSection(heading[3], context) : "");
  }
  const nextSection = /(?<=[.!?])\s+(?=(?:(?:create|make|start) a (?:checklist|numbered list|bullet list)|(?:sub)?heading(?! (?:out|into|home|for|back|to|east|west|north|south|up|down)\b))\b)/i.exec(text);
  if (nextSection) {
    const split = nextSection.index;
    return formatSection(text.slice(0, split), context) + "\n\n" +
      formatSection(text.slice(split).trim(), { ...context, list: null });
  }
  const stop = /[,.;]?\s*\bend (?:of (?:the )?)?(?:list|checklist)\b[.,:]?\s*/i.exec(text);
  const list = listSections(stop ? text.slice(0, stop.index) : text, context.list);
  if (list) {
    const after = stop && text.slice(stop.index + stop[0].length);
    return list + (after ? "\n\n" + formatSection(after, { ...context, list: null }) : "");
  }
  return paragraphs(text, context.style);
}

export function formatDictation(raw, context = {}) {
  if (context.style === "verbatim") return raw;
  const protectedText = [];
  const quoted = raw.replace(/\b(?:open quote|begin quote|quote)[,:]?\s+(.+?)\s*\bend quote\b/gi, (_, content) => "“" + content.replace(/,$/, "") + "”");
  const masked = quoted.replace(literal, value => {
    protectedText.push(value);
    return "\uE000" + protectedText.length + "\uE001";
  });
  const spoken = masked
    .replace(/,\s+(?:um+|uh+|erm+),?\s+you know,\s+(?=(?:maybe|perhaps|I|we|it|the|try|just|really)\b)/gi, " ")
    .replace(/\b(we|I|you|they|he|she)\s+(can|could|should|would|will),\s+you know,\s+/gi, "$1 $2 ");
  const corrected = commands(backtrack(spoken))
    .replace(/\b((?:pin|code|extension|confirmation number|reference number) (?:is )?)((?:(?:zero|oh|one|two|three|four|five|six|seven|eight|nine) ){2,11}(?:zero|oh|one|two|three|four|five|six|seven|eight|nine))(?=[.!?,]|$)/gi,
      (_, lead, digits) => lead + digits.toLowerCase().split(" ").map(d => cardinal.indexOf(d) + 1).join(""))
    .replace(/\b[A-Za-z](?:[ -][A-Za-z]){1,20}\b/g, (letters, index, source) =>
      /\b(?:spelled|spell it|spelled out|capital letters)[:,]?\s+$/i.test(source.slice(0, index))
        ? letters.replace(/[ -]/g, "").toUpperCase() : letters)
    .replace(/\b([\w-]+(?:(?:\.| dot )[\w-]+)?) at ([\w-]+)(?: dot |\.)(com|org|net|edu|io|app|co)\b/gi, (_, user, host, tld) => user.replace(/ dot /i, ".") + "@" + host + "." + tld);
  if (!corrected.trim()) return "";
  let cleaned = corrected.split("\n").map(line => cleanDictation(line).replace(/\n\n/g," ")).join("\n").trim();
  cleaned = cleaned.replace(/\bi\b/g, "I").replace(/, (moving on to|switching topics|on another note)\b/gi, ". $1");
  // Keep the greeting and signature separate from list or paragraph rules.
  const signature = /(?:\s+|^)(thanks(?: so much| again)?|thank you(?: so much)?|best regards|kind regards|regards|sincerely|best|cheers)[,.!]\s+([\p{Lu}][\p{L}’'-]+(?: [\p{Lu}][\p{L}’'-]+)?)[.!]?$/u;
  const closing = cleaned.replace(/\b(Thanks|Thank you|Best|Kind regards|Regards|Sincerely|Cheers)(?=[\s,.!])/g, x=>x.toLowerCase()).match(signature);
  const greeting = /^(?:hi|hello|hey|dear)\s+[\p{L}'’-]+(?:\s+[\p{Lu}][\p{L}'’-]+)?(?:[,!]|\n|\.(?=\s))/u;
  const email = !context.inline && (context.style === "email" || ((!context.style || context.style === "auto") &&
    greeting.test(cleaned.replace(/^./, ch => ch.toLowerCase())) && (closing || /\b(?:thanks|regards|sincerely|best)[,.!]/i.test(cleaned) || /\bcomma\b/i.test(raw))));
  if (email) {
    cleaned = cleaned.replace(/^((?:hi|hello|hey|dear)\s+[^,.!\n]{1,40})([,.!]|\n)\s*/i, (_, name, punctuation) => name + (punctuation === "!" ? "!" : ",") + "\n\n");
    if (closing) cleaned = cleaned.trimEnd().slice(0, -closing[0].trimStart().length).trimEnd().replace(/,$/, ".") +
      "\n\n" + capitalize(closing[1]) + ",\n" + closing[2];
  }
  const style = email ? "email" : context.style;
  if (style === "concise") {
    cleaned = cleaned.replace(/\bin order to\b/gi, "to").replace(/\bat this point in time\b/gi, "now")
      .replace(/\bdue to the fact that\b/gi, "because").replace(/\bin the event that\b/gi, "if");
  }
  let text = cleaned.split("\n").map(part => formatSection(part.trim(), { ...context, style })).join("\n");
  if (!context.inline && !/[\n]|[.?!…:;]$/.test(text) && !/^(?:#|- |\d+\. )/.test(text)) {
    if (/^(?:can|could|would|did|do|will|are|is|should|have) (?:you|we|I|they|it|there|he|she)\b/i.test(text) ||
        /^(?:what|when|where|why|how|who) (?:is|are|did|do|does|can|will|should|would|was|were)\b/i.test(text)) text += "?";
    else if (style !== "message" && text.split(/\s+/).length >= 5 && /^(?:we|i|he|she|they|it|please|there|this|that|you)\b/i.test(text)) text += ".";
  }
  if (context.inline && !text.includes("\n") && !/^(?:I\b|[A-Z]{2})/.test(text)) {
    if (context.inline === "continuation" && /^(?:The|A|An|To|This|That|For|And|But|Or|My|Our|You|We|They|With|At|By|Of|From|On|In|It|Is|Are|Was|Were|Please)\b/.test(text)) text = text.replace(/^[A-Z]/, ch => ch.toLowerCase());
    if (context.following) text = text.replace(/\.$/,"");
  }
  // Nearby distinctive casing can disambiguate split compounds. Never infer
  // a spelling by sound or rewrite the surrounding note.
  const nearby = (context.contextBefore || "") + " " + (context.contextAfter || "");
  const compounds = (nearby.match(/\b[A-Za-z][A-Za-z0-9]{2,40}\b/g) || [])
    .filter(word => /[a-z][A-Z]/.test(word));
  if (context.following && /^[,.!?;:]/.test(context.contextAfter?.trimStart() || "")) {
    text = text.replace(/\.$/, "");
  }
  return vocabulary(text, [...(context.terms || []), ...compounds]).replace(/\uE000(\d+)\uE001/g, (token,n) => protectedText[Number(n)-1] || token);
}

// Bound work on every keystroke in the review sheet. Skip long lines intact.
export function grammarLines(text) {
  const lines = [];
  for (const match of text.matchAll(/[^\n]+/gu)) {
    if (match[0].length > 700 || /^[#]|["“”\x60]|https?:\/\//u.test(match[0])) continue;
    lines.push(match);
    if (lines.length === 24) break;
  }
  return lines;
}

export function grammarEdits(text, terms = []) {
  const edits = [];
  for (const match of grammarLines(text)) {
    const line = match[0];
    for (const span of assembleCascade(line, { protectedTerms: terms })) {
      if (typeof span.replacement !== "string" || span.detectOnly || span.kind !== "grammar") continue;
      const from = match.index + span.start, to = match.index + span.end;
      if (from < to && span.replacement && span.replacement !== text.slice(from, to))
        edits.push({ from, to, replacement: span.replacement });
    }
  }
  return edits;
}

// Split at a topic change only with coherent sentences on both sides of
// the boundary. If the local encoder is cold, use the immediate formatting.
export async function refineParagraphs(raw, context, compare) {
  const basic = formatDictation(raw, context);
  if (!compare || !["auto", "note"].includes(context.style) || context.inline ||
      basic.length > 6000 || /(?:^|\n)(?:[-#]|\d+\.)|[\uE000\uE001]|[“”"]|(?:hi|dear|hey) .+,/im.test(basic) ||
      /\b(?:new paragraph|new line|line break)\b/i.test(raw)) return basic;
  const sentences = basic.split(/(?<!\b(?:Mr|Dr|Mrs|Ms|Prof|St|[A-Z])\.)(?<=[.!?])\s+/u);
  if (sentences.length < 4 || sentences.length > 24 || sentences.some(line => transition.test(line) || line.includes("\n"))) return basic;
  let timer;
  try {
    const neighbours = await Promise.race([
      Promise.all(sentences.slice(1).map(async (sentence, i) => (await compare(sentence, [sentences[i]]))[0])),
      new Promise(resolve => { timer = setTimeout(resolve, 350); })
    ]);
    if (!neighbours?.every(Number.isFinite)) return basic;
    const groups = [[]];
    let changed = false;
    sentences.forEach((sentence, index) => {
      const last = groups.at(-1);
      const gap = neighbours[index - 1];
      const split = last.length >= 2 && gap < .3 && neighbours[index - 2] - gap > .2 && neighbours[index] - gap > .2;
      if (split) changed = true;
      if (split || last.length >= 4 || last.join(" ").length + sentence.length > 540) groups.push([]);
      groups.at(-1).push(sentence);
    });
    return changed ? groups.map(group => group.join(" ")).join("\n\n") : basic;
  } catch { return basic; }
  finally { clearTimeout(timer); }
}
