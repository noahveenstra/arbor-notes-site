import { hasSignal, meterLevel } from "./dictation-signal.mjs";
import { formatDictation, grammarEdits, grammarLines, refineParagraphs } from "./dictation-format.mjs";
export { dictationBlocks, insertDictation, markersFor, moveMarkers, caretContext } from "./dictation-blocks.mjs";

const $ = id => document.getElementById(id);
const dialog = $("dictation-dialog");
const status = $("dictation-status");
const action = $("dictation-action");
const review = $("dictation-review");
const text = $("dictation-text");
const original = $("dictation-original");
const audio = $("dictation-audio");
const meter = $("dictation-level");
const elapsed = $("dictation-elapsed");
const maxSeconds = 600;
const style = $("dictation-style");
const confirm = $("dictation-confirm");
const grammar = $("dictation-grammar");
const fixes = $("dictation-fixes");
const refine = $("dictation-refine");
const detail = $("dictation-detail");
let session, request = 0;
try {
  confirm.checked = localStorage.getItem("arbor.web.dictation.review") === "true";
} catch { /* Private browsing can block preferences. */ }
confirm.onchange = () => {
  try { localStorage.setItem("arbor.web.dictation.review", String(confirm.checked)); } catch {}
};

function update(mode, message, button) {
  dialog.dataset.mode = mode;
  status.textContent = message;
  review.hidden = mode !== "review";
  $("dictation-options").hidden = !["recording", "review"].includes(mode);
  $("dictation-privacy").hidden = mode === "review";
  meter.hidden = mode !== "recording";
  action.hidden = !button;
  action.textContent = button || "";
  action.disabled = false;
  $("dictation-cancel").textContent = mode === "review" ? "Discard" : "Cancel";
}

function stopInput(run) {
  clearInterval(run.timer);
  run.stream?.getTracks().forEach(track => track.stop());
  run.stream = null;
  run.context?.close().catch(() => {});
  run.context = null;
}

export function discardDictation() {
  const run = session;
  if (!run) return;
  session = null;
  run.stopComparison?.();
  run.cancelCheck?.();
  fixes.replaceChildren();
  style.value = "auto";
  style.disabled = false;
  if (run.recorder?.state === "recording") run.recorder.stop();
  stopInput(run);
  clearTimeout(run.deadline);
  run.worker?.terminate();
  run.chunks.length = 0;
  if (run.url) URL.revokeObjectURL(run.url);
  audio.removeAttribute("href");
  audio.hidden = true;
  text.value = "";
  original.checked = false;
  elapsed.textContent = "";
  dialog.close();
}

function failModel(run) {
  if (run !== session) return;
  run.worker?.terminate();
  run.worker = null;
  clearTimeout(run.deadline);
  if (run.recorder?.state === "recording") {
    // Never discard audio because the model could not be downloaded.
    status.textContent = "Recording · Speech model unavailable. Stop to retry or save audio.";
    return;
  }
  if (run.blob) update("retry", "Transcription couldn’t finish. Check your connection or save the audio.", "Retry");
}

function prepare(run) {
  try {
    const worker = new Worker(new URL("./dictation-worker.mjs", import.meta.url), { type: "module" });
    run.worker = worker;
    run.ready = false;
    worker.onmessage = async ({ data }) => {
      if (run !== session || worker !== run.worker) return;
      if (data.type === "ready") {
        run.ready = true;
        if (run.blob) status.textContent = "Transcribing on this device…";
        return;
      }
      if (data.type !== "transcript") return failModel(run);
      clearTimeout(run.deadline);
      worker.terminate();
      run.worker = null;
      if (!data.text) {
        update("empty", "No speech detected. Try again closer to the microphone.", "Record again");
        return;
      }
      run.raw = data.text;
      run.style = style.value;
      const context = { ...run.destination.format, style: run.style };
      try { run.edited = await refineParagraphs(run.raw, context, run.destination.compare); }
      catch { run.edited = run.raw; run.style = "verbatim"; }
      if (session !== run) return;
      if (!run.edited.trim() || run.style === "concise" || confirm.checked || run.destination.validate(run.edited)) showReview(run);
      else commit(run, run.edited, run.style !== "verbatim");
    };
    worker.onerror = event => {
      event.preventDefault();
      if (run.worker === worker) failModel(run);
    };
    worker.postMessage({ type: "prepare" });
  } catch { failModel(run); }
}

