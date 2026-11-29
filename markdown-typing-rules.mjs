export function matchPrefix(line, rules) {
  if (typeof line !== "string" || /[\r\n]/.test(line)) return null;
  const indentation = /^[ \t]*/.exec(line)[0];
  const text = line.slice(indentation.length);
  for (const rule of rules) {
    if (!rule.enabled || rule.form === "pair") continue;
    if (rule.form === "number") {
      const suffix = rule.trigger.slice(3);
      if (!suffix || !text.endsWith(suffix)) continue;
      const digits = text.slice(0, -suffix.length);
      if (/^[0-9]+$/.test(digits)) return { id: rule.id, indentation, marker: rule.canonical.slice(3), digits };
    } else {
      const task = rule.id === "checkOpen" || rule.id === "checkDone";
      const bullet = task && /^([-*+]) +/.exec(text);
      const candidate = bullet ? text.slice(bullet[0].length) : text;
      if (candidate === rule.trigger || (rule.id === "checkDone" && rule.trigger === "[x]" && candidate === "[X]")) {
        return { id: rule.id, indentation, marker: bullet ? bullet[1] : rule.canonical, digits: "" };
      }
    }
  }
  return null;
}

function isEscaped(source, index) {
  let start = index;
  while (start > 0 && source[start - 1] === "\\") start--;
  return (index - start) % 2 !== 0;
}

export function matchPair(source, end, typed, rules) {
  const before = source.slice(0, end);
  const runStart = end - typed.length;
  if (!before.endsWith(typed)) return null;
  for (const { id, enabled, form, trigger } of rules) {
    if (!enabled || form !== "pair" || !typed.endsWith(trigger)) continue;
    const close = end - trigger.length;
    const start = before.lastIndexOf(trigger, close - trigger.length - 1);
    if (start < runStart || start < 0 || isEscaped(source, start) || isEscaped(source, close)) continue;
    // A single asterisk must not consume half of the bold delimiter.
    if (trigger === "*" && (source[start - 1] === "*" || source[start + 1] === "*" || source[end] === "*")) continue;
    if (/[\p{L}\p{M}\p{N}_]$/u.test(source.slice(0, start))) continue;
    const content = source.slice(start + trigger.length, close);
    if (!content || content.trim() !== content || content.includes(trigger) ||
        /[\r\n]/.test(content) || /^(?:\t| {4})/.test(source)) continue;
    if (id === "code" ? content.includes("`") : /[<>\\`*~\[\]]/u.test(content)) continue;
    // Preserve source being typed as code, a link destination, or raw markup.
    const preceding = source.slice(0, start);
    if ((preceding.match(/`/g) || []).length % 2 || /(?:<[^>]*|\[[^\]]*|\]\([^)]*)$/.test(preceding)) continue;
    return { id, start, content };
  }
  return null;
}
