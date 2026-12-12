const months = "january february march april may june july august september october november december".split(
  " ",
);
const days = "sunday monday tuesday wednesday thursday friday saturday".split(" ");
const seasons = {
  spring: [2, 3, 4],
  summer: [5, 6, 7],
  autumn: [8, 9, 10],
  fall: [8, 9, 10],
  winter: [11, 0, 1],
};
const monthPattern = months
  .map((name) => (name.length > 3 ? name + "|" + name.slice(0, 3) + "\\.?" : name))
  .join("|");
const context =
  "(?:around|about|during|in|on|from|sometime in|written in|back in|last|this|the following|the previous|early|late|mid)";
const clockDate = new RegExp(
  "\\b(" +
    context +
    ")\\s+(" +
    monthPattern +
    "|" +
    [...days, ...Object.keys(seasons)].join("|") +
    ")(?:\\s+(\\d{1,2})(?:st|nd|rd|th)?)?(?:,?\\s+((?:19|20)\\d{2}))?\\b|\\b(?:(?:" +
    context +
    ")\\s+)?((?:19|20)\\d{2})-(\\d{2})-(\\d{2})\\b|\\b(" +
    context +
    ")\\s+((?:19|20)\\d{2})\\b(?!-)",
  "giu",
);
const evidenceDate = new RegExp(
  "\\b(" + monthPattern + ")\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+((?:19|20)\\d{2}))?\\b",
  "giu",
);
const ordinalWeeks = ["first", "second", "third", "fourth", "fifth", "last"];
const ordinalDate = new RegExp(
  "\\b(?:(?:on|in|from)\\s+)?(?:the\\s+)?(" +
    ordinalWeeks.join("|") +
    ")\\s+(" +
    days.join("|") +
    ")\\s+(?:of|in)\\s+(" +
    monthPattern +
    ")(?:\\s+((?:19|20)\\d{2}))?\\b",
  "giu",
);
const leapDay = /\b(?:(?:on|from)\s+)?leap day(?:\s+(?:in\s+)?((?:19|20)\d{2}))?\b/giu;
const observances = Object.freeze({
  "new year's day": { months: [0], day: 1 },
  "new year's eve": { months: [11], day: 31 },
  "valentine's day": { months: [1], day: 14 },
  "halloween": { months: [9], day: 31 },
  "christmas eve": { months: [11], day: 24 },
  "christmas day": { months: [11], day: 25 },
  "christmas": { months: [11], day: 25 },
  "boxing day": { months: [11], day: 26 },
  "u.s. thanksgiving": { months: [10], weekday: 4, ordinal: 4 },
  "canadian thanksgiving": { months: [9], weekday: 1, ordinal: 2 },
});
const observanceNames = Object.keys(observances)
  .map((name) => name.replaceAll(".", "\\.").replaceAll("'", "['’]"))
  .join("|");
const yearPattern = "(?:19|20)\\d{2}";
const anchorDate = `(?:${yearPattern}-\\d{2}-\\d{2}|(?:${monthPattern})\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+${yearPattern})?|(?:${observanceNames})(?:\\s+(?:in\\s+)?${yearPattern})?)`;
const calendarWindow = new RegExp(
  "\\b(?:(?:on|in|during|from|over)\\s+)?(?:the\\s+)?(weekend|week)\\s+(of|around|before|after|starting|ending)\\s+(" + anchorDate + ")\\b",
  "giu",
);
const monthEdge = new RegExp(
  "\\b(?:(?:at|during|from|in|on|near|around|toward|towards)\\s+)?(?:the\\s+)?(beginning|start|middle|end|first weekend|last weekend|first week|last week)\\s+of\\s+(" + monthPattern + ")(?:,?\\s+((?:19|20)\\d{2}))?\\b",
  "giu",
);
const namedDay = new RegExp(
  `\\b(?:(?:on|during|over|from|around)\\s+)?(${observanceNames})(?:\\s+(?:in\\s+)?(${yearPattern}))?\\b`,
  "giu",
);
const approximateTerms = /\b(?:around|roughly|maybe|near|about|approximately|I think|if I remember)\b/iu;

