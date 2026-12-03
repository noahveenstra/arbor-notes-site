import Delta from "./vendor/collaboration/quill-delta.mjs";
import { readEditorDocument, paintSharedNoteBody } from "./shared-note-document.mjs";

export { paintSharedNoteBody };

// Each CloudKit operation has a byte limit. Split large rich-text pastes
// at UTF-16 boundaries and retain the cursor position across chunks.
export function editsFor(delta, selection, before = selection) {
  const jobs = [];
  let part = new Delta();
  let position = 0;
  let size = 0;
  const flush = () => {
    jobs.push({ method: "edit", args: [part.ops, before, selection] });
    part = new Delta().retain(position);
    size = 0;
  };
  for (const op of delta.ops) {
    if (typeof op.insert !== "string") {
      part.push(op);
      position += op.retain || 0;
    } else {
      let start = 0;
      while (start < op.insert.length) {
        let end = Math.min(start + 48_000 - size, op.insert.length);
        if (end < op.insert.length && /[\uD800-\uDBFF]/u.test(op.insert[end - 1])) end--;
        if (end === start) { flush(); continue; }
        part.insert(op.insert.slice(start, end), op.attributes);
        size += end - start;
        position += end - start;
        start = end;
        if (size >= 47_999 && start < op.insert.length) flush();
      }
    }
    if (part.ops.length >= 256 || size >= 47_999) flush();
  }
  if (part.chop().ops.length) flush();
  return jobs;
}

