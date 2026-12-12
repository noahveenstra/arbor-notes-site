import { decodeDocument } from "../rich-document/writer.mjs";
import { richSourceText } from "../filing-text.mjs";
import { attachmentIdentity } from "../attachments/references.mjs";

const MiB = 1024 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

// The snapshot reader emits each record's assets immediately before its JSON.
// Never hold a whole library or let a large file crowd out the text budget.
export function stagePreview(signal) {
  const parts = new Map(), files = new Map(), folders = new Map(), notes = [];
  let pendingSize = 0, noteBytes = 0, fileBytes = 0, total = 0, originals = 0, unknown = 0;
  function clear() {
    notes.length = 0;
    parts.clear();
    files.clear();
    folders.clear();
    signal.removeEventListener("abort", clear);
  }
  signal.addEventListener("abort", clear, { once: true });

  function asset(ref) {
    if (!Number.isSafeInteger(ref?.size) || ref.size < 0 || ref.size > 8 * MiB || !ref.parts?.length || ref.parts.length > parts.size) return;
    const data = new Uint8Array(ref.size);
    let offset = 0;
    for (const [index, id] of ref.parts.entries()) {
      const item = parts.get(id);
      if (!item || item.part !== index || item.parts !== ref.parts.length) return;
      data.set(item.bytes, offset);
      offset += item.bytes.length;
    }
    if (offset === ref.size) return data;
  }

  function stageRecord({ zoneID, record }, length) {
    const { recordType, recordName, fields } = record;
    const value = name => fields[name]?.value;
    if (recordType === "ArborAttachmentAssetV1") {
      originals++;
      if (files.size >= 512 || fileBytes + length + pendingSize > 16 * MiB) return;
      const meta = JSON.parse(value("metadataJSON"));
      const ref = value("asset");
      if (recordName !== "original-" + meta.note + "-" + meta.id || meta.digest !== ref.sha256 ||
          typeof meta.name !== "string" || meta.size !== ref.size) return;
      const bytes = asset(ref);
      if (!bytes) return;
      fileBytes += length + bytes.length;
      files.set(recordName, { name: meta.name, bytes });
      return;
    }
    if (recordType === "CD_NoteFolder") {
      if (folders.size < 5000 && noteBytes + length <= 16 * MiB) {
        folders.set(value("CD_id"), { name: value("CD_name"), parent: value("CD_parentID") });
        noteBytes += length;
      }
      return;
    }
    const native = recordType === "CD_CapturedNote";
    if (!native && (recordType !== "ArborNote" || value("bodyStorageRaw") === "deleted")) return;
    total++;
    if (notes.length >= 5000 || noteBytes + length + pendingSize > 16 * MiB) return;

    const rich = zoneID.zoneName === "ArborRichDocuments-v1";
    let inline = value(native ? "CD_text" : "body");
    if (value("bodyStorageRaw") === "inline" && inline == null &&
        value("contentFingerprint") === "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855") inline = "";
    const ref = value(native ? "CD_text_ckAsset" : "bodyAsset");
    const fromFile = native ? !inline && ref : ["rich-v1-asset", "asset"].includes(value("bodyStorageRaw"));
    const bytes = fromFile ? asset(ref) : typeof inline === "string" && encoder.encode(inline);
    if (!bytes) return;
    const projection = rich && richSourceText(decodeDocument(bytes));
    const text = rich ? projection.body : decoder.decode(bytes);
    const path = String(value("relativePath") || "");
    const folder = path.replace(/^Archive\//iu, "").split("/").slice(0, -1).join("/");
    const archived = value(native ? "CD_archivedAt" : "archivedAt") != null || /^Archive\//iu.test(path);
    const title = value(native ? "CD_userTitle" : "userTitle") || text.slice(0, 120).split(/\r?\n/u)[0].trim() || "Untitled";
    const attachments = new Set();
    for (const { id } of projection?.attachments || []) {
      const match = attachmentIdentity.exec(id);
      if (match) attachments.add("original-" + value("noteUUID") + "-" + match[2]);
    }
    noteBytes += length + pendingSize;
    notes.push({ title, text, archived, folder, nativeFolder: value("CD_folderID"), attachments });
  }

  function onItem(item) {
    if (signal.aborted) return;
    if (item.kind === "asset") {
      pendingSize += item.bytes.length;
      if (pendingSize <= 8 * MiB && parts.size < 32) parts.set(item.id, item);
      return;
    }
    // A format we cannot preview must not break verification or change the copy.
    let data;
    try { data = JSON.parse(decoder.decode(item.bytes)); }
    catch { unknown++; }
    try { if (data) stageRecord(data, item.bytes.length); }
    catch { /* Coverage below counts unrenderable records separately. */ }
    parts.clear();
    pendingSize = 0;
  }

  function publish(parent, current) {
    if (signal.aborted || !current()) return;
    const linked = new Set();
    for (const note of notes) {
      let id = note.nativeFolder;
      const names = [];
      while (id && names.length < 64) {
        const folder = folders.get(id);
        if (!folder) break;
        names.unshift(folder.name);
        id = folder.parent;
      }
      if (note.nativeFolder) note.folder = (id ? "…/" : "") + names.join("/");
      for (const name of note.attachments) if (files.has(name)) linked.add(name);
    }
    for (const id of files.keys()) if (!linked.has(id)) files.delete(id);
    const coverage = document.createElement("small");
    coverage.textContent = "Preview available for " + notes.length + " of " + total + " note records, including " +
      notes.filter(note => note.archived).length + " archived. " +
      files.size + " of " + originals + " original " + (originals === 1 ? "file" : "files") + " linked for download.";
    if (unknown) coverage.textContent += " " + unknown + " other records couldn’t be read.";
    if (notes.length < total || files.size < originals) {
      coverage.textContent += " Preview skips unsupported records and unlinked files. Limits are 5,000 notes, 512 files, 8 MiB per item and 16 MiB each for notes and files.";
    }
    parent.append(coverage);
    if (!notes.length) return;
    const browse = document.createElement("button");
    browse.type = "button";
    browse.className = "primary";
    browse.textContent = "Browse saved copy";
    browse.onclick = () => {
      if (signal.aborted || !current()) return;
      parent.replaceChildren(coverage);
      render(parent, notes, files, current, signal);
    };
    parent.append(browse);
  }
  return { onItem, publish, clear };
}

function render(parent, notes, files, current, signal) {
  const search = document.createElement("input");
  search.type = "search";
  search.placeholder = "Search saved notes and folders";
  search.setAttribute("aria-label", search.placeholder);
  search.autocomplete = "off";
  search.spellcheck = false;
  const list = document.createElement("select");
  list.setAttribute("aria-label", "Saved notes");
  list.size = 4;
  const status = document.createElement("small");
  status.setAttribute("role", "status");
  const detail = document.createElement("article");
  detail.setAttribute("aria-label", "Saved note");
  const information = document.createElement("small");
  information.textContent = "Read-only plain text. Formatting stays in the saved copy. Downloads are unencrypted and remain on this device.";
  parent.append(search, list, status, detail, information);
  function select() {
    detail.replaceChildren();
    if (signal.aborted || !current() || list.selectedIndex === -1) return;
    const note = notes[Number(list.value)];
    const name = document.createElement("strong");
    name.textContent = note.title;
    const location = document.createElement("small");
    location.textContent = (note.archived ? "Archived · " : "") + (note.folder || "Unfiled");
    const text = document.createElement("pre");
    text.dir = "auto";
    text.tabIndex = 0;
    text.textContent = note.text;
    if (note.title !== note.text.split(/\r?\n/u, 1)[0].trim()) detail.append(name);
    detail.append(location, text);
    for (const id of note.attachments) {
      const file = files.get(id);
      if (!file) continue;
      const download = document.createElement("button");
      download.type = "button";
      download.textContent = "Download " + file.name;
      download.onclick = () => {
        if (signal.aborted || !current()) return;
        const link = document.createElement("a");
        link.download = file.name.replace(/[\\/\p{Cc}\p{Cf}]/gu, "_") || "Attachment";
        link.href = URL.createObjectURL(new Blob([file.bytes], { type: "application/octet-stream" }));
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 0);
      };
      detail.append(download);
    }
  }
  function searchNotes() {
    if (signal.aborted || !current()) return;
    const query = search.value.trim().toLowerCase();
    const options = document.createDocumentFragment();
    notes.forEach((note, index) => {
      const label = [note.archived && "Archived", note.folder, note.title].filter(Boolean).join(" · ");
      if (query && !label.toLowerCase().includes(query) && !note.text.toLowerCase().includes(query)) return;
      options.append(new Option(label, String(index)));
    });
    list.replaceChildren(options);
    list.size = Math.min(5, Math.max(list.length, 2));
    list.selectedIndex = list.length ? 0 : -1;
    status.textContent = list.length + (list.length === 1 ? " match" : " matches") + " in this preview";
    select();
  }
  list.onchange = select;
  search.oninput = searchNotes;
  searchNotes();
  search.focus();
}
