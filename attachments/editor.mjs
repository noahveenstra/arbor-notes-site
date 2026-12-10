import { attachmentCard, updateTransfer } from "./card.mjs";
import { attachmentIdentity as identity } from "./references.mjs";
import { displayName, family, previewType, transferProblem, retryDelay } from "./original.mjs";
import { attachmentStaging } from "./staging.mjs";

const prefix = "web-asset-v1:";

function button(text, action) {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = text;
  element.addEventListener("click", action);
  return element;
}

export function attachmentEditor({ account, note, current, originals, root, picker, attach, change, notice }) {
  const events = new AbortController();
  const staging = attachmentStaging(account, note, current);
  // Schedule recovery before this editor accepts another file. Ordinary note
  // text stays usable when browser storage is unavailable.
  const recovery = staging.recoverIncomplete().catch(() => {});
  const entries = new Map();
  let unsupported = [], stopped = false, tasks = 0, insertAfter = null, reader;
  const visible = () => !stopped && current();
  const active = entry => visible() && entries.get(entry.ref.attachmentId) === entry;
  const blockAtCaret = () => {
    let node = document.getSelection()?.anchorNode;
    if (!node || !root.contains(node) || node === root) return null;
    while (node.parentNode !== root) node = node.parentNode;
    return node;
  };

  function renderEntry(entry, target, compact = false) {
    // Keep a playing element and keyboard focus while its upload finishes.
    function updateStatus() {
      updateTransfer(target, entry.status, entry.failed && button("Retry", () => queue(entry)));
    }
    const { ref, url, mime } = entry;
    if (target.dataset.original === (url || "") && target.dataset.label === ref.label) {
      updateStatus();
      return;
    }
    target.dataset.original = url || "";
    target.dataset.label = ref.label;
    const { title, actions } = attachmentCard(target, { label: ref.label, type: mime, size: entry.file?.size, url, compact });
    if (url) {
      if (mime === "application/pdf") {
        title.href = url;
        title.target = "_blank";
        title.rel = "noopener noreferrer";
        title.setAttribute("aria-label", "Open " + ref.label);
      }
      const link = document.createElement("a");
      link.href = url;
      link.download = displayName(entry.file.name);
      link.textContent = "Download";
      link.setAttribute("aria-label", "Download " + ref.label);
      actions.append(link);
    }
    updateStatus();
    if (!compact) actions.append(button("Remove", () => {
      if (active(entry)) change(doc => ({ ...doc, blocks: doc.blocks.filter(block => block.attachmentId !== ref.attachmentId) }), "Remove attachment");
    }));
  }

  function paint(entry) {
    if (!active(entry)) return;
    if (entry.target) renderEntry(entry, entry.target);
    if (entry.indexTarget?.isConnected) renderEntry(entry, entry.indexTarget, true);
  }

  async function prepareRestore(ids, valid) {
    const files = new Map();
    const loaded = new Map(Array.from(entries.values(), entry => [entry.id, entry.file]));
    for (const id of ids) {
      if (!visible() || !valid()) throw new Error("The note changed during restore.");
      try {
        const file = loaded.get(id) || (await staging.read(id))?.file ||
          await (await originals(() => visible() && valid())).read(id, events.signal);
        files.set(id, file);
      } catch (error) {
        throw new Error("The original attachment couldn’t be recovered. Your current note is still open. Try restoring again.", { cause: error });
      }
    }
    return files;
  }
  async function load(entry) {
    const staged = await staging.read(entry.id);
    if (!active(entry)) return;
    const file = staged?.file || entry.file || await (await originals(() => active(entry))).read(entry.id, events.signal);
    if (!active(entry)) return;
    const mime = await previewType(file);
    if (!active(entry)) return;
    if (!entry.url) entry.url = URL.createObjectURL(file.slice(0, file.size, mime));
    entry.file = file;
    entry.mime = mime;
    entry.status = staged ? "Uploading…" : "";
    paint(entry);
    if (staged) {
      await staging.retain(entry.id, () => originals(() => active(entry)), events.signal, file);
      window.dispatchEvent(new CustomEvent("arbor-storage-changed", { detail: { reason: "attachment" } }));
      entry.status = "";
    }
  }
  function drain() {
    if (!visible()) return;
    for (const entry of entries.values()) {
      if (tasks >= 3) return;
      if (!entry.queued || entry.loading) continue;
      entry.queued = false;
      entry.loading = true;
      tasks++;
      load(entry).catch(error => {
        entry.failed = true;
        entry.status = entry.url ? transferProblem(error) : "Original unavailable";
        const delay = entry.url && retryDelay(error, entry.attempts || 0);
        if (delay && active(entry)) {
          entry.attempts = (entry.attempts || 0) + 1;
          entry.retryTimer = setTimeout(() => queue(entry), delay);
        }
      }).finally(() => {
        tasks--;
        entry.loading = false;
        paint(entry);
        drain();
      });
    }
  }
  function queue(entry) {
    if (!active(entry) || entry.loading) return;
    clearTimeout(entry.retryTimer);
    entry.failed = false;
    entry.queued = true;
    entry.status = entry.url ? "Waiting to upload" : "Loading original…";
    paint(entry);
    drain();
  }

  function forget(key, entry) {
    clearTimeout(entry.retryTimer);
    if (entry.url) URL.revokeObjectURL(entry.url);
    entries.delete(key);
  }
  function edited() {
    // Backspace or a range deletion can remove an inline block directly.
    for (const [key, entry] of entries) {
      if (!root.contains(entry.target)) forget(key, entry);
    }
  }
  function bind(doc, readEditor, restored) {
    if (stopped) return readEditor(doc);
    const read = reader = readEditor(doc);
    unsupported = Array.from(root.querySelectorAll("[data-attachment-id]"))
      .filter(node => !identity.test(node.dataset.attachmentId) || node.parentNode !== root)
      .map(node => node.textContent);
    const seen = new Set();
    for (const ref of doc.blocks) {
      const parts = ref.type === "attachment" && identity.exec(ref.attachmentId);
      if (!parts) continue;
      seen.add(ref.attachmentId);
      let entry = entries.get(ref.attachmentId);
      if (!entry) {
        entry = { id: parts[2], ref, queued: true, status: "Loading original…" };
        entries.set(ref.attachmentId, entry);
      }
      if (restored?.has(entry.id)) entry.file = restored.get(entry.id);
      entry.ref = ref;
      entry.target = root.querySelector('[data-attachment-id="' + CSS.escape(ref.attachmentId) + '"]');
      if (entry.target) {
        entry.target.classList.add("note-attachment-item");
        renderEntry(entry, entry.target);
      }
    }
    for (const [key, entry] of entries) if (!seen.has(key)) forget(key, entry);
    drain();
    return read;
  }

  async function ingest(list, point) {
    // Each file is durable before its reference becomes part of the note.
    await recovery;
    for (const file of list) {
      if (!visible()) return;
      const mime = await previewType(file);
      if (!visible()) return;
      const id = crypto.randomUUID(), attachmentId = prefix + family(mime) + ":" + id;
      await staging.add(id, file, mime);
      if (!visible()) {
        if (current()) await staging.confirmed(id);
        return;
      }
      const ref = { type: "attachment", attachmentId, label: displayName(file.name) };
      let at;
      change(doc => {
        const blocks = doc.blocks.slice();
        at = reader.afterBlock(point) ?? blocks.length;
        blocks.splice(at, 0, ref);
        return { ...doc, blocks };
      }, "Attach " + ref.label);
      point = root.querySelector('[data-attachment-id="' + CSS.escape(attachmentId) + '"]') || root.children[Math.max(at - 1, 0)];
    }
  }

  function add(list, point) { void ingest(Array.from(list), point).catch(error => { if (visible()) notice(error.message); }); }
  const listen = (el, name, fn, capture = false) => el.addEventListener(name, fn, { signal: events.signal, capture });
  listen(attach, "pointerdown", () => { insertAfter = blockAtCaret(); });
  listen(attach, "click", () => { insertAfter ||= blockAtCaret(); picker.click(); });
  listen(picker, "change", () => { add(picker.files, insertAfter); insertAfter = null; picker.value = ""; });
  listen(root, "paste", event => {
    if (event.clipboardData?.files.length) { event.preventDefault(); event.stopImmediatePropagation(); add(event.clipboardData.files, blockAtCaret()); }
  }, true);
  let fileDragDepth = 0;
  const dropFeedback = root.closest(".note-page")?.querySelector("#note-attachment-drop-feedback");
  function clearFileDropTarget() {
    fileDragDepth = 0;
    root.classList.remove("is-file-drop-target");
    if (dropFeedback) dropFeedback.hidden = true;
  }
  listen(root, "dragenter", event => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    fileDragDepth += 1;
    root.classList.add("is-file-drop-target");
    if (dropFeedback) dropFeedback.hidden = false;
  });
  listen(root, "dragleave", () => {
    if (!fileDragDepth) return;
    fileDragDepth -= 1;
    if (!fileDragDepth) clearFileDropTarget();
  });
  listen(root, "dragover", event => {
    if (event.dataTransfer?.types.includes("Files")) {
      event.preventDefault();
      root.classList.add("is-file-drop-target");
    }
  });
  listen(root, "drop", event => {
    clearFileDropTarget();
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    let point = event.target;
    while (point && point.parentNode !== root) point = point.parentNode;
    add(event.dataTransfer.files, point);
  }, true);
  listen(window, "dragleave", event => { if (!event.relatedTarget) clearFileDropTarget(); });
  listen(window, "dragend", clearFileDropTarget);
  listen(window, "online", () => { for (const entry of entries.values()) if (entry.failed) queue(entry); });
  attach.hidden = false;
  return {
    bind, edited, prepareRestore,
    renderIndex(host) {
      if (!visible() || !entries.size) return false;
      host.replaceChildren();
      for (const entry of entries.values()) {
        entry.indexTarget = document.createElement("div");
        entry.indexTarget.className = "note-attachment-item";
        renderEntry(entry, entry.indexTarget, true);
        host.append(entry.indexTarget);
      }
      for (const name of unsupported) {
        const row = document.createElement("div");
        row.textContent = name;
        host.append(row);
      }
      return true;
    },
    close() {
      stopped = true;
      events.abort();
      for (const [key, entry] of entries) forget(key, entry);
      attach.hidden = true;
      picker.value = "";
    }
  };
}
