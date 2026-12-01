const ink = [
  ["code", "code"], ["bold", "strong"], ["italic", "em"],
  ["underline", "u"], ["strikethrough", "s"],
];
const segmenter = new Intl.Segmenter();

function styledText(document, part, attributes) {
  let node = document.createTextNode(part);
  for (const [attr, tag] of ink) {
    if (attributes[attr] !== true && !(attr === "strikethrough" && attributes.strike === true)) continue;
    const mark = document.createElement(tag);
    mark.append(node);
    node = mark;
  }
  const link = attributes.link;
  if (typeof link === "string" && /^(https?:|mailto:|tel:)/iu.test(link)) {
    const anchor = document.createElement("a");
    anchor.href = link;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    anchor.append(node);
    node = anchor;
  }
  const level = attributes.heading ?? attributes.header;
  if ((Number.isInteger(level) && level >= 1 && level <= 6) || attributes.blockquote || attributes.list) {
    const span = document.createElement("span");
    if (Number.isInteger(level) && level >= 1 && level <= 6) span.dataset.heading = level;
    if (attributes.blockquote === true) span.dataset.quote = "";
    if (["bullet", "unordered", "ordered"].includes(attributes.list)) span.dataset.list = attributes.list;
    span.append(node);
    node = span;
  }
  return node;
}

export function paintSharedNoteBody(element, delta) {
  const document = element.ownerDocument;
  const fragment = document.createDocumentFragment();
  for (const { insert, attributes } of delta) {
    if (typeof insert === "string") fragment.append(styledText(document, insert, attributes || {}));
  }
  element.replaceChildren(fragment);
}

function selectionAt(element) {
  const selection = element.ownerDocument.getSelection();
  if (!selection?.anchorNode || !element.contains(selection.anchorNode)
      || !element.contains(selection.focusNode)) return null;
  const range = element.ownerDocument.createRange();
  range.selectNodeContents(element);
  const offset = (node, index) => {
    range.setEnd(node, index);
    return range.toString().length;
  };
  return {
    anchor: offset(selection.anchorNode, selection.anchorOffset),
    head: offset(selection.focusNode, selection.focusOffset),
    anchorAffinity: -1,
    headAffinity: -1,
  };
}

function locate(element, offset) {
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (offset <= node.length) return [node, Math.max(0, offset)];
    offset -= node.length;
  }
  return [element, element.childNodes.length];
}

function restoreSelection(element, selection) {
  if (!selection) return;
  const document = element.ownerDocument;
  document.getSelection().setBaseAndExtent(...locate(element, selection.anchor), ...locate(element, selection.head));
}

const cursorColors = ["#3568c9", "#a04075", "#237763", "#924c2a"];
function cursorColor(id) {
  let seed = 0;
  for (const character of id) seed = (seed + character.charCodeAt(0)) % cursorColors.length;
  return cursorColors[seed];
}

function attrsAt(snapshot, offset) {
  for (const { insert, attributes } of snapshot.bodyDelta) {
    if (offset < insert.length) return attributes || {};
    offset -= insert.length;
  }
  return {};
}

function boundary(text, offset, backward) {
  const grapheme = segmenter.segment(text).containing(backward ? offset - 1 : offset);
  if (!grapheme) return offset;
  return backward ? grapheme.index : grapheme.index + grapheme.segment.length;
}

function changedText(previous, next) {
  const before = Array.from(previous);
  const after = Array.from(next);
  let first = 0;
  while (first < before.length && first < after.length && before[first] === after[first]) first++;
  let tail = 0;
  while (tail < before.length - first && tail < after.length - first
         && before.at(-1 - tail) === after.at(-1 - tail)) tail++;
  const start = before.slice(0, first).join("").length;
  const end = previous.length - before.slice(before.length - tail).join("").length;
  return { start, end, text: after.slice(first, after.length - tail).join("") };
}

