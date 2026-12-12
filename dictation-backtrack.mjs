// These rules only ever see the current utterance. Corrections don't reach
// across a user-entered boundary or into the note being dictated into.
const day = String.raw`(?:(?:this|next)\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow|tonight)`;
const unit = String.raw`(?:dollars?|euros?|pounds?|minutes?|hours?|days?|weeks?|months?|years?|miles?|kilometers?|percent|seats?|boxes|copies|people|tickets?|units?)`;
const number = String.raw`(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million)`;
const quantity = "(?:[$€£]?\\d(?:[\\d,]*\\d)?(?:[:.]\\d+)?%?|" + number + "(?:[ -]" + number + "){0,4})";
const time = quantity + "(?:\\s*(?:[ap]\\.?m\\.?|o'clock|thirty|fifteen|forty-five))?";
const date = "(?:" + day + "(?: morning| afternoon| evening| night)?(?: at " + time + ")?|(?:january|february|march|april|may|june|july|august|september|october|november|december) \\d{1,2}(?:st|nd|rd|th)?)";
const correction = String.raw`[,.;:!?…—\s]+(?:(?:no[,.]?\s+)?(?:actually(?:,? no)?|sorry|no[,.]? wait|wait(?:[,.]? no)?)[,.]?\s+(?:(?:make that|make it|i mean|i meant|change that to|let['’]s (?:do|move it to|make (?:it|that|at)))[,:]?\s+)?|(?:no[,.]?\s+(?:make that|let['’]s make it)|make that|i mean|i meant|no|scratch that|correction|change that to)[,:]?\s+)`;
const boundary = String.raw`(?=$|[.,!?;:]|\s+(?:and|but|for|per|please|on|with|instead|because|before|after|to|at|in|so|today|tomorrow|tonight)\b)`;
const pair = (atom, prefix = "") => new RegExp("(^|[^\\p{L}\\p{N}])(" + prefix + ")(" + atom + ")" + correction +
  "((?:" + atom + "))" + boundary, "giu");
// Only accept a restated predicate if it names the same scheduling action.
const reschedule = new RegExp("\\b((?:is due|due|starts|ends|scheduled|set|booked|meet)(?: on| for)? )(" + date + ")" +
  correction + "(?:(?:it['’]s|it is|we) )?(due|starts|ends|scheduled|set|booked|meet)(?: on| for)? (" + date + ")" + boundary, "giu");
const dates = pair(date, "(?:[Oo]n )?");
const clockCorrection = new RegExp("(^|[^\\p{L}\\p{N}])(" + day + " at )(" + time + ")" + correction + "(?:at )?(" + time + ")" + boundary, "giu");
const times = new RegExp("(^|[^\\p{L}\\p{N}])((?:at|by|until|from|around|for) )(" + time + ")" + correction + "(?:at )?(" + time + ")" + boundary, "giu");
const quantities = pair(quantity + "(?: " + unit + ")?");
const price = new RegExp("(^|[^\\p{L}\\p{N}])((?:cost|price|total|budget|amount) is )(" + quantity +
  "(?: " + unit + ")?)" + correction + "(?:it['’]s|it is) (" + quantity + "(?: " + unit + ")?)" + boundary, "giu");