export function bindSharedNoteEditor({ element, title, cursors, session, editable, onLocalChange, onStorageError, onTitle, undoAttachment }) {
  let documentValue;
  let beforeInputSelection;
  let titleValue;
  let pending = [];
  let working = false;
  let paused = false;
  let composing = false;
  let closed = false;
  let receiving;
  let deferredReceive;
  let peers = [];
  const events = new AbortController();
  const options = { signal: events.signal };

  function paint(next, selection) {
    if (closed) return;
    if (title.value !== next.title) title.value = next.title;
    titleValue = title.value;
    onTitle(titleValue);
    paintSharedNoteBody(element, next.bodyDelta);
    if (!editable) element.querySelectorAll("input").forEach(control => { control.disabled = true; });
    const dom = readEditorDocument(element);
    documentValue = dom.delta;
    if (selection && document.activeElement === element) {
      document.getSelection().setBaseAndExtent(...dom.locate(selection.anchor), ...dom.locate(selection.head));
    }
    paintCursors();
  }

  function paintCursors() {
    if (closed) return;
    cursors.replaceChildren();
    if (!peers.length) return;
    const dom = readEditorDocument(element);
    const area = cursors.getBoundingClientRect();
    for (const peer of peers) {
      const range = document.createRange();
      range.setStart(...dom.locate(peer.position.head));
      range.collapse(true);
      const rect = range.getBoundingClientRect();
      if (!rect.height) continue;
      const cursor = document.createElement("div");
      cursor.className = "shared-note-cursor";
      cursor.style.left = (rect.left - area.left) + "px";
      cursor.style.top = (rect.top - area.top) + "px";
      cursor.style.height = rect.height + "px";
      const colors = ["#3568c9", "#a04075", "#237763", "#924c2a"];
      const colorIndex = Array.from(peer.id).reduce((sum, char) => sum + char.charCodeAt(0), 0) % colors.length;
      cursor.style.setProperty("--shared-note-cursor-color", colors[colorIndex]);
      cursor.classList.toggle("label-below", rect.top - area.top < 17);
      const label = document.createElement("span");
      label.textContent = peer.name;
      cursor.append(label);
      cursors.append(cursor);
    }
  }

  function change() {
    if (!editable || closed || !documentValue || composing) return;
    const dom = readEditorDocument(element);
    const selection = dom.selection();
    const delta = documentValue.diff(dom.delta, selection?.head);
    documentValue = dom.delta;
    pending.push(...editsFor(delta, selection, beforeInputSelection || selection));
    beforeInputSelection = null;
    if (title.value !== titleValue) {
      titleValue = title.value;
      onTitle(titleValue);
      pending.push({ method: "updateTitle", args: [titleValue, selection] });
    }
    void drain();
  }

  // Input may arrive during the worker round trip for remote changes or Undo.
  // Transform those local edits onto the new text before sending them to Yjs.
  function beforeReceive() {
    if (working || pending.length || composing || receiving) return false;
    receiving = { doc: documentValue, title: titleValue };
    return readEditorDocument(element).selection();
  }

  function afterReceive(next, selection) {
    if (composing && next) { deferredReceive = { next, selection }; return; }
    const before = receiving;
    receiving = null;
    if (closed || !before) return;
    if (next) {
      // Read the DOM again for input that arrived while the worker was busy.
      const local = readEditorDocument(element);
      const localTitle = title.value;
      const caret = local.selection();
      const localChange = before.doc.diff(local.delta, caret?.head);
      const scratch = document.createElement("div");
      paintSharedNoteBody(scratch, next.bodyDelta);
      const remoteChange = before.doc.diff(readEditorDocument(scratch).delta);
      const rebased = remoteChange.transform(localChange, true);
      pending = pending.filter(job => job.method === "undo" || job.method === "redo");
      const shift = localChange.transform(remoteChange, false);
      const mapped = caret && { ...caret, anchor: shift.transformPosition(caret.anchor), head: shift.transformPosition(caret.head) };
      pending.unshift(...editsFor(rebased, mapped));
      const changedTitle = localTitle !== before.title;
      if (changedTitle) pending.push({ method: "updateTitle", args: [localTitle, mapped] });
      paint({ title: changedTitle ? localTitle : next.title, bodyDelta: new Delta(next.bodyDelta).compose(rebased).ops }, localChange.ops.length ? mapped : selection);
    }
    void drain();
  }

  async function drain() {
    if (closed || working || paused || receiving || !pending.length) return;
    const job = pending.shift();
    const history = job.method === "undo" || job.method === "redo";
    if (history) receiving = job.baseline;
    working = true;
    try {
      const result = await session[job.method](...job.args);
      if (closed) return;
      if (history) afterReceive(result, result.selection);
      if (result.durable === false) { paused = true; onStorageError(); }
      else if (result.didChange) onLocalChange();
    } catch {
      receiving = null;
      pending.unshift(job);
      paused = true;
      if (!closed) onStorageError();
    } finally {
      working = false;
      void drain();
    }
  }

  function undoRedo(method) {
    if (!editable || composing) return;
    if (method === "undo" && undoAttachment?.()) return;
    pending.push({ method, baseline: { doc: documentValue, title: titleValue }, args: [readEditorDocument(element).selection()] });
    void drain();
  }

  for (const target of [element, title]) {
    target.addEventListener("compositionstart", () => { composing = true; }, options);
    target.addEventListener("compositionend", () => {
      composing = false;
      if (deferredReceive) {
        const { next, selection } = deferredReceive;
        deferredReceive = null;
        afterReceive(next, selection);
      } else change();
    }, options);
    target.addEventListener("beforeinput", event => {
      beforeInputSelection = readEditorDocument(element).selection();
      if (event.inputType === "historyUndo" || event.inputType === "historyRedo") {
        event.preventDefault();
        undoRedo(event.inputType === "historyUndo" ? "undo" : "redo");
      }
    }, options);
  }
  window.addEventListener("resize", paintCursors, options);
  return {
    paint, change, beforeReceive, afterReceive, undoRedo,
    localSelection: () => document.activeElement === element ? readEditorDocument(element).selection() : null,
    showPresence(value) { peers = value; paintCursors(); },
    resumeStorage() { paused = false; void drain(); },
    canClose() { return !working && !composing && !paused && !pending.length; },
    close() { closed = true; events.abort(); cursors.replaceChildren(); },
  };
}
