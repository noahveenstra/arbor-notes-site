import { attachmentIdentity as identity } from "./references.mjs";
import { displayName, family, previewType } from "./original.mjs";
import { attachmentStaging } from "./staging.mjs";

const prefix = "web-asset-v1:";

function button(text, action) {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = text;
  element.addEventListener("click", action);
  return element;
}

export function attachmentEditor({ account, note, current, originals, root, shelf, picker, attach, change, notice }) {
  const events = new AbortController();
  const staging = attachmentStaging(account, note, current);
  // Schedule recovery before this editor accepts another file. Ordinary note
  // text stays usable when browser storage is unavailable.
  const recovery = staging.recoverIncomplete().catch(() => {});
  const entries = new Map();
  let files = [], unsupported = [], stopped = false, tasks = 0, insertAfter = null, anchor;
  const visible = () => !stopped && current();
  const active = entry => visible() && entries.get(entry.ref.attachmentId) === entry;
  const blockAtCaret = () => {
    let node = document.getSelection()?.anchorNode;
    if (!node || !root.contains(node) || node === root) return null;
    while (node.parentNode !== root) node = node.parentNode;
    return node;
  };
  function layout() {
    const first = root.firstElementChild;
    if (first !== anchor) {
      if (anchor) { size.unobserve(anchor); anchor.classList.remove("attachment-title-anchor"); }
      anchor = first;
      if (anchor) size.observe(anchor);
    }
    if (shelf.hidden) {
      anchor?.classList.remove("attachment-title-anchor");
      root.style.removeProperty("--attachment-space");
      return;
    }
    if (!anchor || !shelf.offsetParent || !root.isConnected) return;
    const zoom = root.offsetWidth ? root.getBoundingClientRect().width / root.offsetWidth : 1;
    const height = shelf.getBoundingClientRect().height;
    const above = !anchor.matches("p,h1,h2,h3,h4,h5,h6") || !anchor.textContent.trim();
    anchor.classList.add("attachment-title-anchor");
    anchor.toggleAttribute("data-files-first", above);
    root.style.setProperty("--attachment-space", (height + 8) / (zoom || 1) + "px");
    const box = anchor.getBoundingClientRect(), parent = shelf.offsetParent.getBoundingClientRect();
    const parentScale = parent.width / shelf.offsetParent.offsetWidth || 1;
    shelf.style.top = ((above ? box.top : box.bottom - height - 8) - parent.top) / parentScale + "px";
    shelf.style.left = (box.left - parent.left) / parentScale + "px";
    shelf.style.width = box.width / parentScale + "px";
  }
  const size = new ResizeObserver(layout);
  size.observe(root);
  size.observe(shelf);

  function renderEntry(entry, target, compact = false) {
    // Keep a playing element and keyboard focus while its upload finishes.
    function updateStatus() {
      target.querySelector(".attachment-transfer")?.remove();
      if (!entry.status && !entry.failed) return;
      const transfer = document.createElement("small");
      transfer.className = "attachment-transfer";
      transfer.textContent = entry.status;
      if (entry.failed) transfer.append(" ", button("Retry", () => queue(entry)));
      target.append(transfer);
    }
    const { ref, url, mime } = entry;
    if (target.dataset.original === (url || "") && target.dataset.label === ref.label) {
      updateStatus();
      return;
    }
    target.dataset.original = url || "";
    target.dataset.label = ref.label;
    target.replaceChildren();
    const label = document.createElement("span");
    label.textContent = ref.label;
    target.append(label);
    if (url) {
      if (!compact && /^(image|audio|video)\//u.test(mime)) {
        const kind = family(mime);
        const media = document.createElement(kind === "image" ? "img" : kind);
        if (kind === "image") media.alt = ref.label;
        else { media.controls = true; media.preload = "metadata"; }
        media.src = url;
        target.prepend(media);
      }
      if (mime === "application/pdf") {
        const open = document.createElement("a");
        open.href = url;
        open.target = "_blank";
        open.rel = "noopener noreferrer";
        open.textContent = "Open PDF";
        open.setAttribute("aria-label", "Open " + ref.label);
        target.append(open);
      }
      const link = document.createElement("a");
      link.href = url;
      link.download = displayName(entry.file.name);
      link.textContent = "Download";
      link.setAttribute("aria-label", "Download " + ref.label);
      target.append(link);
    }
    updateStatus();
    if (!compact) target.append(button("Remove", () => {
      if (active(entry)) change(doc => ({ ...doc, blocks: doc.blocks.filter(block => block.attachmentId !== ref.attachmentId) }), "Remove attachment");
    }));
  }

  function paint(entry) {
    if (!active(entry)) return;
    if (entry.target) renderEntry(entry, entry.target);
    if (entry.indexTarget?.isConnected) renderEntry(entry, entry.indexTarget, true);
    layout();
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
    entry.status = staged ? "Waiting to upload" : "";
    paint(entry);
    if (staged) {
      await staging.retain(entry.id, () => originals(() => active(entry)), events.signal, file);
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
      load(entry).catch(() => {
        entry.failed = true;
        entry.status = entry.url ? "Upload pending" : "Original unavailable";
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
    entry.failed = false;
    entry.queued = true;
    entry.status = entry.url ? "Waiting to upload" : "Loading original…";
    paint(entry);
    drain();
  }

  function forget(key, entry) {
    if (entry.url) URL.revokeObjectURL(entry.url);
    entries.delete(key);
  }
  function edited() {
    // Backspace or a range deletion can remove an inline block directly.
    for (const [key, entry] of entries) {
      if (!files.includes(entry.ref) && !root.contains(entry.target)) forget(key, entry);
    }
    layout();
  }
  function bind(doc, readEditor, restored) {
    if (stopped) return readEditor(doc);
    files = doc.blocks.filter(block => {
      const type = block.type === "attachment" && identity.exec(block.attachmentId)?.[1];
      return type === "file" || type === "audio";
    });
    const visibleDoc = { ...doc, blocks: doc.blocks.filter(block => !files.includes(block)) };
    const read = readEditor(visibleDoc);
    unsupported = Array.from(root.querySelectorAll("[data-attachment-id]"))
      .filter(node => !identity.test(node.dataset.attachmentId) || node.parentNode !== root)
      .map(node => node.textContent);
    const seen = new Set();
    shelf.replaceChildren();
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
      if (files.includes(ref)) {
        entry.target = document.createElement("div");
        shelf.append(entry.target);
      } else entry.target = root.querySelector('[data-attachment-id="' + CSS.escape(ref.attachmentId) + '"]');
      if (entry.target) {
        entry.target.classList.add("note-attachment-item");
        renderEntry(entry, entry.target);
      }
    }
    for (const [key, entry] of entries) if (!seen.has(key)) forget(key, entry);
    shelf.hidden = files.length === 0;
    layout();
    drain();
    return () => ({ ...doc, blocks: [...read().blocks, ...files] });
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
        at = point?.parentNode === root ? [...root.children].indexOf(point) + 1 : blocks.length - files.length;
        if (family(mime) === "file" || family(mime) === "audio") blocks.push(ref);
        else blocks.splice(at, 0, ref);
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
  listen(root, "dragover", event => { if (event.dataTransfer?.types.includes("Files")) event.preventDefault(); });
  listen(root, "drop", event => {
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    let point = event.target;
    while (point && point.parentNode !== root) point = point.parentNode;
    add(event.dataTransfer.files, point);
  }, true);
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
      size.disconnect();
      for (const entry of entries.values()) if (entry.url) URL.revokeObjectURL(entry.url);
      entries.clear();
      shelf.replaceChildren();
      shelf.hidden = attach.hidden = true;
      picker.value = "";
    }
  };
}