async function transcribe(run) {
  if (!run.worker) prepare(run);
  if (!run.worker) return;
  update("processing", run.ready ? "Transcribing on this device…" : "Preparing the English speech model…", null);
  run.deadline = setTimeout(() => failModel(run), 180_000);
  const worker = run.worker;
  try {
    const decoder = new OfflineAudioContext(1, 1, 16000);
    const buffer = await decoder.decodeAudioData(await run.blob.arrayBuffer());
    if (session !== run || worker !== run.worker) return;
    const samples = buffer.getChannelData(0).slice();
    // Reject silence before recognition. Whisper can return plausible text on
    // empty audio. Require at least a few voiced 20 ms frames.
    if (!hasSignal(samples)) {
      clearTimeout(run.deadline);
      worker.terminate();
      run.worker = null;
      update("empty", "No speech detected. Check your microphone and try again.", "Record again");
      return;
    }
    clearTimeout(run.deadline);
    run.deadline = setTimeout(() => failModel(run), 180000 + Math.ceil(buffer.duration / 17) * 10000);
    worker.postMessage({ type: "transcribe", samples }, [samples.buffer]);
  } catch {
    if (session === run && worker === run.worker) failModel(run);
  }
}

function stop(run) {
  if (run !== session || run.recorder?.state !== "recording") return;
  update("processing", "Finishing recording…", null);
  run.recorder.stop();
  stopInput(run);
}

function showLevel(run) {
  const context = run.context;
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  context.createMediaStreamSource(run.stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const bars = Array.from(meter.children);
  const levels = bars.map(() => 0);
  const track = run.stream.getAudioTracks()[0];
  const start = performance.now();
  let firstSample, lastSample = start, previousLevel = 0;
  const device = track.label || "microphone";
  const clock = value => String(value).padStart(2, "0");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  run.timer = setInterval(() => {
    const now = performance.now();
    if (now - start >= maxSeconds * 1000) { stop(run); return; }
    analyser.getFloatTimeDomainData(samples);
    const rms = Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
    const muted = track.muted || !track.enabled;
    const receiving = !muted && context.state === "running" && rms > 0;
    if (receiving) {
      firstSample ??= now;
      lastSample = now;
    }
    // The recorder starts immediately to retain the first word. In WebKit
    // a live Bluetooth track can still deliver zeros for several seconds.
    const message = muted ? "Microphone muted"
      : now - lastSample >= 4000 ? "No input from " + device
      : firstSample === undefined ? "Starting microphone…"
      : "Listening";
    if (run.worker && status.textContent !== message) status.textContent = message;
    const seconds = Math.floor((now - (firstSample ?? now)) / 1000);
    const time = clock(Math.floor(seconds / 60)) + ":" + clock(seconds % 60);
    if (elapsed.textContent !== time) elapsed.textContent = time;
    if (reduced) return;
    const level = receiving ? meterLevel(rms) : 0;
    previousLevel = Math.max(level, previousLevel * .72);
    levels.shift();
    levels.push(previousLevel);
    bars.forEach((bar, index) => bar.style.height = (4 + levels[index] * 48) + "px");
  }, 80);
}

async function record(run) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia ||
      !window.MediaRecorder || !window.AudioContext || !window.OfflineAudioContext || !window.Worker) {
    update("unavailable", "Use a browser with microphone support over HTTPS or localhost.", null);
    return;
  }
  update("permission", "Waiting for microphone access…", null);
  try {
    run.context = new AudioContext();
    run.context.resume().catch(() => {});
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false }, video: false
    });
    if (session !== run) { stream.getTracks().forEach(track => track.stop()); return; }
    run.stream = stream;
    if (run.context.state !== "running") run.context.resume().catch(() => {});
    const recorder = run.recorder = new MediaRecorder(stream);
    recorder.ondataavailable = event => {
      if (session === run && event.data.size) run.chunks.push(event.data);
    };
    recorder.onstop = () => {
      if (session !== run) return;
      stopInput(run);
      run.blob = new Blob(run.chunks, { type: recorder.mimeType || run.chunks[0]?.type });
      run.chunks.length = 0;
      if (!run.blob.size) {
        update("empty", "No audio was recorded.", "Record again");
        return;
      }
      run.url = URL.createObjectURL(run.blob);
      audio.href = run.url;
      audio.download = "Arbor dictation." + (run.blob.type.includes("mp4") ? "m4a" : run.blob.type.includes("ogg") ? "ogg" : "webm");
      audio.hidden = false;
      void transcribe(run);
    };
    recorder.onerror = () => stopInput(run);
    stream.getAudioTracks()[0].onended = () => stop(run);
    recorder.start(1000);
    elapsed.textContent = "00:00";
    meter.replaceChildren(...Array.from({ length: 48 }, () => document.createElement("span")));
    update("recording", "Starting microphone…", "Stop");
    action.focus();
    showLevel(run);
    prepare(run);
  } catch (error) {
    if (session !== run) return;
    stopInput(run);
    const reason = error.name === "NotAllowedError" ? "Allow microphone access in browser settings and try again."
      : error.name === "NotFoundError" ? "No microphone found. Connect a microphone and try again."
      : "Couldn’t start recording. Check that your microphone is available.";
    update("permission-error", reason, "Try again");
  }
}

