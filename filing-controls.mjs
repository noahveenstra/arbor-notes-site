import { applyFiling, proposeFilings } from "./note-filing.mjs";
import { cloudKitRetryDelay } from "./cloudkit-encrypted-web-services.mjs";

// CloudKit can ask for a five-minute backoff. Keep the exact new-note
// receipt eligible long enough to honor it without reopening old notes.
const filingLifetimeMs = 10 * 60 * 1000;
const initialReadinessDelayMs = 2000;
const maxReadinessDelayMs = 30_000;
const element = id => document.getElementById(id);
const button = (label, action) => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.onclick = action;
  return button;
};

export function filingControls({ contextFor, enabled, verifyEnabled, active, cooldown, onBackgroundMove }) {
  let timer, running = false, settingsRequest = 0;
  const pending = new Map(), finished = new WeakSet();
  const editor = element("editor-filing-result"), summary = element("import-filing-result"), preview = element("filing-preview");

  function clear(panel) { panel.replaceChildren(); panel.hidden = true; }
  function leave() { clear(editor); }
  function stopPending() { pending.clear(); clearTimeout(timer); }
  function closePreview() { settingsRequest++; clear(preview); }
  function reset() { stopPending(); leave(); closePreview(); clear(summary); clear(element("welcome-filing-result")); }

  function showMove(panel, move, single) {
    const row = document.createElement("div");
    const message = document.createElement("span");
    message.textContent = (single ? "Filed in " : move.title + " → ") + move.path;
    row.append(message);
    if (single) {
      const keep = button("Keep", async () => {
        keep.disabled = true;
        try {
          if (await move.keep()) { clear(panel); return; }
        } catch { /* The note stays in the folder when iCloud is unavailable. */ }
        message.textContent = "The note is filed. Choose Keep again to save this choice.";
        keep.disabled = false;
      });
      row.append(keep);
    }
    const undo = button("Undo", async () => {
      undo.disabled = true;
      let undone = false;
      try { undone = await move.undo(); } catch { /* Action is conditional on current placement. */ }
      if (undone) {
        row.remove();
        if (!panel.childElementCount) clear(panel);
      } else {
        row.replaceChildren("Couldn’t undo this move. Check the note’s current folder.");
      }
    });
    row.append(undo);
    panel.hidden = false;
    panel.append(row);
  }

  function queue(id, handle, peer=false) {
    if (peer && pending.has(id)) return;
    if (handle && finished.has(handle)) return;
    // Only edits made through the new-note entry points reach this queue.
    // Never scan the library for old receipts to resume automatically.
    if (pending.size >= 12 && !pending.has(id)) return;
    const now = Date.now();
    pending.set(id, {
      id, handle, peer, moveId: crypto.randomUUID(), due: now + 2500, expires: now + filingLifetimeMs,
      readinessDelay: initialReadinessDelayMs
    });
    schedule();
  }

  function schedule() {
    clearTimeout(timer);
    if (running || !pending.size) return;
    const job = [...pending.values()].reduce((next, item) => next.due <= item.due ? next : item);
    const now = Date.now();
    const wait = Math.max(job.due - now, cooldown());
    timer = setTimeout(() => run(job), Math.min(wait, job.expires - now));
  }

  async function run(job) {
    const { id, handle, expires } = job;
    const queued = () => pending.get(id) === job;
    const current = () => queued() && Date.now() < expires;
    let retryDelay = null;
    let stage = "preference", reason = "preference-unverified";
    function deferReadiness(delay = job.readinessDelay) {
      retryDelay = delay;
      job.readinessDelay = Math.min(job.readinessDelay * 2, maxReadinessDelayMs);
    }
    running = true;
    try {
      if (!current()) return;
      const delay = cooldown();
      if (delay > 0) { reason = "cloudkit-backoff"; retryDelay = delay; return; }
      if (!await verifyEnabled()) { deferReadiness(); return; }
      if (!current()) return;
      stage = "library";
      reason = "account-context-unavailable";
      const context = await contextFor();
      if (!current()) return;
      if (!context) { deferReadiness(); return; }
      // Save/reopen through the note's own lease. A closing handle no longer
      // has a readable receipt, and a reused record must never create one.
      stage = "save";
      reason = "new-note-receipt-unavailable";
      const local = await context.richLibrary.withFilingHandle(id, async currentHandle => {
        if (!current()) return null;
        await currentHandle.sync();
        return currentHandle.filingReceipt();
      });
      if (!current()) return;
      const noteId="rich-note-"+id;
      const note=context.richLibrary.notes.get(noteId);
      if (!note || note.folderPath || note.shared || note.removed || note.archived) return;
      if (!note.filingEligible || !note.revision || !note.bodyFingerprint) { deferReadiness(); return; }
      if (context.canClaim && !context.canClaim(note)) { deferReadiness(); return; }
      const valid = () => current() && context.richLibrary.notes.get(noteId)?.revision===note.revision;
      stage = "claim";
      const lease=await context.handoff.claim(id,note,local,valid);
      if (!lease) { context.richLibrary.finishFiling(id); return; }
      if (lease.wait) { deferReadiness(lease.wait+50); return; }
      if (!lease.live()) return;
      const receipt={accountId:context.accountId,noteId,revision:note.revision,origin:lease.origin,lease};
      stage = "classification";
      reason = "folder-evidence-unavailable";
      const [plan] = await proposeFilings(context, [receipt], result => { reason = result; });
      if (!current()) return;
      if (!plan) {
        if (["source-ineligible","folder-evidence-unavailable","placement-provenance-unavailable"].includes(reason) ||
            !context.receiptCurrent(receipt)) { deferReadiness(); return; }
        await lease.settle("abstained");
        context.richLibrary.finishFiling(id);
        return;
      }
      stage = "placement";
      reason = "placement-unacknowledged";
      const move = await applyFiling(plan, () => current() && enabled(), ()=>verifyEnabled(true), job.moveId);
      if (!move && current()) deferReadiness();
      if (move && context.current()) {
        context.richLibrary.finishFiling(id);
        reason = "placement-acknowledged";
        if (handle) finished.add(handle);
        if (active()?.id === id) showMove(editor, move, true);
        else onBackgroundMove(move);
      }
    } catch (error) {
      // A throttled read leaves an acknowledged note safe to retry. A stale
      // receipt or incomplete library never authorizes a metadata write.
      const cloudDelay = cloudKitRetryDelay(error, job.readinessDelay);
      if (cloudDelay !== null) {
        reason = "cloudkit-backoff";
        deferReadiness(cloudDelay);
      } else if (["FILING_SNAPSHOT_CHANGED", "FILING_SNAPSHOT_NOT_READY", "FILING_MODEL_UNAVAILABLE"].includes(error?.code)) {
        reason = error.code;
        deferReadiness();
      } else if (current()) deferReadiness();
    } finally {
      if (queued()) {
        const now = Date.now();
        const deferred = retryDelay !== null && now < expires;
        // Report only fixed stage and reason codes. Never log note text or IDs.
        console.debug("Arbor auto-filing", stage, reason, deferred ? "deferred" : "finished");
        if (!deferred) pending.delete(id);
        else job.due = Math.min(expires, now + Math.max(retryDelay, cooldown()));
      }
      running = false;
      schedule();
    }
  }

  async function imported(ids, current) {
    if (!ids.length || !enabled() || !current() || !(await verifyEnabled())) return;
    const context = await contextFor();
    if (!context) return;
    const allowed = () => current() && context.current() && enabled();
    for (const receipt of context.receipts().filter(item => item.origin === "import" && ids.includes(item.noteId))) {
      if (!allowed()) return;
      try {
        const [plan] = await proposeFilings(context, [receipt]);
        const move = plan && await applyFiling(plan, allowed, verifyEnabled);
        if (move && current() && context.current()) showMove(element("welcome-screen").hidden ? summary : element("welcome-filing-result"), move, false);
      } catch { /* Independent filing failures do not fail the import. */ }
    }
  }

  async function reorganize() {
    closePreview();
    const request = settingsRequest;
    const current = () => request === settingsRequest && !element("settings-modal").hidden;
    preview.hidden = false;
    preview.textContent = "Checking new unfiled notes…";
    try {
      const context = await contextFor();
      if (!current()) return;
      if (!context) { preview.textContent = "Connect to iCloud to check new unfiled notes."; return; }
      const plans = await proposeFilings(context, context.receipts());
      if (!current() || !context.current()) return;
      if (!plans.length) { preview.textContent = "No clear matches for new unfiled notes."; return; }
      preview.replaceChildren();
      const options = plans.map(plan => {
        const row = document.createElement("label"), checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = true;
        row.append(checkbox, plan.title + " → " + plan.folder.path);
        preview.append(row);
        return { row, checkbox, plan };
      });
      const cancel = button("Cancel", closePreview);
      const confirm = button("Move selected notes", async () => {
        if (confirm.disabled) return;
        confirm.disabled = true;
        cancel.remove();
        const selected = options.filter(item => item.checkbox.checked);
        options.forEach(item => { item.checkbox.disabled = true; });
        for (const { row, plan } of selected) {
          if (!current() || !context.current()) return;
          let moved = false;
          try {
            const [fresh] = await proposeFilings(context, [plan.receipt]);
            if (fresh?.folder.id === plan.folder.id && fresh.folder.path === plan.folder.path &&
                fresh.folder.record.recordChangeTag === plan.folder.record.recordChangeTag) moved = !!await applyFiling(fresh, current);
          } catch { /* Continue with the other selected rows. */ }
          row.append(moved ? " · Moved" : " · Skipped");
        }
        if (current()) confirm.replaceWith(button("Done", closePreview));
      });
      preview.append(confirm, cancel);
    } catch { if (current()) preview.textContent = "Arbor couldn’t verify these notes in iCloud. Try again."; }
  }
  return { leave, resume:id=>queue(id,null,true), edited: handle => queue(handle.id, handle), captured: id => queue(id),
    stopPending, reset, closePreview, imported, reorganize };
}
