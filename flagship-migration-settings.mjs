const bound = new WeakMap();
const categories = [
  ["eligible", "Ready to copy"], ["verified", "Verified existing copies"], ["complete", "Already complete"],
  ["possible", "Possible matches · review"], ["conflicts", "Conflicts · review"],
  ["unsupported", "Unsupported · review"], ["skipped", "Skipped"], ["incomplete", "Interrupted · resume or review"]
];

function safeMessage(error) {
  const code = error?.code;
  if (code === "OFFLINE") return "You are offline. The current note remains available; reconnect and retry.";
  if (code === "THROTTLED" || code === "REQUEST_RATE_LIMITED" || code === "RATE_LIMITED") return "iCloud is limiting requests. The migration paused safely; retry after the shared iCloud cooldown.";
  if (code === "ACCOUNT_CHANGED") return "The Apple Account changed. No further notes were processed.";
  if (code === "SOURCE_CHANGED") return "A legacy note changed after the scan. It was left in place for review.";
  if (code === "COUNTERPART_CONFLICT") return "A Flagship note changed or conflicts with this copy. Both versions were left available.";
  if (code === "MISSING_ASSETS" || code === "NEEDS_REVIEW") return "This note needs review. Its legacy original was left unchanged.";
  if (code === "MIGRATION_BLOCKED") return "Migration remains disabled until the owner and supported-client checks are verified.";
  if (code === "CHECKPOINT_CONFLICT" || code === "CHECKPOINT_UNVERIFIED") return "Another browser changed migration progress. Run a fresh scan before continuing.";
  return "The migration paused safely. The original note remains recoverable; run a fresh scan before retrying.";
}

function labelFor(row) {
  return row.source?.title || "Untitled";
}

