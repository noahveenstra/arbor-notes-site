// Until iCloud supplies the canonical replica, keep the visible document and
// the user's changes together. Plain Markdown cannot seed a second Yjs history.
import Delta from "./vendor/collaboration/quill-delta.mjs";
import { paintSharedNoteBody, readEditorDocument } from "./shared-note-document.mjs";
import { editsFor } from "./shared-note-editor.mjs";
import { openSharedNoteReplica } from "./shared-note-engine.mjs";

function project(snapshot) {
  const scratch = document.createElement("div");
  paintSharedNoteBody(scratch, snapshot.bodyDelta);
  return readEditorDocument(scratch).delta;
}

function rebase(draft, remote) {
  const base = new Delta(draft.base.bodyDelta);
  return base.diff(remote).transform(base.diff(new Delta(draft.next.bodyDelta)), true);
}

export function openingProjection(snapshot, drafts) {
  let body = project(snapshot);
  let title = snapshot.title;
  for (const draft of drafts) {
    body = body.compose(rebase(draft, body));
    if (draft.next.title !== draft.base.title) title = draft.next.title;
  }
  return { title, bodyDelta: body.ops };
}

export function bindOpeningEditor(element, title, outbox, onError) {
  const writer = crypto.randomUUID();
  const events = new AbortController();
  const options = { signal: events.signal };
  const read = () => ({ title: title.value, bodyDelta: readEditorDocument(element).delta.ops });
  let saved = read();
  let next = saved;
  let writing;
  let failed = false;
  let composing = false;
  let revision = 0;
  function persist() {
    if (writing || next === saved) return writing;
    writing = (async () => {
      while (saved !== next && !events.signal.aborted) {
        const captured = next;
        await outbox.saveDraft(writer, saved, captured);
        saved = captured;
        failed = false;
      }
    })().catch(() => { failed = true; onError(); }).finally(() => { writing = null; });
    return writing;
  }
  function change() {
    const value = read();
    if (value.title === next.title && JSON.stringify(value.bodyDelta) === JSON.stringify(next.bodyDelta)) return;
    next = value;
    revision++;
    void persist();
  }
  // Some editor commands call change directly. Also capture native input before
  // the application debounces or normalizes the DOM.
  for (const node of [element, title]) {
    node.addEventListener("input", change, options);
    node.addEventListener("compositionstart", () => { composing = true; }, options);
    node.addEventListener("compositionend", () => { composing = false; change(); }, options);
  }
  return {
    change, get revision() { return revision; },
    ready: () => !writing && !failed && !composing && saved === next,
    async settle() {
      await persist();
      if (failed) throw new Error("The browser could not save this edit.");
    },
    handoff(snapshot) {
      const active = document.activeElement;
      if (active === title) return { title: [title.selectionStart, title.selectionEnd] };
      if (active !== element) return null;
      const doc = readEditorDocument(element);
      const selection = doc.selection();
      if (!selection) return null;
      const delta = doc.delta.diff(project(snapshot));
      return { body: { ...selection, anchor: delta.transformPosition(selection.anchor, true),
        head: delta.transformPosition(selection.head, true) } };
    },
    close() { events.abort(); },
  };
}

// Stage every operation and remove its exact source draft in one transaction.
// A competing tab or a reload can safely retry either side of that transaction.
export async function stageOpeningDrafts(share, outbox, drafts, current, operations) {
  if (!drafts.length) return share.snapshot;
  let snapshot = share.snapshot;
  let incomingApplied = false;
  for (const draft of drafts) {
    if (!current()) return snapshot;
    const existing = await outbox.list();
    const replica = await openSharedNoteReplica({ noteID: share.noteID, checkpoint: snapshot.stateUpdate,
      replay: existing.map(edit => edit.update) });
    try {
      if (!incomingApplied) {
        let page, cursor;
        do {
          if (!current()) return snapshot;
          page = await operations.readPage(cursor);
          for (const update of page.updates) await replica.receive(update);
          cursor = page.syncToken;
        } while (page.moreComing);
      }
      const remote = await replica.snapshot();
      const jobs = editsFor(rebase(draft, project(remote)), null);
      if (draft.base.title !== draft.next.title) jobs.push({ method: "updateTitle", args: [draft.next.title, null] });
      const edits = [];
      for (const { method, args } of jobs) {
        const result = await replica[method](...args);
        if (result.didChange) edits.push({ id: crypto.randomUUID(), update: result.update, createdAt: Date.now() });
      }
      if (current() && await outbox.commitDraft(draft, edits)) {
        snapshot = { ...await replica.snapshot(), stateUpdate: await replica.exportState() };
        incomingApplied = true;
      }
    } finally { replica.close(); }
  }
  return snapshot;
}
