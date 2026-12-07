import { applyFiling, proposeFilings } from "./note-filing.mjs";

const element = id => document.getElementById(id);
const button = (label, action) => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.onclick = action;
  return button;
};

export function filingControls({ contextFor, enabled, verifyEnabled, active }) {
  let visit, timer, settingsRequest = 0;
  const editor = element("editor-filing-result"), summary = element("import-filing-result"), preview = element("filing-preview");

  function clear(panel) { panel.replaceChildren(); panel.hidden = true; }
  function leave() { clearTimeout(timer); visit = undefined; clear(editor); }
  function start(handle) { leave(); visit = { handle, generation: 0, finished: false }; }
  function stopPending() { if (visit) visit.generation++; clearTimeout(timer); }
  function closePreview() { settingsRequest++; clear(preview); }
  function reset() { leave(); closePreview(); clear(summary); clear(element("welcome-filing-result")); }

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

  function edited(handle) {
    if (visit?.handle !== handle || visit.finished) return;
    stopPending();
    if (!enabled()) return;
    const token = visit, generation = visit.generation;
    const current = () => active() === handle && token === visit && token.generation === generation && enabled();
    timer = setTimeout(async () => {
      try {
        if (!current() || !(await verifyEnabled()) || !current()) return;
        await handle.sync();
        const receipt = handle.filingReceipt();
        if (!current() || !receipt) return;
        const context = await contextFor();
        if (!context || !current()) return;
        const [plan] = await proposeFilings(context, [receipt]);
        if (!plan || !current()) return;
        const move = await applyFiling(plan, current, verifyEnabled);
        if (move && active() === handle && token === visit) {
          visit.finished = true;
          showMove(editor, move, true);
        }
      } catch { /* Leave the saved note in place when verification fails. */ }
    }, 2500);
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
  return { start, leave, edited, stopPending, reset, closePreview, imported, reorganize };
}