export function bindFlagshipMigrationSettings({ root, scan, migrate, recover, onRefresh, compatibilityVerified = false, sessionKey = "" }) {
  if (!root) throw new TypeError("A Settings Library panel is required.");
  const previousBinding = bound.get(root);
  if (previousBinding?.sessionKey === sessionKey) return previousBinding.controller;
  previousBinding?.events.abort();
  const events = new AbortController();
  const listen = (target, type, handler) => target.addEventListener(type, handler, { signal: events.signal });
  const $ = selector => root.querySelector(selector);
  const scanButton = $("#flagship-migration-scan");
  const oneButton = $("#flagship-migration-one");
  const batchButton = $("#flagship-migration-batch");
  const pauseButton = $("#flagship-migration-pause");
  const retryButton = $("#flagship-migration-retry");
  const status = $("#flagship-migration-status");
  const results = $("#flagship-migration-results");
  const picker = $("#flagship-migration-note");
  const dialog = document.getElementById("flagship-migration-confirm");
  const dialogTitle = document.getElementById("flagship-migration-confirm-title");
  const dialogCopy = document.getElementById("flagship-migration-confirm-copy");
  const dialogContinue = document.getElementById("flagship-migration-confirm-continue");
  const dialogCancel = document.getElementById("flagship-migration-confirm-cancel");
  if (![scanButton, oneButton, batchButton, pauseButton, retryButton, status, results, picker, dialog,
    dialogTitle, dialogCopy, dialogContinue, dialogCancel].every(Boolean)) throw new Error("The Settings Library controls are incomplete.");

  let latest = null;
  let running = false;
  let paused = false;
  let pendingAction = null;
  let recoveryCandidate = null;

  function setRunning(value) {
    running = value;
    scanButton.disabled = value;
    oneButton.disabled = value || !latest || !picker.value;
    batchButton.disabled = value || !latest || !candidatesFor(latest).length;
    pauseButton.hidden = !value;
    pauseButton.textContent = paused ? "Resume after this note" : "Pause after this note";
  }

  function candidatesFor(result) {
    return [...(result?.eligible || []), ...(result?.verified || []),
      ...(result?.incomplete || []).map(row => row.candidate).filter(Boolean)];
  }

  function render(result) {
    latest = result;
    const candidates = candidatesFor(result);
    const previous = picker.value;
    picker.replaceChildren(new Option("Choose a note", ""));
    for (const candidate of candidates) {
      const suffix = candidate.status === "verified" ? " · existing copy verified" :
        candidate.status === "resume" ? " · resume interrupted conversion" : "";
      picker.add(new Option(labelFor(candidate) + suffix, candidate.source.recordName));
    }
    if (candidates.some(row => row.source.recordName === previous)) picker.value = previous;
    oneButton.disabled = running || !picker.value;
    batchButton.disabled = running || !candidates.length;
    results.replaceChildren();
    for (const [key, label] of categories) {
      const rows = result[key] || [];
      const section = document.createElement("section");
      section.className = "flagship-migration-category";
      const heading = document.createElement("h4");
      heading.textContent = label + " · " + rows.length;
      section.append(heading);
      if (rows.length) {
        const list = document.createElement("ul");
        for (const row of rows) {
          const item = document.createElement("li");
          const name = document.createElement("span");
          name.textContent = labelFor(row);
          item.append(name);
          if (key === "conflicts" && row.receipt?.phase === "complete" && row.source.archived && recover) {
            const action = document.createElement("button");
            action.type = "button";
            action.className = "settings-row-action";
            action.textContent = "Restore legacy copy…";
            listen(action, "click", () => confirmRecovery(row));
            item.append(action);
          }
          if (key === "incomplete" && row.candidate) {
            const action = document.createElement("button");
            action.type = "button";
            action.className = "settings-row-action";
            action.textContent = "Resume…";
            listen(action, "click", () => confirmAction({ kind: "one", candidates: [row.candidate] },
              "Resume this conversion?",
              "Arbor will recheck both current records and saved progress. It will reuse the deterministic Flagship copy, create no extra copy, and archive the original only if its scanned contents are unchanged."));
            item.append(action);
          }
          list.append(item);
        }
        section.append(list);
      }
      results.append(section);
    }
    status.textContent = "Read-only scan complete. " + candidates.length + " notes can be converted after compatibility checks.";
    setRunning(false);
  }

  async function runScan() {
    if (running) return;
    setRunning(true);
    status.textContent = "Scanning note metadata and verifying existing copies. No notes or progress records will be changed.";
    try {
      render(await scan());
    } catch (error) {
      latest = null;
      results.replaceChildren();
      status.textContent = safeMessage(error);
      setRunning(false);
    }
  }

  function confirmAction(action, title, copy) {
    pendingAction = action;
    dialogTitle.textContent = title;
    dialogCopy.textContent = copy;
    dialog.showModal();
    dialogContinue.focus();
  }

  function confirmRecovery(candidate) {
    recoveryCandidate = candidate;
    confirmAction({ kind: "recover", candidate }, "Restore the legacy original?",
      "Arbor will move the archived original back into the active library and keep the current Flagship note unchanged. You may see both versions. Review the current Flagship note before continuing.");
  }

  async function runCandidates(candidates) {
    if (running || !candidates.length) return;
    paused = false;
    setRunning(true);
    let completed = 0;
    for (const candidate of candidates) {
      if (paused) break;
      status.textContent = "Converting " + (completed + 1) + " of " + candidates.length + ": " + labelFor(candidate);
      try {
        await migrate(candidate);
        completed += 1;
      } catch (error) {
        status.textContent = safeMessage(error);
        setRunning(false);
        if (onRefresh) await onRefresh();
        return;
      }
    }
    setRunning(false);
    if (paused) status.textContent = "Paused after " + completed + " of " + candidates.length + ". Your verified progress is saved; run a new scan to resume.";
    else status.textContent = "Finished " + completed + (completed === 1 ? " note. " : " notes. ") + "The originals remain in Archive.";
    if (onRefresh) await onRefresh();
    await runScan();
  }

  listen(scanButton, "click", runScan);
  listen(retryButton, "click", runScan);
  listen(picker, "change", () => { oneButton.disabled = running || !picker.value; });
  listen(oneButton, "click", () => {
    const candidate = candidatesFor(latest).find(row => row.source.recordName === picker.value);
    if (candidate) confirmAction({ kind: "one", candidates: [candidate] }, "Convert one note?",
      "Arbor will create or reuse a verified Flagship copy, independently read it back, then move the unchanged legacy original to Archive.");
  });
  listen(batchButton, "click", () => {
    const candidates = candidatesFor(latest);
    if (candidates.length) confirmAction({ kind: "batch", candidates }, "Convert all eligible notes?",
      "Arbor will process " + candidates.length + " eligible or safely resumable notes from this scan, one at a time. Notes excluded for conflicts, unsupported content, or unverified attachment bytes stay untouched. Each active original moves to Archive only after its Flagship copy is verified. Check a converted note on iPhone before continuing with the batch. You can pause after the current note.");
  });
  listen(pauseButton, "click", () => { paused = !paused; pauseButton.textContent = paused ? "Resume after this note" : "Pause after this note"; });
  listen(dialogCancel, "click", () => { pendingAction = null; dialog.close(); });
  listen(dialogContinue, "click", async () => {
    const action = pendingAction;
    pendingAction = null;
    dialog.close();
    if (!action) return;
    if (action.kind === "recover") {
      status.textContent = "Restoring the legacy original; preserving the current Flagship note.";
      setRunning(true);
      try {
        const result = await recover(action.candidate, { confirmed: true });
        status.textContent = result.destinationChanged
          ? "Legacy original restored. The Flagship note had newer changes and was preserved; both versions are active."
          : "Legacy original restored. The Flagship note was preserved; both versions are active.";
        if (onRefresh) await onRefresh();
        await runScan();
      } catch (error) { status.textContent = safeMessage(error); setRunning(false); }
      return;
    }
    await runCandidates(action.candidates);
  });
  if (!compatibilityVerified) status.textContent = "Read-only scanning is available. Conversion stays disabled until supported iPhone clients can safely reopen and reconcile these notes.";
  oneButton.disabled = true;
  batchButton.disabled = true;
  const controller = { scan: runScan, setCompatibilityVerified(value) {
    compatibilityVerified = value === true;
    root.dataset.compatibilityVerified = String(compatibilityVerified);
    oneButton.hidden = !compatibilityVerified;
    batchButton.hidden = !compatibilityVerified;
    pauseButton.hidden = true;
    if (!compatibilityVerified) status.textContent = "Read-only scanning is available. Conversion stays disabled until supported iPhone clients can safely reopen and reconcile these notes.";
  } };
  controller.setCompatibilityVerified(compatibilityVerified);
  scanButton.disabled = false;
  bound.set(root, { controller, events, sessionKey });
  return controller;
}