export function startDictation(destination) {
  if (session) return;
  session = { destination, chunks: [] };
  dialog.showModal();
  void record(session);
}

export function forget(kind) {
  const history = $(kind + "-dictation-history");
  history.replaceChildren();
  history.hidden = true;
}

function showReview(run) {
  session = run;
  if (!dialog.open) dialog.showModal();
  style.value = run.style;
  original.checked = false;
  text.value = run.edited;
  text.readOnly = false;
  update("review", run.edited ? "Review dictation" : "Thought cancelled", run.inserted ? "Update text" : run.destination.button);
  $("dictation-cancel").textContent = run.inserted ? "Close" : "Discard";
  const problem = run.destination.validate(run.edited);
  if (problem) status.textContent = problem;
  action.disabled = !!problem || !text.value.trim();
  refreshGrammar();
  comparisonControls(run);
  text.focus();
  text.setSelectionRange(0, 0);
}

// Audio exists only during the initial review. A second pass is opt-in and
// never replaces the open draft until the user explicitly chooses it.
function comparisonControls(run, message = "") {
  $("dictation-compare").hidden = !run.blob && !run.other;
  refine.disabled = original.checked;
  refine.textContent = run.stopComparison ? "Cancel comparison" :
    run.other ? (run.detailed ? "Show first version" : "Show second version") : "Try higher accuracy";
  detail.textContent = message || (run.other ? (run.detailed ? "Second version" : "First version") :
    "Slower · 251 MB on first use");
}