const person = /\b((?:[Ww]ith|[Tt]o|[Aa]sk|[Cc]all|[Ee]mail|[Ii]nvite|[Tt]ext|[Cc]ontact|[Tt]ell|[Ff]rom|[Ff]or|[Hh]ey|[Hh]i) )(\p{Lu}[\p{L}’'-]+(?: \p{Lu}[\p{L}’'-]+)?)[,.;!?\s—]+(?:(?:[Ss]orry|[Nn]o|[Aa]ctually)[,.]?\s+)?(?:[Ii] mean|[Ii] meant|[Mm]ake that|[Cc]orrection|[Aa]ctually|[Nn]o|[Ss]orry)[:,]?\s+(\p{Lu}[\p{L}’'-]+(?: \p{Lu}[\p{L}’'-]+)?)(?=[.,!?;]|$|\s+(?:by|on|at|about|before|after|instead|and|for)\b)/gu;
const recipient = /\b([Tt]o|[Ff]or|[Ww]ith|[Ff]rom) (\p{Lu}[\p{L}’'-]+(?: \p{Lu}[\p{L}’'-]+)?)[,.;!?\s—]+(?:[Ss]orry|[Nn]o|[Aa]ctually|[Ii] mea(?:n|nt))[,.]?\s+(?:[Ii] mea(?:n|nt)[:,]?\s+)?(to|for|with|from) (\p{Lu}[\p{L}’'-]+(?: \p{Lu}[\p{L}’'-]+)?)(?=$|[.,!?;]|\s+(?:by|on|at|about|before|after|instead|and|for)\b)/gu;
const rename = /\b((?:[Ee]mail|[Cc]all|[Ii]nvite|[Tt]ext|[Aa]sk|[Cc]ontact|[Ss]end to) )\p{Lu}[\p{L}’'-]+[.,!]\s+[Ss]cratch that[,.]\s+(\p{Lu}[\p{L}’'-]+)(?=[.!?]|$)/gu;
const abandoned = /(?:^|(?<=[.!?])\s+)([^.!?\n]+?)[.!?,;—]+\s*(?:scratch that|never mind|cancel that|forget that)(?=[.!?,;—]|$)[.!?,;—]*\s*/giu;
const redo = /(?:^|(?<=[.!?])\s+)((?:I|we|let's|please|send|call|book|schedule|meet)\s+\p{L}+\s+)([^.!?\n]+?)[.!?,;—]+\s*(?:actually|sorry|no[,.]? wait|wait[,.]? no|no|i mean)[.,:]?\s+(\1[^.!?\n]+)/giu;

function correctDate(whole, preceding, prefix, oldValue, newValue) {
  const hour = oldValue.match(/ at .+$/i)?.[0];
  if (hour && !/ at /i.test(newValue) && !/ morning| afternoon| evening| night/i.test(newValue)) newValue += hour;
  else if (hour && / at /i.test(newValue)) newValue = correctTime(whole, "", "", hour, newValue);
  if (/^(next |this |today|tomorrow|tonight)/i.test(newValue)) prefix = prefix.replace(/on $/i, "");
  return preceding + prefix + newValue;
}

function correctTime(whole, preceding, prefix, oldValue, newValue) {
  const suffix = oldValue.match(/\s*[ap]\.?m\.?$/i)?.[0];
  if (suffix && !/[ap]\.?m\.?$/i.test(newValue)) newValue += suffix.replace(/\.$/, "");
  if (!/^for $/i.test(prefix) && /^\d{1,2}\.[0-5]\d(?:\s*[ap]\.?m\.?)?$/i.test(newValue)) newValue = newValue.replace(".", ":");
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
    // Scope the veto to the sentence. A denial in the preceding sentence
    // must neither be retracted nor prevent a later independent correction.
    const protectedSentence = /[\uE000\uE001]|\b(?:not|never(?! mind)|don['’]t|didn['’]t|won['’]t|can['’]t|cannot|couldn['’]t|shouldn['’]t|isn['’]t|wasn['’]t)\b/i;
    if (protectedSentence.test(line)) {
      const parts = line.split(/(?<=[.!?])\s+/u);
      if (parts.length === 1) return line;
      const groups = [];
      let pending = [];
      const flush = () => {
        if (pending.length) groups.push(backtrack(pending.join(" ")));
        pending = [];
      };
      for (const part of parts) {
        if (protectedSentence.test(part)) {
          flush();
          groups.push(part);
        } else pending.push(part);
      }
      flush();
      return groups.filter(Boolean).join(" ");
    }
    if (/\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety) (?:one|two|three|four|five|six|seven|eight|nine)\b[^.!?]*\b(?:no|actually|sorry|i mean)\b/i.test(line) ||
        /\b(?:actually|sorry|no|i mean|make that)\b[^.!?]*\bor\b/i.test(line) ||
        /\b(?:actually|sorry)[.,]?\s+never mind\b/i.test(line) ||
        /\b(?:one|two|three|four|five|six|seven|eight|nine)\s+hundred\b[^.!?]*\b(?:actually|no|sorry)\b/i.test(line)) return line;
    let result = line.replace(/\b(at|around|until|by|make it|make that) (1[0-2]|[1-9]) ([0-5]\d)(?=$|[.!?,]|\s+[ap]\.?m\b)/gi, "$1 $2:$3");
    // Collapse more than one consecutive unfinished attempt.
    for (let i = 0; i < 4; i++) {
      const joined = result.replace(restart, "$1 ");
      if (joined === result) break;
      result = joined;
    }
    for (let pass = 0; pass < 3; pass++) {
      const last = result;
      result = result
        .replace(/\b([Cc]all|[Ii]nvite|[Tt]ext|[Ee]mail|[Cc]ontact) \p{Lu}[\p{L}'’-]+[.,]\s+(?:[Aa]ctually|[Ss]orry|[Nn]o)[,.]?\s+([a-zA-Z]+) (\p{Lu}[\p{L}'’-]+)(?=[.,!?]| instead\b|$)/gu,
          (all, verb, repeat, name) => verb.toLowerCase() === repeat.toLowerCase() ? verb + " " + name : all)
        .replace(/\b([Ii]nvite|[Ee]mail|[Tt]ext) (\p{Lu}\p{L}+) and \p{Lu}\p{L}+[.,]\s+(?:[Aa]ctually[,.]?\s+)?[Mm]ake that \2 and (\p{Lu}\p{L}+)(?=[.!?]|$)/gu,"$1 $2 and $3")
        .replace(/(\p{Lu}[\p{L}’'-]+)—([Ss]orry|[Ii] mean)[, ]+(\p{Lu}[\p{L}’'-]+)—(?=after |before |on |at )/gu, "$1, $2, $3 ")
        .replace(recipient, (all, prep, name, repeat, replacement) =>
          prep.toLowerCase() === repeat && !/^(?:The|My|Her|His|Your|Their|Our|Us|Me|You|Them|It)\b/.test(replacement) ? prep + " " + replacement : all)
        .replace(reschedule, (all, prefix, oldDate, predicate, newDate) =>
          prefix.toLowerCase().split(" ").includes(predicate.toLowerCase())
            ? correctDate(all, "", prefix, oldDate, newDate) : all)
        .replace(clockCorrection, correctTime)
        .replace(dates, correctDate)
        .replace(times, correctTime)
        .replace(price, replaceQuantity)
        .replace(quantities, replaceQuantity)
        .replace(rename, "$1$2")
        .replace(abandoned, (all, attempt) => {
          if (/never mind[.!?]?$/i.test(all.trim()) && all.trim() === result.trim()) return all;
          if (/\b(?:never|not|don't|cannot|can't)\b/i.test(attempt)) return all;
          return " ";
        })
        .replace(redo, (all, prefix, rest, replacement) => {
          const words = prefix + rest;
          if (/\b(?:not|never|don['’]t|cannot|can['’]t|won['’]t|isn['’]t|and|but|or|because|unless|except|if)\b/i.test(words) ||
              words.split(/\s+/).length > 12) return all;
          return " " + replacement;
        })
        .replace(person, (all, prefix, oldName, nextName) => /^(?:I|We|They|You|He|She|It|This|That|Please|Not|No|Do|Can|Will|Don[’']t|Tomorrow|Tonight|Today|Yesterday|Later|Now|Then|Maybe|Next|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Thanks|Sorry|Never|Wait|Call|Send|Email)\b/.test(nextName) ? all : prefix + nextName)
        .replace(/[ \t]{2,}/g, " ").trim();
      if (last === result) break;
    }
    return result;
  });
  return lines.join("\n").trim();
}
