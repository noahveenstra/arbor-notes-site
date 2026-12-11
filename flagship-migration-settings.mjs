const bound = new WeakMap();
const categories = [
  ["eligible", "Ready to convert"], ["verified", "Legacy originals ready to archive"], ["complete", "Already complete"],
  ["possible", "Possible matches · review"], ["conflicts", "Conflicts · review"],
  ["unsupported", "Unsupported · review"], ["skipped", "Skipped"], ["incomplete", "Interrupted · resume"]
];

function errorMessage(error) {
  const code = error?.code;
  if (code === "OFFLINE") return "You are offline. The originals remain unchanged; reconnect and press the button again.";
  if (code === "THROTTLED" || code === "REQUEST_RATE_LIMITED" || code === "RATE_LIMITED") return "iCloud is limiting requests. Progress is saved; wait for the cooldown, then press the button again.";
  if (code === "ACCOUNT_CHANGED") return "The Apple Account changed. No further notes were processed.";
  if (code === "SOURCE_CHANGED") return "A legacy note changed during conversion. It was left in place for review.";
  if (code === "COUNTERPART_CONFLICT") return "A Flagship note changed or conflicts with this copy. Both versions remain available.";
  if (code === "MISSING_ASSETS" || code === "NEEDS_REVIEW") return "A note needs review. Its legacy original was left unchanged.";
  if (code === "MIGRATION_BLOCKED") return "Conversion is unavailable in this session. Reconnect to the private Web library and try again.";
  if (code === "CHECKPOINT_CONFLICT" || code === "CHECKPOINT_UNVERIFIED") return "Another browser changed migration progress. Press the button again to resume from current iCloud data.";
  return "Conversion paused safely. Originals remain recoverable; press the button again to retry or resume.";
}

function safeMessage(error) {
  const code = typeof error?.code === "string" && /^[A-Z][A-Z0-9_]{1,63}$/u.test(error.code)
    ? error.code : "MIGRATION_UNEXPECTED_ERROR";
  return errorMessage(error) + " (" + code + ")";
}

function labelFor(row) {
  return row.source?.title || "Untitled";
}

const detailLabels = {
  RECORD_NAME_MISSING: "record name missing",
  RECORD_TYPE_MISSING: "record type missing",
  REVISION_MISSING: "current iCloud revision unavailable",
  BODY_DIGEST_MISSING: "content fingerprint unavailable",
  METADATA_DIGEST_MISSING: "note details could not be verified",
  ATTACHMENTS_DIGEST_MISSING: "attachment fingerprint unavailable",
  PLACEMENT_DIGEST_MISSING: "folder fingerprint unavailable",
  IDENTITY_UNVERIFIED: "note ID could not be verified",
  BODY_UNAVAILABLE: "note content could not be read",
  FORMAT_UNVERIFIED: "the current format or note settings could not be preserved",
  ATTACHMENTS_UNVERIFIED: "attachments could not be verified",
  PENDING_DRAFT: "an unsynced draft exists",
  SOURCE_CONVERSION_UNVERIFIED: "legacy content conversion could not be verified",
  AUTHORED_CONTENT_MISMATCH: "the text, links, code, or checklist state differs",
  METADATA_MISMATCH: "saved note details differ",
  ATTACHMENTS_MISMATCH: "attachments differ",
  FOLDER_MISMATCH: "folder differs",
  ARCHIVE_STATE_MISMATCH: "one copy is in Archive",
  FLAGSHIP_NOT_PRIVATE: "the Flagship copy is not available as a private note",
  FLAGSHIP_PENDING_DRAFT: "the Flagship copy has unsynced edits",
  RECEIPT_MISMATCH: "the prior migration receipt does not match the current original"
};

function diagnosticText(row) {
  if (row.reasonCode === "DUPLICATE_LOGICAL_IDENTITY") {
    return `Multiple records share this note ID (${row.legacyCount} legacy, ${row.flagshipCount} Flagship).`;
  }
  if (row.reasonCode === "COMPLETED_COPY_MISSING") return "The migration receipt exists, but its Flagship copy is missing.";
  if (row.reasonCode === "VERIFIED_RESUME_AVAILABLE") return "The previous conversion can resume.";
  if (row.reasonCode === "MIGRATION_EVIDENCE_INCOMPLETE") return "The saved conversion step could not be verified against the current records.";
  const details = (row.details || []).map(code => detailLabels[code] || code).join(", ");
  if (row.reasonCode === "FLAGSHIP_COPY_MISMATCH") return "Flagship already has this note ID. " + details + ".";
  if (row.reasonCode === "FLAGSHIP_COPY_UNVERIFIABLE") return "The Flagship copy could not be verified. " + details + ".";
  return details ? "Legacy note could not be verified. " + details + "." : "";
}