refine.addEventListener("click", async () => {
  const run = session;
  if (!run || (!run.blob && !run.other) || original.checked) return;
  if (run.stopComparison) {
    run.stopComparison();
    comparisonControls(run);
    return;
  }
  if (run.other) {
    const previous = { raw: run.raw, edited: text.value, modified: run.modified, style: run.style };
    Object.assign(run, run.other);
    run.other = previous;
    run.detailed = !run.detailed;
    style.disabled = !!run.modified;
    showReview(run);
    return;
  }
  let worker, deadline;
  const stop = () => {
    clearTimeout(deadline);
    worker?.terminate();
    run.stopComparison = null;
  };
  const finish = transcript => {
    if (run !== session || run.stopComparison !== stop) return;
    stop();
    if (!transcript?.trim()) return comparisonControls(run, "Unavailable · first version kept");
    if (transcript.trim() === run.raw.trim()) return comparisonControls(run, "Both transcripts match");
    let edited;
    try { edited = formatDictation(transcript, { ...run.destination.format, style: run.style }); }
    catch { return comparisonControls(run, "Unavailable · first version kept"); }
    run.other = { raw: transcript, edited, style: run.style, modified: false };
    comparisonControls(run, "Second version ready");
  };
  run.stopComparison = stop;
  comparisonControls(run, "Transcribing locally…");
  deadline = setTimeout(() => finish(null), 180000);
  try {
    const decoder = new OfflineAudioContext(1, 1, 16000);
    const buffer = await decoder.decodeAudioData(await run.blob.arrayBuffer());
    if (run !== session || run.stopComparison !== stop) return;
    // Allow for sequential decoder windows on long recordings.
    clearTimeout(deadline);
    deadline = setTimeout(() => finish(null), 180000 + Math.ceil(buffer.duration / 17) * 45000);
    const samples = buffer.getChannelData(0).slice();
    worker = new Worker(new URL("./dictation-worker.mjs", import.meta.url), { type: "module" });
    worker.onmessage = ({data}) => finish(data.type === "transcript" ? data.text : null);
    worker.onerror = event => { event.preventDefault(); finish(null); };
    worker.postMessage({ type: "transcribe", detailed: true, samples }, [samples.buffer]);
  } catch { finish(null); }
});

function commit(run, value, formatted) {
  const problem = run.destination.validate(value);
  if (problem) { status.textContent = problem; return; }
  const { destination, raw } = run;
  if (run.inserted && run.previous === value && run.formatted === formatted) {
    discardDictation();
    return;
  }
  const edited = original.checked ? run.edited : value;
  const selectedStyle = run.style;
  const alternative = run.other;
  const detailed = run.detailed;
  discardDictation();
  destination.insert(value, formatted);
  const history = $(destination.kind + "-dictation-history");
  const edit = document.createElement("button");
  edit.type = "button";
  const suggestions = formatted && destination.format.grammar ? grammarEdits(value, destination.format.terms) : [];
  edit.textContent = suggestions.length ? "Review grammar" : "Review dictation";
  edit.onclick = () => {
    if (!session) showReview({ destination, raw, edited, style: selectedStyle, chunks: [],
      inserted: true, previous: value, formatted, other: alternative, detailed });
  };
  const undo = document.createElement("button");
  undo.type = "button";
  undo.textContent = "Undo dictation";
  undo.onclick = () => {
    if (destination.validate("")) {
      undo.disabled = true;
      undo.textContent = "Note changed";
      return;
    }
    destination.insert("", false);
    forget(destination.kind);
  };
  history.replaceChildren(edit, undo);
  history.hidden = false;
}

// All changes to grammar are explicit choices, applied only to the exact
// transcript revision that was checked. Never pass the surrounding note to a model.
function offerFix(source, from, to, replacement) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = source.slice(from, to) + " → " + replacement;
  button.onclick = () => {
    if (text.value !== source || original.checked) return;
    text.setRangeText(replacement, from, to, "end");
    text.dispatchEvent(new Event("input"));
    text.focus();
  };
  fixes.append(button);
}

function refreshGrammar() {
  const run = session;
  run.cancelCheck?.();
  fixes.replaceChildren();
  grammar.hidden = original.checked || !text.value.trim() || style.value === "verbatim";
  grammar.disabled = false;
  grammar.textContent = "Check grammar";
  if (grammar.hidden || !run.destination.format.grammar) return;
  const source = text.value;
  const edits = grammarEdits(source, run.destination.format.terms).sort((a,b) => a.from - b.from);
  if (edits.length > 1 && edits.every((edit, i) => !i || edit.from >= edits[i-1].to)) {
    const all = document.createElement("button");
    all.type = "button";
    all.textContent = "Apply " + edits.length + " grammar fixes";
    all.onclick = () => {
      if (session !== run || original.checked || text.value !== source) return;
      for (const edit of edits.slice().reverse()) text.setRangeText(edit.replacement, edit.from, edit.to, "end");
      text.dispatchEvent(new Event("input"));
      text.focus();
    };
    fixes.append(all);
  }
  for (const { from, to, replacement } of edits) {
    offerFix(source, from, to, replacement);
  }
}

