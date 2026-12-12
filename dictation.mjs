import { hasSignal, meterLevel } from "./dictation-signal.mjs";
import { refineParagraphs } from "./dictation-format.mjs";
export { dictationBlocks, insertDictation, markersFor, moveMarkers, caretContext } from "./dictation-blocks.mjs";

const $ = id => document.getElementById(id);
const dialog = $("dictation-dialog");
const status = $("dictation-status");
const action = $("dictation-action");
const accuracy = $("dictation-accuracy");
const audio = $("dictation-audio");
const meter = $("dictation-level");
const elapsed = $("dictation-elapsed");
const maxSeconds = 600;
const style = $("dictation-style");
let session;
accuracy.onchange = () => {
  const run = session;
  if (run?.recorder?.state !== "recording") return;
  run.worker?.terminate();
  run.detailed = accuracy.checked;
  prepare(run);
};

function update(mode, message, button) {
  dialog.dataset.mode = mode;
  status.textContent = message;
  $("dictation-options").hidden = mode !== "recording";
  meter.hidden = mode !== "recording";
  action.hidden = !button;
  action.textContent = button || "";
  action.disabled = false;
  $("dictation-cancel").textContent = mode === "changed" ? "Close" : "Cancel";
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
  accuracy.checked = false;
  style.value = "auto";
  if (run.recorder?.state === "recording") run.recorder.stop();
  stopInput(run);
  clearTimeout(run.deadline);
  run.worker?.terminate();
  run.chunks.length = 0;
  if (run.url) URL.revokeObjectURL(run.url);
  audio.removeAttribute("href");
  audio.hidden = true;
  if (run.transcriptURL) URL.revokeObjectURL(run.transcriptURL);
  $("dictation-recover").hidden = true;
  $("dictation-recover").removeAttribute("href");
  elapsed.textContent = "";
  dialog.close();
}

function failModel(run) {
  if (run !== session) return;
  run.worker?.terminate();
  run.worker = null;
  clearTimeout(run.deadline);
  if (run.detailed) {
    run.detailed = false;
    accuracy.checked = false;
    if (run.blob) void transcribe(run);
    else prepare(run);
    return;
  }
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
      if (!run.edited.trim()) {
        update("empty", "Thought cancelled", "Record again");
        return;
      }
      const problem = run.destination.validate(run.edited);
      if (problem) {
        // Never write into a changed destination. Keep the result recoverable.
        const link = $("dictation-recover");
        link.href = run.transcriptURL = URL.createObjectURL(new Blob([run.edited], { type: "text/plain" }));
        link.hidden = false;
        update("changed", problem, null);
        return;
      }
      discardDictation();
      run.destination.insert(run.edited, run.style !== "verbatim");
    };
    worker.onerror = event => {
      event.preventDefault();
      if (run.worker === worker) failModel(run);
    };
    worker.postMessage({ type: "prepare", detailed: !!run.detailed });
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
    run.deadline = setTimeout(() => failModel(run), 180000 + Math.ceil(buffer.duration / 17) * (run.detailed ? 45000 : 10000));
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
  }
});
$("dictation-cancel").addEventListener("click", discardDictation);
dialog.addEventListener("cancel", event => {
  event.preventDefault();
  if (dialog.dataset.mode === "recording") stop(session);
  else if (dialog.dataset.mode !== "processing") discardDictation();
});
window.addEventListener("pagehide", () => {
  discardDictation();
});