export function bindSharedNoteEditor({ element, title, cursors, session, editable, onLocalChange, onStorageError }) {
  const signal = new AbortController();
  const options = { signal: signal.signal };
  let snapshot;
  let composing = false;
  let remote = false;
  let pending = false;
  let disposed = false;
  let storagePaused = false;
  let deferredPaint;
  let capturedText = "";
  let compositionOverlappedEdit = false;
  const actions = [];
  let peers = [];

  function paintCursors() {
    if (!cursors || disposed) return;
    const area = cursors.getBoundingClientRect();
    const view = element.getBoundingClientRect();
    const document = element.ownerDocument;
    const fragment = document.createDocumentFragment();
    for (const peer of peers) {
      const range = document.createRange();
      range.setStart(...locate(element, peer.position.head));
      range.collapse(true);
      const { top, left, bottom, height } = range.getBoundingClientRect();
      if (!height || bottom <= view.top || top >= view.bottom) continue;
      const cursor = document.createElement("div");
      cursor.className = "shared-note-cursor";
      cursor.style.left = `${left - area.left}px`;
      cursor.style.top = `${top - area.top}px`;
      cursor.classList.toggle("label-below", top - area.top < 17);
      cursor.style.height = `${height}px`;
      cursor.style.setProperty("--shared-note-cursor-color", cursorColor(peer.id));
      const name = document.createElement("span");
      name.textContent = peer.name;
      cursor.append(name);
      fragment.append(cursor);
    }
    cursors.replaceChildren(fragment);
  }
  element.addEventListener("scroll", paintCursors, options);
  window.addEventListener("resize", paintCursors, options);

  function paint(next, selection) {
    if (!next || disposed) return;
    if (composing) { deferredPaint = { next, selection }; return; }
    snapshot = next;
    capturedText = next.bodyPlainText;
    title.textContent = next.title || "Untitled";
    paintSharedNoteBody(element, next.bodyDelta);
    peers = [];
    paintCursors();
    if (selection) restoreSelection(element, selection);
  }

  function enqueue(action) {
    actions.push(action);
    void drain();
  }

  async function drain() {
    if (disposed || pending || remote || composing || storagePaused || !snapshot) return;
    const action = actions.shift();
    if (!action) return;
    pending = true;
    try {
      const before = selectionAt(element) || { anchor: snapshot.bodyPlainText.length, head: snapshot.bodyPlainText.length };
      if (action.kind === "undo" || action.kind === "redo") {
        const result = await session[action.kind](before);
        paint(result, result.selection || before);
        if (result.durable === false) { storagePaused = true; onStorageError(); }
        else if (result.didChange) onLocalChange();
        return;
      }
      const selectedStart = Math.min(before.anchor, before.head);
      const selectedEnd = Math.max(before.anchor, before.head);
      let start = action.start ?? selectedStart;
      let end = action.end ?? selectedEnd;
      const text = action.text || "";
      if (start === end && action.kind === "delete") {
        if (action.backward) start = boundary(snapshot.bodyPlainText, start, true);
        else end = boundary(snapshot.bodyPlainText, end, false);
      }
      if (start === end && !text && !action.mark) return;
      const delta = start ? [{ retain: start }] : [];
      if (action.mark) {
        if (start === end) return;
        const active = attrsAt(snapshot, start)[action.mark] === true;
        delta.push({ retain: end - start, attributes: { [action.mark]: active ? null : true } });
      } else {
        if (end > start) delta.push({ delete: end - start });
        if (text) {
          const attributes = text.includes("\n") ? {} : attrsAt(snapshot, Math.max(start - 1, 0));
          delta.push({ insert: text, attributes });
        }
      }
      const caret = start + text.length;
      const after = action.mark ? before : { anchor: caret, head: caret, anchorAffinity: -1, headAffinity: -1 };
      const next = await session.edit(delta, before, after);
      paint(next, after);
      if (next.durable === false) { storagePaused = true; onStorageError(); }
      else if (next.didChange) onLocalChange();
    } catch (_) {
      if (disposed) return;
      actions.unshift(action);
      storagePaused = true;
      onStorageError();
    } finally {
      pending = false;
      void drain();
    }
  }

  if (editable) {
    element.contentEditable = "plaintext-only";
    element.setAttribute("role", "textbox");
    element.setAttribute("aria-label", "Shared note text");
    element.setAttribute("aria-multiline", "true");
    element.addEventListener("beforeinput", event => {
      if (event.isComposing || composing || !event.cancelable) return;
      const kind = event.inputType;
      event.preventDefault();
      if (kind === "insertText" || kind === "insertReplacementText") {
        if (event.data) enqueue({ text: event.data });
      } else if (kind === "insertParagraph" || kind === "insertLineBreak") {
        enqueue({ text: "\n" });
      } else if (kind.startsWith("delete")) {
        enqueue({ kind: "delete", backward: kind.endsWith("Backward") });
      } else if (kind === "historyUndo" || kind === "historyRedo") {
        enqueue({ kind: kind === "historyUndo" ? "undo" : "redo" });
      }
    }, options);
    element.addEventListener("input", event => {
      if (event.isComposing || composing || !snapshot || deferredPaint) return;
      const next = element.textContent;
      if (next === capturedText) return;
      const change = changedText(capturedText, next);
      capturedText = next;
      enqueue(change);
    }, options);
    element.addEventListener("paste", event => {
      event.preventDefault();
      const text = event.clipboardData?.getData("text/plain").replace(/\r\n?/gu, "\n");
      if (!text) return;
      const maxChunk = 48_000;
      for (let start = 0; start < text.length;) {
        let end = Math.min(text.length, start + maxChunk);
        const last = text.charCodeAt(end - 1);
        if (end < text.length && last >= 0xd800 && last <= 0xdbff) end--;
        enqueue({ text: text.slice(start, end) });
        start = end;
      }
    }, options);
    element.addEventListener("drop", event => { event.preventDefault(); }, options);
    element.addEventListener("compositionstart", () => {
      composing = true;
      compositionOverlappedEdit = pending || remote;
    }, options);
    element.addEventListener("compositionend", () => {
      composing = false;
      const next = element.textContent;
      if (snapshot && next !== capturedText) {
        const change = changedText(capturedText, next);
        capturedText = next;
        if (deferredPaint) {
          // A replica update completed while IME owned the DOM. Move the
          // composed text to the restored caret before submitting it.
          const { next: deferred, selection } = deferredPaint;
          deferredPaint = null;
          paint(deferred, selection);
          capturedText = element.textContent;
          enqueue(selection ? { text: change.text } : change);
        } else enqueue(compositionOverlappedEdit ? { text: change.text } : change);
      } else {
        if (deferredPaint) paint(deferredPaint.next, deferredPaint.selection);
        deferredPaint = null;
        void drain();
      }
    }, options);
    element.addEventListener("keydown", event => {
      if ((!event.metaKey && !event.ctrlKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      const mark = { b: "bold", i: "italic", u: "underline" }[key];
      if (mark || key === "z" || key === "y") {
        event.preventDefault();
        enqueue(mark ? { mark } : { kind: event.shiftKey || key === "y" ? "redo" : "undo" });
      }
    }, options);
  }

  return {
    paint,
    beforeReceive() {
      if (pending || actions.length || composing) return false;
      remote = true;
      return selectionAt(element);
    },
    afterReceive(next, selection) {
      paint(next, selection);
      remote = false;
      void drain();
    },
    localSelection() {
      return element.ownerDocument.activeElement === element ? selectionAt(element) : null;
    },
    showPresence(presence) {
      peers = presence;
      paintCursors();
    },
    resumeStorage() {
      storagePaused = false;
      void drain();
    },
    canClose() {
      return !pending && !composing && !storagePaused && actions.length === 0;
    },
    close() {
      disposed = true;
      signal.abort();
      actions.length = 0;
      cursors?.replaceChildren();
      element.removeAttribute("contenteditable");
      for (const attr of ["role", "aria-label", "aria-multiline"]) element.removeAttribute(attr);
    },
  };
}