const monthNumber = (text) =>
  months.findIndex((month) => month.startsWith(text.replace(".", "").toLowerCase()));

export function isCalendarWord(word) {
  return months.includes(word) || days.includes(word) || Object.hasOwn(seasons, word);
}

export function parseRecallCalendar(text) {
  const calendarSpans = [];
  let remainder = text;
  function collect(pattern, describe) {
    for (const match of remainder.matchAll(pattern)) calendarSpans.push(describe(match));
    remainder = remainder.replace(pattern, " ");
  }
  collect(calendarWindow, ([phrase, unit, relation, anchor]) => ({
    phrase,
    approximate: approximateTerms.test(phrase),
    window: {
      unit: unit.toLowerCase(),
      relation: relation.toLowerCase(),
      anchor: parseRecallCalendar("on " + anchor).clues[0],
    },
  }));
  collect(monthEdge, ([phrase, region, month, year]) => ({
    phrase,
    approximate: approximateTerms.test(phrase),
    months: [monthNumber(month)],
    year: Number(year) || undefined,
    region: region.toLowerCase(),
  }));
  collect(namedDay, ([phrase, label, year]) => ({
    phrase,
    ...observances[label.toLowerCase().replaceAll("’", "'")],
    year: Number(year) || undefined,
  }));
  collect(ordinalDate, ([phrase, ordinal, weekday, month, year]) => ({
    phrase,
    months: [monthNumber(month)],
    year: Number(year) || undefined,
    weekday: days.indexOf(weekday.toLowerCase()),
    ordinal: ordinalWeeks.indexOf(ordinal.toLowerCase()) + 1,
  }));
  collect(leapDay, ([phrase, year]) => ({
    phrase,
    months: [1],
    year: Number(year) || undefined,
    day: 29,
  }));
  const clues = [...remainder.matchAll(clockDate)].map((match) => {
    const [, prefix, name, day, year, isoYear, isoMonth, isoDay, yearPrefix, yearOnly] = match;
    const label = name?.toLowerCase();
    const season = seasons[label];
    const weekday = days.includes(label) ? days.indexOf(label) : undefined;
    const month = label && !season && weekday === undefined ? monthNumber(label) : undefined;
    const approximate =
      approximateTerms.test(prefix || yearPrefix || match[0].split(/\s/u)[0]) ||
      /\b(?:I think|if I remember (?:right|correctly))\b/iu.test(text);
    return {
      phrase: match[0],
      approximate,
      months: isoMonth ? [Number(isoMonth) - 1] : season || (month >= 0 ? [month] : []),
      year: Number(year || isoYear || yearOnly) || undefined,
      day: Number(day || isoDay) || undefined,
      weekday,
    };
  });
  clues.push(...calendarSpans);
  return {
    clues,
    subject: clues
      .reduce((subject, clue) => subject.replace(clue.phrase, " "), text)
      .replace(/,?\s*(?:I think|if I remember (?:right|correctly))(?=[.!?]?$)/iu, "")
      .replace(/^(?:\s*on)?\s*[,;:]\s*|\s*[,;:]\s*$/giu, "")
      .replace(/\s+/gu, " ")
      .trim(),
  };
}

export function sourceCalendar(doc) {
  const exact = doc.passages.map(({ text, heading }) => {
    const plain = [text, ...(Array.isArray(heading) ? heading : [])].join("\n");
    const dates = parseRecallCalendar(plain).clues;
    return [
      ...dates,
      ...[...plain.matchAll(evidenceDate)].map(([, month, day, year]) => ({
        months: [monthNumber(month)],
        day: Number(day),
        year: Number(year) || undefined,
      })),
    ];
  });
  return { exact, created: new Date(doc.createdAt), edited: new Date(doc.editedAt) };
}

const DAY = 86_400_000;

