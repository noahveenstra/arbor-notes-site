// Quick Capture shares the editor's local checkers. Suggestions are a separate
// paint layer so neither a mark nor a pending correction can enter the draft.
(function () {
  "use strict";

  window.ArborCaptureWriting = function ({ preferences, personalWords, suppressed, spellingWorker,
      sentenceWorker, sentenceOptions, selectingFolder }) {
    const dialog = document.getElementById("capture-dialog");
    const input = document.getElementById("capture-input");
    const marks = document.getElementById("capture-marks");
    const review = document.getElementById("capture-review");
    const panel = document.getElementById("capture-corrections");
    let generation = 0, pending, timer, composing = false, applying = false;
    const ignored = new Set();
    let issues = [];

    // WebKit may undo the entire typing burst with an inserted correction.
    // Keep each correction separate from the typing before and after it.
    const past = [], future = [];
    let before, hasCorrections = false;
    function snapshot() {
      return { text: input.value, start: input.selectionStart, end: input.selectionEnd };
    }

    function record(from, kind) {
      if (!from || from.text === input.value) return;
      const last = past.at(-1);
      if (kind === "insertText" && last?.kind === kind && last.after.text === from.text &&
          from.start === from.end && last.after.end === from.start && !future.length) {
        last.after = snapshot();
      } else {
        past.push({ before: from, after: snapshot(), kind });
        if (past.length > 100) past.shift();
      }
      future.length = 0;
      if (kind === "correction") hasCorrections = true;
    }

    function history(event, redo) {
      if (!hasCorrections || input.readOnly || composing || !event.cancelable) return;
      const source = redo ? future : past;
      const change = source.at(-1);
      if (!change || (redo ? change.before : change.after).text !== input.value) return;
      event.preventDefault();
      event.stopPropagation();
      (redo ? past : future).push(source.pop());
      const next = redo ? change.after : change.before;
      input.setRangeText(next.text, 0, input.value.length, "end");
      input.setSelectionRange(next.start, next.end);
      input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: redo ? "historyRedo" : "historyUndo" }));
    }

    input.addEventListener("keydown", event => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.key.toLowerCase() === "z") history(event, event.shiftKey);
      else if (event.ctrlKey && event.key.toLowerCase() === "y") history(event, true);
    });
    input.addEventListener("beforeinput", event => {
      if (event.inputType === "historyUndo" || event.inputType === "historyRedo") {
        history(event, event.inputType === "historyRedo");
      } else before = snapshot();
    });

    function dismiss() {
      panel.hidden = true;
      panel.replaceChildren();
      review.setAttribute("aria-expanded", "false");
    }

    function reset() {
      clearTimeout(timer);
      generation++;
      pending = null;
      issues = [];
      dismiss();
      review.hidden = true;
      marks.replaceChildren();
    }

    function stop() {
      reset();
      ignored.clear();
      past.length = future.length = 0;
      hasCorrections = false;
      before = null;
      composing = false;
    }

    function current(check) {
      return check && check === pending && dialog.open && !composing && !input.readOnly &&
        !selectingFolder() && input.value === check.text;
    }

    function replace(check, start, end, replacement, automatic) {
      if (!current(check) || check.text.length - (end - start) + replacement.length > input.maxLength) return;
      const anchor = input.selectionStart, focus = input.selectionEnd;
      if (automatic && (document.activeElement !== input || anchor !== focus || anchor !== check.caret)) return;
      const shift = replacement.length - (end - start);
      const remap = pos => pos < start ? pos : pos <= end ? start + replacement.length : pos + shift;
      const scroll = input.scrollTop;
      input.focus({ preventScroll: true });
      const previous = snapshot();
      input.setRangeText(replacement, start, end, "end");
      input.setSelectionRange(remap(anchor), remap(focus));
      record(previous, "correction");
      applying = true;
      try {
        input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertReplacementText" }));
      } finally {
        applying = false;
      }
      input.scrollTop = scroll;
      syncScroll();
      return true;
    }

    function open(index, keyboard) {
      const check = pending, item = issues[index];
      if (!item || !current(check)) return;
      panel.replaceChildren();
      const title = document.createElement("span");
      title.textContent = item.message || "Writing suggestion";
      panel.appendChild(title);
      function button(label, action, description) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        if (description) button.setAttribute("aria-label", description);
        button.addEventListener("click", action);
        panel.appendChild(button);
      }
      for (const option of item.options) {
        const duplicate = option.action === "remove-duplicate";
        const start = duplicate ? check.text.slice(0, item.start).replace(/[ \t]+$/, "").length : item.start;
        const change = duplicate ? "" : option.replacement ?? option.label;
        const label = item.start === item.end ? option.label : item.word + " → " + (change || "Delete");
        button(label, () => replace(check, start, item.end, change, false),
          change && item.word ? "Replace “" + item.word + "” with “" + change + "”" : label);
      }
      if (issues.length > 1) button("Next", () => open((index + 1) % issues.length, true));
      button("Ignore", () => {
        if (!current(check)) return;
        ignored.add(item.key);
        dismiss();
        paint(check);
        input.focus({ preventScroll: true });
      });
      panel.hidden = false;
      review.setAttribute("aria-expanded", "true");
      if (keyboard) panel.querySelector("button").focus({ preventScroll: true });
    }

    function syncScroll() { marks.scrollTop = input.scrollTop; }

    function paint(check) {
      if (!current(check) || !panel.hidden) return;
      const words = personalWords();
      issues = [];
      const candidates = check.basic.concat(...check.sentences.map(item => item.issues));
      for (const item of candidates) {
        if (!item.options?.length || item.start < 0 || item.end > check.text.length ||
            check.text.slice(item.start, item.end) !== item.word || suppressed(item, check.text, words)) continue;
        if (item.kind === "capitalization" && !preferences().checkSentenceCapitalization) continue;
        if (issues.some(other => item.start < other.end && item.end > other.start ||
            item.start === other.start && item.end === other.end)) continue;
        item.key = JSON.stringify([item.start, item.end, item.word, item.kind]);
        if (!ignored.has(item.key)) issues.push(item);
      }
      issues.sort((a, b) => a.start - b.start);
      review.hidden = !issues.length;
      review.textContent = issues.length + (issues.length === 1 ? " suggestion" : " suggestions");
      marks.replaceChildren();
      if (!issues.length) return;
      let cursor = 0;
      for (const item of issues) {
        marks.append(check.text.slice(cursor, item.start));
        const mark = document.createElement("span");
        mark.dataset.kind = item.kind;
        if (item.start === item.end) mark.className = "capture-insertion";
        mark.textContent = item.word;
        marks.appendChild(mark);
        cursor = item.end;
      }
      marks.append(check.text.slice(cursor) + "\u200b");
      syncScroll();
    }

    function spellingResult(result) {
      const check = pending;
      if (!current(check) || result.requestId !== check.id || result.type !== "result") return;
      const fix = result.autocorrection;
      if (fix && check.trigger && preferences().autoCorrectHighConfidence &&
          fix.original === check.trigger.word && replace(check, check.trigger.start,
            check.trigger.start + fix.original.length, fix.replacement, true)) return;
      check.basic = result.results.flatMap((items, i) => items.map(item => ({
        ...item, start: item.start + check.offsets[i], end: item.end + check.offsets[i]
      })));
      paint(check);
    }

    function sentenceResult(message) {
      const check = pending;
      if (!current(check) || message.requestId !== check.id || !preferences().checkGrammarSuggestions) return;
      const sentence = check.sentences.find(item => item.key === message.key);
      if (!sentence || sentence.text !== message.text || sentence.final) return;
      sentence.final = message.type === "cascade-final";
      sentence.issues = [];
      for (const span of message.spans || []) {
        if (span.detectOnly || typeof span.replacement !== "string" || span.start < 0 ||
            span.end < span.start || span.end > sentence.text.length) continue;
        const word = sentence.text.slice(span.start, span.end);
        if (word === span.replacement) continue;
        const label = !word ? (span.replacement.trim() ? "Insert “" + span.replacement.trim() + "”" : "Insert space")
          : span.replacement || "Delete";
        sentence.issues.push({ ...span, word, kind: span.kind || "grammar",
          start: sentence.start + span.start, end: sentence.start + span.end,
          options: [{ label, replacement: span.replacement }] });
      }
      paint(check);
    }

    function schedule(event) {
      if (event && !applying && !event.inputType?.startsWith("history")) record(before, event.inputType);
      before = null;
      reset();
      if (composing || event?.isComposing || !dialog.open || input.readOnly || selectingFolder() || !input.value.trim()) return;
      const check = pending = { id: generation, text: input.value, caret: input.selectionStart, basic: [], sentences: [], offsets: [] };
      const prefs = preferences();
      if (!applying && event?.inputType === "insertText" && /^[\p{White_Space}\p{P}]$/u.test(event.data || "") &&
          !/['’/]/u.test(event.data) && check.caret === input.selectionEnd && !/^[ \t\p{P}]/u.test(check.text.slice(check.caret))) {
        const left = check.text.slice(0, check.caret);
        const match = left.match(/([\p{L}]+(?:['’][\p{L}]+)*)[\p{White_Space}\p{P}]$/u);
        if (match) {
          const before = left.slice(0, match.index);
          if (window.ArborAutocorrect.safeTypingPrefix(before)) {
            const word = match[1];
            const fix = window.ArborAutocorrect.typingCorrection(word, before, {
              capitalization: prefs.checkSentenceCapitalization, spelling: prefs.autoCorrectHighConfidence, personalWords: personalWords()
            });
            if (fix) {
              queueMicrotask(() => replace(check, match.index, match.index + word.length, fix.replacement, true));
            } else if (prefs.autoCorrectHighConfidence) check.trigger = { word, before, start: match.index };
          }
        }
      }
      timer = setTimeout(() => {
        if (!current(check)) return;
        const blocks = check.text.split("\n");
        let offset = 0;
        for (const line of blocks) { check.offsets.push(offset); offset += line.length + 1; }
        const { checkGrammarSuggestions, checkSentenceCapitalization } = preferences();
        spellingWorker()?.postMessage({ type: "check", recordName: "quick-capture", requestId: check.id, blocks,
          checkGrammarSuggestions, checkSentenceCapitalization, autocorrect: check.trigger, personalWords: personalWords() });
        const schedule = window.ArborProofreadingSchedule;
        const worker = checkGrammarSuggestions && schedule && sentenceWorker();
        if (!worker) return;
        const options = sentenceOptions();
        blocks.forEach((line, i) => {
          for (const sentence of schedule.dueSentences(line, null, "idle")) {
            const key = "capture:" + check.sentences.length;
            check.sentences.push({ key, start: check.offsets[i] + sentence.start, text: sentence.text, issues: [] });
            worker.postMessage({ ...options, type: "check-sentence", key, requestId: check.id, text: sentence.text,
              contextBefore: schedule.contextBeforeSentence(line, sentence.start, sentence.text) });
          }
        });
      }, 420);
    }

    review.addEventListener("click", () => panel.hidden ? open(0, true) : dismiss());
    input.addEventListener("scroll", syncScroll);
    input.addEventListener("click", () => {
      const index = issues.findIndex(item => input.selectionStart >= item.start && input.selectionStart <= item.end);
      if (index >= 0) open(index, false);
      else dismiss();
    });
    input.addEventListener("compositionstart", () => { composing = true; reset(); });
    input.addEventListener("compositionend", () => { composing = false; schedule(); });
    dialog.addEventListener("keydown", event => {
      if (event.key === "Escape" && !panel.hidden && !event.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        dismiss();
        input.focus({ preventScroll: true });
      }
    }, true);
    return { schedule, stop, pause: reset, dismiss, spellingResult, sentenceResult };
  };
})();
