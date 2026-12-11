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

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderComparison(root, review) {
  root.replaceChildren();
  function table(title, labels) {
    root.append(element("h3", title));
    const table = element("table");
    table.setAttribute("aria-label", title);
    const header = table.createTHead().insertRow();
    for (const label of labels) {
      const heading = element("th", label);
      heading.scope = "col";
      if (label === "Field") heading.className = "flagship-comparison-field";
      header.append(heading);
    }
    root.append(table);
    return table.createTBody();
  }
  const left = review.legacyLines, right = review.flagshipLines;
  const hunks = globalThis.ArborNoteSync?.diffHunks(left, right);
  const content = table("Content differences", ["Legacy", "Flagship"]);
  function pair(body, a, b) {
    const row = body.insertRow();
    row.dataset.changed = "";
    row.insertCell().append(element("pre", a));
    row.insertCell().append(element("pre", b));
  }
  if (!hunks) pair(content, left.join("\n"), right.join("\n"));
  else if (!hunks.length) {
    const row = content.insertRow();
    const cell = row.insertCell();
    cell.colSpan = 2;
    cell.textContent = "No differences in this text comparison. Expand the full copies to inspect the source and rich formatting.";
  } else {
    let offset = 0;
    for (const hunk of hunks) {
      const label = content.insertRow().insertCell();
      label.colSpan = 2;
      label.textContent = "Legacy line " + (hunk.start + 1) + " · Flagship line " + (hunk.start + offset + 1);
      pair(content, left.slice(hunk.start, hunk.end).join("\n"), hunk.lines.join("\n"));
      offset += hunk.lines.length - (hunk.end - hunk.start);
    }
  }
  const date = value => value == null ? "Unavailable" : new Date(value).toISOString();
  const fields = [
    ["Title", "title", String], ["Folder", "folder", value => value || "All Notes"],
    ["Created (UTC)", "createdAt", date], ["Last edited (UTC)", "modifiedAt", date],
    ["Starred", "starred", value => value ? "Yes" : "No"],
    ["Location", "archived", value => value ? "Archive" : "Active library"]
  ];
  const metadata = table("Note details", ["Field", "Legacy", "Flagship"]);
  function detail(label, a, b, changed) {
    const row = metadata.insertRow();
    if (changed) row.dataset.changed = "";
    const heading = element("th", label);
    heading.scope = "row";
    row.append(heading);
    row.insertCell().textContent = a;
    row.insertCell().textContent = b;
  }
  for (const [label, key, format] of fields) {
    detail(label, format(review.source[key]), format(review.destination[key]), review.source[key] !== review.destination[key]);
  }
  detail("Attachment references", review.legacyFiles.join(", ") || "None listed",
    review.flagshipFiles.join(", ") || "None listed", review.source.attachmentsDigest !== review.destination.attachmentsDigest);
  const full = element("details");
  full.append(element("summary", "Full copies"), element("h3", "Legacy Markdown"), element("pre", review.original),
    element("h3", "Flagship text"), element("pre", right.join("\n")));
  const raw = element("details");
  raw.append(element("summary", "Flagship source and formatting"), element("pre", JSON.stringify(review.flagshipDocument, null, 2)));
  full.append(raw);
  root.append(full);
}

