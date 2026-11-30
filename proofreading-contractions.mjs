import * as shared from "./contractions.js";

const contractions = shared.default || globalThis.ArborContractions;

function contractionSpans(text, protectedRanges = []) {
  return contractions.suggestions(String(text || "")).filter(({ start, end }) =>
    !protectedRanges.some(range => start < range.end && range.start < end)
  ).map(({ start, end, replacement }) => ({
    start, end, replacement, kind: "grammar", message: "Missing apostrophe", transformClass: "contraction"
  }));
}

function isUnambiguousContraction(word) {
  return contractions.isUnambiguous(word);
}

export { contractionSpans, isUnambiguousContraction };