function windowStrength({ unit, relation, anchor }, year, month, day) {
  if (!anchor || ![year, month, day].every(Number.isFinite)) return 0;
  const value = Date.UTC(year, month, day);
  const difference = (start) => (value - start) / DAY;
  const years = anchor.year ? [anchor.year] : [year - 1, year, year + 1];
  for (const anchorYear of years) {
    const month = anchor.months[0];
    const firstDay = new Date(Date.UTC(anchorYear, month, 1)).getUTCDay();
    const date = anchor.day || (anchor.ordinal && 1 + ((anchor.weekday + 7 - firstDay) % 7) + 7 * (anchor.ordinal - 1));
    if (!date || date > new Date(Date.UTC(anchorYear, month + 1, 0)).getUTCDate()) continue;
    const start = Date.UTC(anchorYear, month, date);
    const weekday = new Date(start).getUTCDay();
    const untilSaturday = (6 - weekday + 7) % 7;
    const nearestWeekend = untilSaturday > 3 ? untilSaturday - 7 : untilSaturday;
    const weekStart = { of: -((weekday + 6) % 7), around: -3, before: -7, after: 1, starting: 0, ending: -6 };
    const weekendStart = {
      of: nearestWeekend, around: nearestWeekend, before: weekday === 0 ? -8 : (untilSaturday || 7) - 7,
      after: untilSaturday || 7, starting: untilSaturday, ending: (untilSaturday || 7) - 7,
    };
    const lower = (unit === "week" ? weekStart : weekendStart)[relation];
    const length = unit === "week" ? 7 : 2;
    if (difference(start) >= lower && difference(start) < lower + length) return 1;
  }
  return 0;
}

function monthRegionStrength(region, day, month, year, weekday) {
  if (!Number.isFinite(day)) return 0;
  const length = new Date(Date.UTC(year || 2000, month + 1, 0)).getUTCDate();
  if (region === "middle") return Number(day >= 11 && day <= 20);
  if (region.endsWith("weekend")) {
    if (!Number.isFinite(weekday)) return 0;
    const saturday = day - Number(weekday === 0);
    return Number((weekday === 0 || weekday === 6) && saturday > 0 &&
      (region.startsWith("last") ? length - saturday < 7 : saturday <= 7));
  }
  const edge = region.startsWith("last") || region === "end" ? length - day : day - 1;
  return Number(edge < 7);
}

function dateStrength(clue, value) {
  const month = value instanceof Date ? value.getUTCMonth() : value.months?.[0];
  const year = value instanceof Date ? value.getUTCFullYear() : value.year;
  const day = value instanceof Date ? value.getUTCDate() : value.day;
  const completeDate = [year, month, day].every(Number.isFinite);
  const weekday =
    value instanceof Date
      ? value.getUTCDay()
      : (value.weekday ?? (completeDate ? new Date(Date.UTC(year, month, day)).getUTCDay() : undefined));
  if (clue.window) return windowStrength(clue.window, year, month, day);
  if (clue.year && clue.year !== year) return 0;
  if (clue.weekday !== undefined && clue.weekday !== weekday) return 0;
  if (clue.day && clue.day !== day && !clue.approximate) return 0;
  if (clue.ordinal && clue.ordinal !== value.ordinal) {
    if (!Number.isFinite(day)) return 0;
    const occurrence =
      clue.ordinal === ordinalWeeks.length
        ? completeDate && day + 7 > new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
        : Math.ceil(day / 7) === clue.ordinal;
    if (!occurrence) return 0;
  }
  if (!clue.months.length || clue.months.includes(month)) {
    if (clue.region) return monthRegionStrength(clue.region, day, month, year, weekday);
    return Number.isFinite(month) || weekday !== undefined || Number.isFinite(year) ? 1 : 0;
  }
  return clue.approximate &&
    clue.months.some((m) => Math.min(Math.abs(m - month), 12 - Math.abs(m - month)) <= 1)
    ? 0.6
    : 0;
}

export function scoreSourceCalendar(clues, source) {
  if (!clues.length) return null;
  const compare = (value) => Math.max(...clues.map((clue) => dateStrength(clue, value)));
  const byPassage = source.exact.map((dates) => Math.max(0, ...dates.map(compare)));
  const evidence = Math.max(0, ...byPassage);
  const bounded = clues.every((clue) => !clue.approximate && (clue.window?.anchor?.year || clue.year));
  const born = compare(source.created),
    edited = compare(source.edited);
  return {
    strength: Math.max(evidence, 0.86 * born, 0.64 * edited),
    byPassage,
    excludes: bounded && !(evidence || born || edited),
  };
}
