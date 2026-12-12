// These rules only ever see the current utterance. Corrections don't reach
// across a user-entered boundary or into the note being dictated into.
const day = String.raw`(?:(?:this|next)\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow|tonight)`;
const unit = String.raw`(?:dollars?|euros?|pounds?|minutes?|hours?|days?|weeks?|months?|years?|miles?|kilometers?|percent|boxes|copies|people|tickets?|units?)`;
const number = String.raw`(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million)`;
const quantity = "(?:[$€£]?\\d(?:[\\d,]*\\d)?(?:[:.]\\d+)?%?|" + number + "(?:[ -]" + number + "){0,4})";
const time = quantity + "(?:\\s*(?:[ap]\\.?m\\.?|o'clock|thirty|fifteen|forty-five))?";
const date = "(?:" + day + "(?: morning| afternoon| evening| night)?(?: at " + time + ")?|(?:january|february|march|april|may|june|july|august|september|october|november|december) \\d{1,2}(?:st|nd|rd|th)?)";
const correction = String.raw`[,.;:!?…—\s]+(?:(?:no[,.]?\s+)?(?:actually(?:,? no)?|sorry|no wait|wait)[,.]?\s+(?:(?:make that|i mean|i meant|change that to|let['’]s (?:do|move it to))[,:]?\s+)?|(?:no[,.]?\s+make that|make that|i mean|i meant|no|scratch that|correction|change that to)[,:]?\s+)`;
const boundary = String.raw`(?=$|[.,!?;:]|\s+(?:and|but|for|please|on|with|instead|because|before|after|to|at|in|so)\b)`;
const pair = (atom, prefix = "") => new RegExp("(^|[^\\p{L}\\p{N}])(" + prefix + ")(" + atom + ")" + correction +
  "((?:" + atom + "))" + boundary, "giu");
