"use strict";

importScripts("./autocorrect.js?v=arb-109-context-autocorrect-20261123-a", "./proofreading.js?v=arb-219-capital-hint-20261128-a", "./vendor/spellcheck/nspell.js");

const standardDictionary = { prefix: "./vendor/spellcheck/en", request: null, retryAfter: 0 };
const expandedDictionary = {
  prefix: "./vendor/spellcheck/esdb-2026.02.25/en_US-large",
  request: null,
  retryAfter: 0
};

function loadSpeller(dictionary) {
  if (Date.now() < dictionary.retryAfter) return Promise.resolve(null);
  if (!dictionary.request) {
    dictionary.request = Promise.all([".aff", ".dic"].map(async function (extension) {
      const response = await fetch(dictionary.prefix + extension);
      if (!response.ok) throw new Error("Could not load the local English dictionary.");
      return response.text();
    })).then(function (files) {
      return self.nspell(files[0], files[1]);
    }).catch(function () {
      // The standard pack may already be cached when an update opens offline.
      dictionary.request = null;
      dictionary.retryAfter = Date.now() + 5000;
      return null;
    });
  }
  return dictionary.request;
}

async function loadDictionary() {
  const [standard, expanded] = await Promise.all([loadSpeller(standardDictionary), loadSpeller(expandedDictionary)]);
  if (!standard && !expanded) throw new Error("Could not load the local English dictionary.");
  const correct = function (word) {
    return Boolean(standard?.correct(word) || expanded?.correct(word));
  };
  const checker = {
    correct: correct,
    suggest: function (word) {
      const common = standard ? standard.suggest(word) : [];
      // Frequent spellings keep their existing priority in the four visible choices.
      if (common.length >= 4 || !expanded) return common;
      return [...new Set(common.concat(expanded.suggest(word)))];
    }
  };
  return {
    checker: checker,
    automaticChecker: standard ? { correct: correct, suggest: standard.suggest.bind(standard) } : null
  };
}

self.onmessage = async function (event) {
  const request = event.data || {};
  if (request.type === "warm") {
    try { await loadDictionary(); }
    catch (error) { console.warn("Local spelling dictionary could not warm.", error); }
    return;
  }
  if (request.type !== "check" || !Number.isInteger(request.requestId) || !Array.isArray(request.blocks)) return;
  try {
    const { checker, automaticChecker } = await loadDictionary();
    const results = request.blocks.map(function (block, index) {
      return self.ArborProofreading.scan(String(block || ""), checker, {
        checkGrammarSuggestions: request.checkGrammarSuggestions !== false,
        checkSentenceCapitalization: request.checkSentenceCapitalization === true,
        continuesSentence: Boolean(request.spellingContinuations && request.spellingContinuations[index])
      });
    });
    const autocorrection = request.autocorrect && automaticChecker
      ? self.ArborAutocorrect.highConfidenceCorrection(request.autocorrect.word, request.autocorrect.before, automaticChecker, request.personalWords)
      : null;
    self.postMessage({ type: "result", requestId: request.requestId, recordName: request.recordName, results: results, autocorrection: autocorrection });
  } catch (error) {
    self.postMessage({ type: "error", requestId: request.requestId, recordName: request.recordName, message: String(error && error.message || error) });
  }
};
