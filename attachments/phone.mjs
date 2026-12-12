import { attachmentCard, updateTransfer } from "./card.mjs";
import { displayName, previewType } from "./original.mjs";
import { openPrivateAttachmentOriginals } from "../private-rich-notes.mjs";

export function phoneAttachments({ note, legacy, current, host, index, changed }) {
  const controller = new AbortController(), signal = controller.signal;
  const active = () => !signal.aborted && current();
  const entries = new Map();
  let busy = false, last = 0;
  function button(label, run) {
    const el = document.createElement("button");
    el.type = "button";
    el.textContent = label;
    el.onclick = run;
    return el;
  }
  function paint(entry, node, compact) {
    const { actions } = attachmentCard(node, { label:displayName(entry.file.name), type:entry.mime || "",
      size:entry.file.size, url:entry.url, compact });
    if (entry.url) {
      const link = document.createElement("a");
      link.href = entry.url;
      link.download = displayName(entry.file.name);
      link.textContent = "Download";
      link.setAttribute("aria-label", "Download " + link.download);
      actions.append(link);
    } else if (entry.loading) updateTransfer(node, "Loading original…");
    else {
      if (entry.failed) updateTransfer(node, "Original unavailable");
      actions.append(button(entry.failed ? "Retry" : "Load original", () => load(entry)));
    }
  }
  function draw(entry) {
    if (!active() || entries.get(entry.file.id) !== entry) return;
    paint(entry,entry.node,false);
    paint(entry,entry.index,true);
  }
  async function load(entry) {
    if (!active() || entry.loading || entry.url) return;
    entry.loading = true;
    draw(entry);
    try {
      const file = await entry.store.read(entry.file.id, signal, entry.file);
      const type = await previewType(file);
      if (!active() || entries.get(entry.file.id) !== entry) return;
      entry.mime = type;
      entry.url = URL.createObjectURL(file.slice(0,file.size,type));
    } catch { entry.failed = true; }
    finally { entry.loading = false; draw(entry); }
  }
  function clear() {
    for (const entry of entries.values()) if (entry.url) URL.revokeObjectURL(entry.url);
    entries.clear();
    host.replaceChildren();
    index.replaceChildren();
    host.hidden = index.hidden = true;
  }
  async function refresh() {
    if (!active()) { if (!signal.aborted) clear(); return; }
    if (busy || document.hidden || !navigator.onLine || Date.now()-last < 15000) return;
    busy = true;
    last = Date.now();
    try {
      const store = await openPrivateAttachmentOriginals(note, active, { legacy });
      if (!active() || !store) return;
      const files = store.files;
      if (entries.size && files.length === entries.size && files.every(f => entries.get(f.id)?.file.digest === f.digest)) return;
      if (!files.length && index.hidden) return;
      clear();
      for (const file of files) {
        const node = document.createElement("div"), item = document.createElement("div");
        node.className = item.className = "note-attachment-item";
        const entry = { node, index:item, file, store };
        entries.set(file.id,entry);
        host.append(node);
        index.append(item);
        draw(entry);
      }
      host.hidden = index.hidden = !files.length;
      changed();
      let budget = 24 * 1024 * 1024;
      for (const entry of entries.values()) {
        if (!active()) break;
        if (entry.file.size <= Math.min(budget, 12 * 1024 * 1024) && /^(audio|image)\//.test(entry.file.type)) {
          budget -= entry.file.size;
          await load(entry);
        }
      }
    } catch {
      if (!active() || entries.size) return;
      index.hidden = false;
      index.replaceChildren(button("Retry loading phone attachments", () => { last = 0; void refresh(); }));
      changed();
    } finally { busy = false; }
  }
  window.addEventListener("focus",refresh,{signal});
  window.addEventListener("online", () => { last = 0; void refresh(); }, {signal});
  document.addEventListener("visibilitychange",refresh,{signal});
  void refresh();
  // A phone can publish the note before the recording finishes uploading.
  // Check once more while it remains open, then refresh on focus or About.
  const retry = setTimeout(refresh, 45000);
  return {refresh, close() { clearTimeout(retry); controller.abort(); clear(); }};
}