grammar.addEventListener("click", () => {
  const run = session, source = text.value;
  const local = run.destination.format.grammar ? grammarEdits(source, run.destination.format.terms) : [];
  const worker = run.destination.proofreader();
  if (!worker) { grammar.textContent = "Check unavailable"; return; }
  const lines = grammarLines(source).filter(([line]) => !/^(?:[-*] |\d+\.)/u.test(line));
  const end = label => {
    run.cancelCheck?.();
    if (session === run) { grammar.textContent = label; grammar.disabled = false; }
  };
  let timer, index = 0, id, checked = 0, count = 0;
  const next = () => {
    if (index === lines.length) {
      end(!checked ? "No prose checked" : count || local.length ? "Check again" : "No fixes found");
      return;
    }
    id = --request;
    const line = lines[index];
    const protectedTerms = run.destination.format.terms.filter(term => line[0].includes(term)).slice(0, 100);
    timer = setTimeout(() => end("Check timed out"), 60000);
    worker.postMessage({ type: "suggestion-review", method: "suggestSentences", requestId: id,
      payload: { paragraph: line[0], start: line.index, contextBefore: "", contextAfter: "", protectedTerms } });
  };
  function receive({ data }) {
    if (data?.requestId !== id || data.type !== "suggestion-review-result") return;
    clearTimeout(timer);
    if (session !== run || text.value !== source) return end("Check grammar");
    if (data.result?.status !== "unavailable") checked++;
    for (const s of data.result?.suggestions || []) {
      if (!s.replacement || source.slice(s.start, s.end) !== s.original) continue;
      if (local.some(edit => edit.from >= s.start && edit.to <= s.end &&
          source.slice(s.start, edit.from) + edit.replacement + source.slice(edit.to, s.end) === s.replacement)) continue;
      offerFix(source, s.start, s.end, s.replacement);
      count++;
    }
    index++;
    next();
  }
  run.cancelCheck = () => {
    clearTimeout(timer);
    worker.removeEventListener("message", receive);
    run.cancelCheck = null;
  };
  worker.addEventListener("message", receive);
  grammar.disabled = true;
  grammar.textContent = "Checking locally…";
  next();
});

style.addEventListener("change", () => {
  if (review.hidden) return;
  session.style = style.value;
  session.edited = formatDictation(session.raw, { ...session.destination.format, style: style.value });
  showReview(session);
});

original.addEventListener("change", () => {
  if (original.checked) session.edited = text.value;
  text.readOnly = original.checked;
  text.value = original.checked ? session.raw : session.edited;
  style.disabled = original.checked || session.modified;
  refine.disabled = original.checked;
  action.disabled = !text.value.trim() || !!session.destination.validate(text.value);
  refreshGrammar();
});
text.addEventListener("input", () => {
  session.modified = true;
  style.disabled = true;
  action.disabled = !text.value.trim() || !!session.destination.validate(text.value);
  refreshGrammar();
});
action.addEventListener("click", () => {
  const run = session;
  if (!run) return;
  switch (dialog.dataset.mode) {
    case "recording": return stop(run);
    case "retry": return void transcribe(run);
    case "permission-error": return void record(run);
    case "empty": {
      const destination = run.destination;
      discardDictation();
      return startDictation(destination);
    }
    case "review": {
      commit(run, text.value, !original.checked && style.value !== "verbatim");
    }
  }
});
$("dictation-cancel").addEventListener("click", discardDictation);
dialog.addEventListener("cancel", event => {
  event.preventDefault();
  if (dialog.dataset.mode === "recording") stop(session);
  else if (dialog.dataset.mode === "review") $("dictation-cancel").focus();
  else if (dialog.dataset.mode !== "processing") discardDictation();
});
window.addEventListener("pagehide", () => {
  discardDictation();
  forget("capture");
  forget("editor");
});