export function bindFlagshipMigrationSettings({ root, scan, migrate, recover, onRefresh, sessionKey = "" }) {
  if (!root) throw new TypeError("A Settings Library panel is required.");
  const previousBinding = bound.get(root);
  if (previousBinding?.sessionKey === sessionKey) return previousBinding.controller;
  previousBinding?.events.abort();
  const events = new AbortController();
  const listen = (target, type, handler) => target.addEventListener(type, handler, { signal: events.signal });
  const $ = selector => root.querySelector(selector);
  const startButton = $("#flagship-migration-start");
  const pauseButton = $("#flagship-migration-pause");
  const status = $("#flagship-migration-status");
  const results = $("#flagship-migration-results");
  const dialog = document.getElementById("flagship-migration-confirm");
  const dialogTitle = document.getElementById("flagship-migration-confirm-title");
  const dialogCopy = document.getElementById("flagship-migration-confirm-copy");
  const dialogContinue = document.getElementById("flagship-migration-confirm-continue");
  const dialogCancel = document.getElementById("flagship-migration-confirm-cancel");
  if (![startButton, pauseButton, status, results, dialog, dialogTitle, dialogCopy, dialogContinue, dialogCancel].every(Boolean)) {
    throw new Error("The Settings Library controls are incomplete.");
  }

  let latest = null;
  let running = false;
  let paused = false;
  let recoveryCandidate = null;

  function setRunning(value) {
    running = value;
    startButton.disabled = value;
    pauseButton.hidden = !value;
    pauseButton.textContent = paused ? "Resume after this note" : "Pause after this note";
  }

  function candidatesFor(result) {
    return [...(result?.eligible || []), ...(result?.verified || []),
      ...(result?.incomplete || []).map(row => row.candidate).filter(Boolean)];
  }

  function render(result) {
    latest = result;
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
          const copy = document.createElement("div");
          copy.className = "flagship-migration-item-copy";
          const name = document.createElement("span");
          name.textContent = labelFor(row);
          copy.append(name);
          if (row.reasonCode) {
            const diagnostic = document.createElement("small");
            diagnostic.className = "flagship-migration-diagnostic";
            const code = document.createElement("code");
            code.textContent = row.reasonCode;
            const explanation = document.createElement("span");
            explanation.textContent = diagnosticText(row);
            diagnostic.append(code, explanation);
            copy.append(diagnostic);
          }
          item.append(copy);
          if (key === "conflicts" && row.receipt?.phase === "complete" && row.source.archived && recover) {
            const action = document.createElement("button");
            action.type = "button";
            action.className = "settings-row-action";
            action.textContent = "Restore legacy copy…";
            listen(action, "click", () => confirmRecovery(row));
            item.append(action);
          }
          list.append(item);
        }
        section.append(list);
      }
      results.append(section);
    }
    if (result.archivedIgnored) {
      const summary = document.createElement("p");
      summary.className = "settings-description";
      summary.textContent = `Archived legacy notes ignored: ${result.archivedIgnored}.`;
      results.append(summary);
    }
  }

  function confirmRecovery(candidate) {
    recoveryCandidate = candidate;
    dialogTitle.textContent = "Restore the legacy original?";
    dialogCopy.textContent = "Arbor will restore the archived original and keep the current Flagship note unchanged. You may see both versions. Review the current Flagship note before continuing.";
    dialog.showModal();
    dialogContinue.focus();
  }

  async function refreshLibrary() {
    try { await onRefresh?.(); } catch (_) {}
  }

  async function runCandidates(candidates) {
    paused = false;
    setRunning(true);
    let completed = 0;
    let archivedExisting = 0;
    let failure = null;
    for (const candidate of candidates) {
      if (paused) break;
      const archiveOnly = candidate.status === "verified" || candidate.status === "repair-archive";
      status.textContent = (archiveOnly ? "Archiving " : "Converting ") + (completed + 1) + " of " + candidates.length + ": " + labelFor(candidate);
      try {
        const result = await migrate(candidate);
        if (archiveOnly && result?.archiveWrites) archivedExisting += 1;
        completed += 1;
      } catch (error) {
        failure = { error, title: labelFor(candidate) };
        break;
      }
    }
    setRunning(false);
    if (paused) status.textContent = "Paused after " + completed + " of " + candidates.length + ". Progress is saved; press the button again to continue.";
    else if (failure) status.textContent = "Stopped at “" + failure.title + "” after " + completed + " of " + candidates.length + ". " + safeMessage(failure.error);
    else status.textContent = "Finished " + completed + (completed === 1 ? " note. " : " notes. ") +
      (archivedExisting ? "Archived " + archivedExisting + (archivedExisting === 1 ? " legacy duplicate. " : " legacy duplicates. ") : "Verified originals are in Archive. ") +
      "Conflicts and unsupported notes were left unchanged.";
    await refreshLibrary();
  }

  async function runAll() {
    if (running) return;
    paused = false;
    setRunning(true);
    pauseButton.hidden = true;
    results.replaceChildren();
    status.textContent = "Checking your legacy notes, then converting the notes Arbor can verify…";
    try {
      render(await scan());
    } catch (error) {
      latest = null;
      results.replaceChildren();
      status.textContent = safeMessage(error);
      setRunning(false);
      return;
    }
    const candidates = candidatesFor(latest);
    if (!candidates.length) {
      setRunning(false);
      status.textContent = latest.total
        ? "No legacy notes could be converted safely. Conflicts, unsupported notes, and incomplete evidence are listed below; no notes were changed."
        : "No active legacy notes were found.";
      await refreshLibrary();
      return;
    }
    await runCandidates(candidates);
  }

  listen(startButton, "click", () => { void runAll(); });
  listen(pauseButton, "click", () => { paused = !paused; pauseButton.textContent = paused ? "Resume after this note" : "Pause after this note"; });
  listen(dialogCancel, "click", () => { recoveryCandidate = null; dialog.close(); });
  listen(dialogContinue, "click", async () => {
    const candidate = recoveryCandidate;
    recoveryCandidate = null;
    dialog.close();
    if (!candidate || !recover) return;
    status.textContent = "Restoring the legacy original; preserving the current Flagship note.";
    setRunning(true);
    try {
      const result = await recover(candidate, { confirmed: true });
      status.textContent = result.destinationChanged
        ? "Legacy original restored. The newer Flagship note was preserved; both versions are active."
        : "Legacy original restored. The Flagship note was preserved; both versions are active.";
      if (onRefresh) await onRefresh();
    } catch (error) { status.textContent = safeMessage(error); }
    finally { setRunning(false); }
  });

  startButton.disabled = false;
  pauseButton.hidden = true;
  const controller = { run: runAll };
  bound.set(root, { controller, events, sessionKey });
  return controller;
}