export function bindFlagshipMigrationSettings({ root, scan, migrate, recover, compare, archiveReviewed, onRefresh, sessionKey = "" }) {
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
  const reviewDialog = document.getElementById("flagship-comparison");
  const reviewContent = document.getElementById("flagship-comparison-content");
  const reviewStatus = document.getElementById("flagship-comparison-status");
  const reviewActions = document.getElementById("flagship-comparison-actions");
  const reviewConfirm = document.getElementById("flagship-comparison-confirm");
  const reviewArchive = document.getElementById("flagship-comparison-archive");
  if (![startButton, pauseButton, status, results, dialog, dialogTitle, dialogCopy, dialogContinue, dialogCancel].every(Boolean)) {
    throw new Error("The Settings Library controls are incomplete.");
  }

  let latest = null;
  let running = false;
  let paused = false;
  let recoveryCandidate = null;
  let currentReview = null;
  let reviewRequest = 0;
  let sideToArchive = "";
  let archiveInFlight = false;

  function clearReview() {
    ++reviewRequest;
    currentReview = null;
    sideToArchive = "";
    reviewContent?.replaceChildren();
    if (reviewStatus) reviewStatus.textContent = "";
    if (reviewDialog?.open) reviewDialog.close();
  }

  async function openReview(row) {
    if (running || archiveInFlight) return;
    const request = ++reviewRequest;
    currentReview = null;
    reviewContent.replaceChildren();
    reviewActions.hidden = true;
    reviewConfirm.hidden = true;
    document.getElementById("flagship-comparison-title").textContent = "Compare copies · " + labelFor(row);
    reviewStatus.textContent = "Reading both saved copies…";
    reviewDialog.showModal();
    try {
      const review = await compare(row);
      if (events.signal.aborted || request !== reviewRequest || !reviewDialog.open) return;
      renderComparison(reviewContent, review);
      currentReview = review;
      reviewActions.hidden = !review.canArchive || !archiveReviewed;
      reviewStatus.textContent = review.canArchive ? "" : "Both copies must be active and synced before you can archive one here.";
    } catch (error) {
      if (request === reviewRequest && reviewDialog.open) reviewStatus.textContent = reviewError(error);
    }
  }

  function reviewError(error) {
    if (error?.code === "REVIEW_CHANGED" || error?.code === "SERVER_RECORD_CHANGED") return "A copy changed. Close and reopen the comparison before archiving.";
    if (error?.code === "REVIEW_UNAVAILABLE") return "Arbor couldn’t read both private copies.";
    return safeMessage(error);
  }

  if (reviewDialog && compare) {
    events.signal.addEventListener("abort", clearReview, { once: true });
    listen(reviewDialog, "close", () => {
      if (!reviewDialog.open) clearReview();
    });
    listen(reviewDialog, "cancel", event => { if (archiveInFlight) event.preventDefault(); });
    listen(document.getElementById("flagship-comparison-close"), "click", () => { if (!archiveInFlight) clearReview(); });
    listen(reviewActions, "click", event => {
      const choice = event.target.closest("button[data-archive-copy]")?.dataset.archiveCopy;
      if (!currentReview?.canArchive || !choice) return;
      sideToArchive = choice;
      const name = choice === "legacy" ? "Legacy" : "Flagship";
      reviewStatus.textContent = "Move the " + name + " copy to Archive? The other copy stays in your library.";
      reviewArchive.textContent = "Archive " + name;
      reviewActions.hidden = true;
      reviewConfirm.hidden = false;
      document.getElementById("flagship-comparison-cancel").focus();
    });
    listen(document.getElementById("flagship-comparison-cancel"), "click", () => {
      if (archiveInFlight) return;
      sideToArchive = "";
      reviewConfirm.hidden = true;
      reviewActions.hidden = false;
      reviewStatus.textContent = "";
      reviewActions.querySelector("button")?.focus();
    });
    listen(reviewArchive, "click", async () => {
      if (archiveInFlight || !currentReview || !sideToArchive || !archiveReviewed) return;
      const review = currentReview, side = sideToArchive;
      archiveInFlight = true;
      reviewArchive.disabled = true;
      reviewStatus.textContent = "Moving the selected copy to Archive…";
      try {
        await archiveReviewed(review, side);
        if (events.signal.aborted) return;
        clearReview();
        render({ ...latest, conflicts: latest.conflicts.filter(row => row !== review.row) });
        status.textContent = (side === "legacy" ? "Legacy" : "Flagship") + " copy moved to Archive.";
        await refreshLibrary();
      } catch (error) {
        if (!events.signal.aborted && reviewDialog.open) {
          reviewConfirm.hidden = true;
          reviewStatus.textContent = reviewError(error);
        }
      } finally {
        archiveInFlight = false;
        reviewArchive.disabled = false;
      }
    });
  }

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
          if (key === "conflicts" && row.reasonCode === "FLAGSHIP_COPY_MISMATCH" && row.destination?.shared === false &&
              reviewDialog && compare) {
            const action = element("button", "Compare copies");
            action.type = "button";
            action.className = "settings-row-action";
            action.setAttribute("aria-label", "Compare copies of " + labelFor(row));
            listen(action, "click", () => { void openReview(row); });
            item.append(action);
          }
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
  const controller = { run: runAll, clearReview };
  bound.set(root, { controller, events, sessionKey });
  return controller;
}