const dates = pair(date, "(?:[Oo]n )?");
const clockCorrection = new RegExp("(^|[^\\p{L}\\p{N}])(" + day + " at )(" + time + ")" + correction + "(?:at )?(" + time + ")" + boundary, "giu");
const times = new RegExp("(^|[^\\p{L}\\p{N}])((?:at|by|until|from|around) )(" + time + ")" + correction + "(?:at )?(" + time + ")" + boundary, "giu");
const quantities = pair(quantity + "(?: " + unit + ")?");
const person = /\b((?:[Ww]ith|[Tt]o|[Aa]sk|[Cc]all|[Ee]mail|[Ii]nvite|[Tt]ext|[Cc]ontact|[Tt]ell|[Ff]rom|[Ff]or|[Hh]ey|[Hh]i) )(\p{Lu}[\p{L}’'-]+(?: \p{Lu}[\p{L}’'-]+)?)[,.;!?\s—]+(?:(?:[Ss]orry|[Nn]o|[Aa]ctually)[,.]?\s+)?(?:[Ii] mean|[Ii] meant|[Mm]ake that|[Cc]orrection|[Aa]ctually|[Nn]o|[Ss]orry)[:,]?\s+(\p{Lu}[\p{L}’'-]+(?: \p{Lu}[\p{L}’'-]+)?)(?=[.,!?;]|$|\s+(?:on|at|about|before|instead|and)\b)/gu;
const rename = /\b((?:[Ee]mail|[Cc]all|[Ii]nvite|[Tt]ext|[Aa]sk|[Cc]ontact|[Ss]end to) )\p{Lu}[\p{L}’'-]+[.,!]\s+[Ss]cratch that[,.]\s+(\p{Lu}[\p{L}’'-]+)(?=[.!?]|$)/gu;
const abandoned = /(?:^|(?<=[.!?])\s+)([^.!?\n]+?)[.!?,;—]+\s*(?:scratch that|never mind|cancel that|forget that)(?=[.!?,;—]|$)[.!?,;—]*\s*/giu;
const redo = /(?:^|(?<=[.!?])\s+)((?:I|we|let's|please|send|call|book|schedule|meet)\s+\p{L}+\s+)([^.!?\n]+?)[.!?,;—]+\s*(?:actually|sorry|no wait|i mean)[.,:]?\s+(\1[^.!?\n]+)/giu;

function correctDate(whole, preceding, prefix, oldValue, newValue) {
  const hour = oldValue.match(/ at .+$/i)?.[0];
  if (hour && !/ at /i.test(newValue) && !/ morning| afternoon| evening| night/i.test(newValue)) newValue += hour;
  else if (hour && / at /i.test(newValue)) newValue = correctTime(whole, "", "", hour, newValue);
  if (/^(next |this |today|tomorrow|tonight)/i.test(newValue)) prefix = "";
  return preceding + prefix + newValue;
}

function correctTime(whole, preceding, prefix, oldValue, newValue) {
  const suffix = oldValue.match(/\s*[ap]\.?m\.?$/i)?.[0];
  if (suffix && !/[ap]\.?m\.?$/i.test(newValue)) newValue += suffix.replace(/\.$/, "");
  return preceding + prefix + newValue;
}

const measure = new RegExp(" (" + unit + ")$", "iu");
function replaceQuantity(whole, preceding, prefix, oldValue, newValue) {
  const oldUnit = oldValue.match(measure)?.[0];
  const newUnit = newValue.match(measure)?.[0];
  const currency = value => value.match(/^[$€£]/u)?.[0] ||
    (/ dollars?$/i.test(value) ? "$" : / euros?$/i.test(value) ? "€" : / pounds?$/i.test(value) ? "£" : "");
  const oldCurrency = currency(oldValue), newCurrency = currency(newValue);
  if (oldCurrency && newCurrency && oldCurrency !== newCurrency) return whole;
  if ((oldCurrency && newUnit && !newCurrency) || (oldUnit && !oldCurrency && newCurrency)) return whole;
  if (oldValue.endsWith("%") && (newCurrency || newUnit)) return whole;
  if (oldUnit && newUnit && oldUnit.toLowerCase() !== newUnit.toLowerCase() &&
      ![oldUnit, newUnit].every(u => /^ (?:minutes?|hours?|days?|weeks?|months?|years?)$/i.test(u))) return whole;
  if (!newUnit && !newCurrency && !newValue.endsWith("%")) {
    if (oldUnit) newValue += oldUnit;
    else if (oldCurrency) newValue = oldCurrency + newValue;
    else if (oldValue.endsWith("%")) newValue += "%";
  }
  return preceding + prefix + newValue;
}

export function backtrack(text) {
  // Leave quotations, commands being discussed, negation and unfinished
  // restarts literal. A complete cancellation is handled by the review UI.
  // An unfinished preposition followed immediately by a repeated lead-in
  // can restart without a cue. Leave two complete requests intact.
  const restart = /\b((?:(?:I|we|you|they|he|she|let['’]s|please|send|call|meet|book|schedule|can|could|would) +)(?:[\p{L}'’-]+ +){0,6}(?:with|at|to|on|for|the|a|an|from|about|by))[,.;…—-]+\s+\1\s+(?=[\p{L}\d])/giu;
  const lines = text.split("\n").map(line => {
    if (/["“”‘]|(?:the (?:word|phrase|command)|say|said|type|quote)\s+(?:actually|sorry|scratch that|never mind|no|make that)\b/iu.test(line)) return line;
    if (/[\uE000\uE001]/u.test(line)) return line;
    let result = line.replace(restart, "$1 ");
    for (let pass = 0; pass < 3; pass++) {
      const last = result;
      result = result
        .replace(clockCorrection, correctTime)
        .replace(dates, correctDate)
        .replace(times, correctTime)
        .replace(quantities, replaceQuantity)
        .replace(rename, "$1$2")
        .replace(abandoned, (all, attempt) => {
          if (/never mind[.!?]?$/i.test(all.trim()) && all.trim() === result.trim()) return all;
          if (/\b(?:never|not|don't|cannot|can't)\b/i.test(attempt)) return all;
          return " ";
        })
        .replace(redo, (all, prefix, rest, replacement) => /\b(?:not|never|don't)\b/i.test(rest) ? all : " " + replacement)
        .replace(person, (all, prefix, oldName, nextName) => /^(?:I|We|They|You|He|She|It|This|That|Please|Not|No|Do|Can|Will)\b/.test(nextName) ? all : prefix + nextName)
        .replace(/[ \t]{2,}/g, " ").trim();
      if (last === result) break;
    }
    return result;
  });
  return lines.join("\n").trim();
}
