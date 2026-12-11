import { maxSharedAttachmentBytes } from "./cloud.mjs";
import { attachmentCard, updateTransfer } from "./card.mjs";
import { attachmentStaging } from "./staging.mjs";
import { displayName, family, previewType, transferProblem, retryDelay } from "./original.mjs";
import { readEditorDocument } from "../shared-note-document.mjs";

const autoPreviewFileBytes = 4 * 1024 * 1024;
const autoPreviewTotalBytes = 15 * 1024 * 1024;
const autoPreviewFileCount = 16;

export function bindSharedAttachments({ body, share, account, store, live, current, notice }) {
  const shelf = document.getElementById("shared-attachment-files");
  const picker = document.getElementById("note-attachment-picker");
  const attach = document.getElementById("note-attach-button");
  const events = new AbortController();
  const signal = events.signal;
  const active = () => !signal.aborted && current();
  const editable = share.permission === "READ_WRITE";
  const sessionKey = JSON.stringify(["shared", share.zoneID.ownerRecordName, share.noteID]);
  const stage = attachmentStaging(account, sessionKey, active);
  const entries = new Map();
  const pending = new Map();
  const uploads = new Set();
  let cursor, refreshing, placement, lastRemoved, removalIsLatest = false, layoutGeneration = 0, writingLocal = 0;
  let autoPreviewBytes = 0, autoPreviewCount = 0, manualDownload = false;
  function listen(target, name, callback, capture = false) {
    target.addEventListener(name, callback, { signal, capture });
  }
  function button(label, action) {
    const control = document.createElement("button");
    control.type = "button";
    control.textContent = label;
    listen(control, "click", () => Promise.resolve().then(action).catch(() => {
      if (active()) notice("Couldn’t complete the attachment action. Check access and try again.");
    }));
    return control;
  }
  function dispose(entry) {
    entry.node.remove();
    if (entry.url) URL.revokeObjectURL(entry.url);
  }
  function disposePending(node) {
    clearTimeout(node.retryTimer);
    if (node.previewURL) URL.revokeObjectURL(node.previewURL);
    node.remove();
  }
  let indexHost;
  function renderIndex(host) {
    if (!active()) return false;
    indexHost = host;
    host.replaceChildren();
    if (!entries.size) return false;
    for (const { row } of entries.values()) {
      const item = document.createElement("div");
      item.className = "about-note-attachment";
      item.textContent = displayName(row.data.name);
      host.append(item);
    }
    return true;
  }
  function updateShelf() {
    shelf.hidden = !shelf.childElementCount;
    if (indexHost?.isConnected && !renderIndex(indexHost)) indexHost.textContent = "No Attachments";
  }
  async function layout() {
    const generation = ++layoutGeneration;
    const cards = [...Array.from(entries.values(), entry => [entry.node, entry.row.data.anchor]),
      ...Array.from(pending.values(), node => [node, node.attachmentAnchor])];
    for (const [card, anchor] of cards) {
      const position = anchor && await live.resolve(anchor).catch(() => null);
      if (!active() || generation !== layoutGeneration) return;
      const node = position && readEditorDocument(body).locate(position.head)[0];
      const line = (node?.nodeType === Node.TEXT_NODE ? node.parentElement : node)?.closest?.("p,li,h1,h2,h3,h4,h5,h6,blockquote,pre");
      const target = line && body.contains(line) ? line : body;
      if (card.parentElement !== target) target.append(card);
    }
    updateShelf();
  }
  function draw(entry) {
    const { row, node } = entry;
    const label = displayName(row.data.name);
    const { title, actions } = attachmentCard(node, { label, type: entry.type || row.data.type, size: row.data.size, url: entry.url });
    if (entry.url) {
      const open = async (event, pdf) => {
        event.preventDefault();
        const tab = pdf ? window.open("about:blank", "_blank") : null;
        if (tab) tab.opener = null;
        try {
          await store.canOpen(row.id, row.tag);
          if (!active() || entries.get(row.id) !== entry) throw new Error("Attachment closed.");
          if (pdf && tab) tab.location.replace(entry.url);
          else {
            const download = document.createElement("a");
            download.href = entry.url; download.download = label;
            document.body.append(download); download.click(); download.remove();
          }
        } catch {
          tab?.close();
          if (active()) notice("This file couldn’t be opened. Check your access and try again.");
        }
      };
      const download = document.createElement("a");
      download.textContent = "Download";
      download.href = "#";
      download.setAttribute("aria-label", "Download " + label);
      listen(download, "click", event => open(event, false));
      actions.append(download);
      if (entry.type === "application/pdf") {
        title.href = "#";
        title.setAttribute("aria-label", "Open " + label);
        listen(title, "click", event => open(event, true));
      }
    } else if (row.data.size > maxSharedAttachmentBytes) {
      const message = document.createElement("span");
      message.textContent = "Attachment exceeds the Web download limit.";
      actions.append(message);
    } else if (!entry.loading) {
      actions.append(button(entry.failed ? "Retry download" : "Download", async () => {
        if (manualDownload || !active()) return;
        manualDownload = true;
        let url;
        try {
          await store.canOpen(row.id, row.tag);
          const file = await store.read(row.id, signal);
          if (!active() || entries.get(row.id) !== entry) return;
          url = URL.createObjectURL(file.slice(0, file.size, "application/octet-stream"));
          const download = document.createElement("a");
          download.href = url;
          download.download = label;
          document.body.append(download);
          download.click();
          download.remove();
        } finally {
          if (url) {
            // The browser takes ownership of the download after the click.
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }
          manualDownload = false;
        }
      }));
    }
    if (editable) actions.append(button("Remove", async () => {
      const changed = await store.setRemoved(row.id, row.tag, true);
      if (!active()) return;
      lastRemoved = changed; removalIsLatest = true;
      apply(changed);
    }));
  }
  let loading = 0;
  function drain() {
    for (const entry of entries.values()) {
      if (!active() || loading >= 3) return;
      const size = entry.row.data.size;
      if (!entry.url && !entry.loading && !entry.failed && size <= autoPreviewFileBytes &&
          autoPreviewBytes + size <= autoPreviewTotalBytes && autoPreviewCount < autoPreviewFileCount) {
        autoPreviewBytes += size;
        autoPreviewCount++;
        void load(entry);
      }
    }
  }
  async function load(entry) {
    if (entry.loading || !active()) return;
    loading++; entry.loading = true; entry.failed = false;
    try {
      const file = await store.read(entry.row.id, signal);
      const type = await previewType(file);
      if (!active() || entries.get(entry.row.id) !== entry) return;
      entry.type = type;
      entry.url = URL.createObjectURL(file.slice(0, file.size, type));
    } catch { entry.failed = true; }
    finally {
      loading--; entry.loading = false;
      if (active() && entries.get(entry.row.id) === entry) draw(entry);
      drain();
    }
  }
  async function undoRemoval() {
    const row = lastRemoved;
    if (!row) return;
    const changed = await store.setRemoved(row.id, row.tag, false);
    if (active()) apply(changed);
  }
  const undo = button("Undo removal", undoRemoval);
  function apply(row) {
    const old = entries.get(row.id);
    if (old && row.tag && row.tag === old.row.tag) return;
    if (old) { dispose(old); entries.delete(row.id); }
    if (row.id === lastRemoved?.id) {
      if (row.data?.removed && row.tag === lastRemoved.tag && row.modifiedBy === account) shelf.append(undo);
      else { lastRemoved = null; undo.remove(); }
    }
    if (!row.deleted && !row.data.removed) {
      const node = document.createElement("span");
      node.contentEditable = "false"; node.dataset.sharedAttachment = row.id;
      node.className = "note-attachment-item";
      const entry = { row, node };
      entries.set(row.id, entry); shelf.append(node); draw(entry);
      drain();
    }
    updateShelf(); void layout();
  }
  async function refreshChanges() {
    let more;
    do {
      let page;
      try { page = await store.changes(cursor); }
      catch (error) {
        if (!cursor || !["CHANGE_TOKEN_EXPIRED", "SYNC_TOKEN_EXPIRED"].includes(error.code)) throw error;
        cursor = undefined;
        for (const entry of entries.values()) dispose(entry);
        entries.clear(); lastRemoved = null; undo.remove(); updateShelf();
        more = true;
        continue;
      }
      if (!active()) return;
      for (const row of page.rows) apply(row);
      cursor = page.cursor;
      more = page.more;
    } while (more && active());
    await layout();
  }
  function refresh() {
    if (active()) refreshing ||= refreshChanges().then(() => {
      if (active() && refreshError.isConnected) { refreshError.remove(); updateShelf(); }
    }).catch(() => {
      if (active() && !refreshError.isConnected) { shelf.append(refreshError); updateShelf(); }
    }).finally(() => { refreshing = null; });
    return refreshing;
  }
  const refreshError = button("Retry loading attachments", refresh);
  async function upload(id) {
    if (!active() || uploads.has(id)) return;
    uploads.add(id);
    try {
      await navigator.locks.request("arbor.sharedAttachment." + JSON.stringify([account, sessionKey, id]), { signal }, async () => {
        const staged = await stage.read(id);
        if (!staged || !active()) return;
        const node = pending.get(id) || document.createElement("div");
        clearTimeout(node.retryTimer);
        pending.set(id, node);
        node.className = "note-attachment-item";
        node.contentEditable = "false"; node.dataset.sharedAttachment = id; node.attachmentAnchor = staged.anchor;
        if (!node.firstChild) {
          if (family(staged.file.type) !== "file") node.previewURL = URL.createObjectURL(staged.file);
          attachmentCard(node, { label: displayName(staged.file.name), type: staged.file.type, size: staged.file.size, url: node.previewURL });
        }
        updateTransfer(node, "Uploading…");
        shelf.append(node); await layout();
        const row = await store.save(id, staged.file, staged.file.type, staged.anchor, signal);
        if (!active()) return;
        await stage.confirmed(id);
        if (active()) {
          pending.delete(id);
          disposePending(node);
          apply(row);
          window.dispatchEvent(new CustomEvent("arbor-storage-changed", { detail: { reason: "attachment" } }));
        }
      });
    } catch (error) {
      if (active() && pending.has(id)) {
        const node = pending.get(id);
        updateTransfer(node, transferProblem(error), button("Retry", () => upload(id)));
        const delay = retryDelay(error, node.attempts || 0);
        if (delay) {
          node.attempts = (node.attempts || 0) + 1;
          node.retryTimer = setTimeout(() => upload(id), delay);
        }
      }
    } finally { uploads.delete(id); }
  }
  async function ingest(files, selection) {
    writingLocal++;
    try {
      const anchor = selection && await live.anchor(selection);
      for (const file of files) {
        if (!active()) return;
        const id = crypto.randomUUID();
        await stage.add(id, file, await previewType(file), anchor);
        if (active()) void upload(id);
      }
    } catch { if (active()) notice("Couldn’t save the attachment in this browser. Try adding the file again."); }
    finally { writingLocal--; }
  }
  if (editable) {
    attach.hidden = false;
    const selection = () => readEditorDocument(body).selection();
    listen(attach, "pointerdown", () => { placement = selection(); });
    listen(attach, "click", () => picker.click());
    listen(picker, "change", () => {
      void ingest([...picker.files], placement); picker.value = ""; placement = null;
    });
    listen(body, "paste", event => {
      if (!event.clipboardData?.files.length) return;
      event.preventDefault(); event.stopImmediatePropagation();
      void ingest([...event.clipboardData.files], selection());
    }, true);
    listen(body, "dragover", event => { if (event.dataTransfer?.types.includes("Files")) event.preventDefault(); });
    listen(body, "drop", event => {
      if (!event.dataTransfer?.files.length) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const caret = document.caretPositionFromPoint?.(event.clientX, event.clientY);
      const range = caret ? null : document.caretRangeFromPoint?.(event.clientX, event.clientY);
      const node = caret?.offsetNode || range?.startContainer;
      let position = selection();
      if (node && body.contains(node)) {
        const offset = readEditorDocument(body).at(node, caret?.offset ?? range.startOffset);
        position = { anchor: offset, head: offset, anchorAffinity: -1, headAffinity: -1 };
      }
      void ingest([...event.dataTransfer.files], position);
    }, true);
    const resume = () => stage.pendingIDs().then(ids => { if (active()) ids.forEach(id => void upload(id)); }).catch(() => {});
    listen(window, "online", resume); void resume();
  }
  return {
    refresh, renderIndex,
    async publication() {
      if (writingLocal || pending.size || uploads.size) throw new Error("Wait for pending attachments before publishing.");
      const selected = new Map();
      let token, more;
      do {
        const page = await store.changes(token);
        for (const row of page.rows) {
          if (row.deleted || row.data.removed) selected.delete(row.id);
          else selected.set(row.id, row);
        }
        token = page.cursor; more = page.more;
      } while (more && active());
      if (!active()) throw new Error("The shared note changed.");
      const files = [];
      for (const { id, data } of selected.values()) {
        const position = data.anchor && await live.resolve(data.anchor);
        files.push({ id, name: data.name, size: data.size, digest: data.digest, type: data.type, offset: position?.head || 0 });
      }
      return { files, async read(id) {
        await store.canOpen(id, selected.get(id).tag);
        return store.read(id, signal);
      } };
    },
    textChanged() { removalIsLatest = false; },
    undoIfLatest() {
      if (!editable || !removalIsLatest || !lastRemoved || !active()) return false;
      void undoRemoval().catch(() => { if (active()) notice("Couldn’t undo the attachment removal. Check access and try again."); });
      return true;
    },
    canLeave: () => writingLocal === 0,
    close() {
      events.abort();
      for (const entry of entries.values()) dispose(entry);
      entries.clear();
      for (const node of pending.values()) disposePending(node);
      pending.clear();
      shelf.replaceChildren();
      shelf.hidden = true;
      picker.value = ""; attach.hidden = true;
    },
  };
}
