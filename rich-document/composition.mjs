import { decodeDocument, encodeDocument, portableMarkdown } from "./writer.mjs";
export { editableDocument } from "./editor.mjs";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const empty = { format: "arbor.rich-text", version: 1, blocks: [{ type: "paragraph", runs: [] }] };

function preview(document) {
  const lines = [];
  function visit(block) {
    if (block.runs) lines.push(block.runs.map(run => run.text).join(""));
    else if (block.blocks) block.blocks.forEach(visit);
    else if (block.items) block.items.forEach(item => item.blocks.forEach(visit));
    else lines.push(block.label || block.text || "");
  }
  document.blocks.forEach(visit);
  return lines.join("\n").trim();
}

// Only notes created under this control enter this browser's catalogue. Both
// the cache and the unsent body use the existing sign-out purge prefix.
export function compositionLibrary({ owner, current, store, notice, changed }) {
  const prefix = "arbor.web.draft.rich-v1." + encodeURIComponent(owner) + ".";
  const notes = new Map();
  const handles = new Map();
  const replays = new Map();
  function check() {
    if (!current()) throw new Error("The rich-note account changed.");
  }
  function remember(row, doc) {
    const name = "rich-note-" + row.id;
    const text = preview(doc);
    notes.set(name, { rich: true, recordName: name, title: text.split("\n")[0]?.slice(0, 180) || "Untitled",
      preview: text.slice(0, 240), folderPath: row.folder || "", createdAt: new Date(row.created), modifiedAt: new Date(row.modified) });
  }
  function persist(row) {
    check();
    localStorage.setItem(prefix + row.id, JSON.stringify(row));
  }
  function loadIndex() {
    check();
    notes.clear();
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      const row = JSON.parse(localStorage.getItem(key));
      if (key !== prefix + row.id) throw new Error("The rich-note journal has an invalid identity.");
      remember(row, decodeDocument(encoder.encode(row.draft)));
    }
  }
  loadIndex();

  // Hold one origin-wide writer lease through read, edit and acknowledged save.
  // A remote device can still race us. The cloud writer compares the exact
  // opened revision and bytes, and a rejected save leaves that base on disk.
  async function open(id, newFolder) {
    check();
    if (!navigator.locks) throw new Error("This browser cannot protect concurrent rich-note drafts.");
    let release;
    const lifetime = new Promise(resolve => { release = resolve; });
    let finished;
    return new Promise((resolve, reject) => {
      finished = navigator.locks.request(prefix + id, { ifAvailable: true }, async lock => {
        if (!lock) throw new Error("This rich note is already open in another tab.");
        check();
        let row = JSON.parse(localStorage.getItem(prefix + id));
        if (newFolder !== undefined) {
          if (row) throw new Error("A rich note already uses this ID.");
          const time = Date.now();
          row = { id, folder: newFolder, created: time, modified: time, base: null, revision: null,
            draft: decoder.decode(encodeDocument(empty)) };
          persist(row);
        } else if (!row || row.id !== id) throw new Error("This rich note is unavailable.");
        if (!row.sending && row.base === row.draft && navigator.onLine) {
          const fresh = await store.read(id);
          check();
          if (fresh === null) throw new Error("The rich note was removed from iCloud. Its cached copy is retained.");
          if (fresh) {
            row.base = row.draft = decoder.decode(fresh.body);
            row.revision = fresh.revision;
            persist(row);
          }
        }
        check();
        const loaded = decodeDocument(encoder.encode(row.draft));
        remember(row, loaded);
        let timer, flight, closing = false;
        async function drain() {
          while (current() && navigator.onLine && (row.sending || row.base !== row.draft)) {
            // Keep the exact submission across a crash or missing acknowledgement.
            // Later typing may have already advanced the draft beyond these bytes.
            const submitted = row.sending || row.draft;
            if (!row.sending) {
              persist({ ...row, sending: submitted });
              row.sending = submitted;
            }
            const bytes = encoder.encode(submitted);
            const confirmed = row.revision
              ? await store.save({ id, revision: row.revision, format: "arbor.rich-text", body: encoder.encode(row.base) }, bytes)
              : await store.create(id, bytes);
            check();
            row.revision = confirmed.revision;
            row.base = decoder.decode(confirmed.body);
            delete row.sending;
            persist(row);
          }
        }
        function sync() {
          clearTimeout(timer);
          if (!flight) flight = drain().catch(error => {
            if (current()) notice(error.message);
          }).finally(() => { flight = null; });
          return flight;
        }
        const handle = {
          id, document: loaded,
          edit(doc) {
            check();
            if (closing) throw new Error("The rich note is closing.");
            const draft = decoder.decode(encodeDocument(doc));
            if (row.draft === draft) return;
            const next = { ...row, draft, modified: Date.now() };
            persist(next);
            row = next;
            remember(row, doc);
            changed();
            clearTimeout(timer);
            timer = setTimeout(sync, 350);
          },
          markdown() { return portableMarkdown(encoder.encode(row.draft)); },
          sync,
          close() {
            if (!closing) {
              closing = true;
              sync().finally(release);
            }
            return finished;
          }
        };
        handles.set(id, handle);
        resolve(handle);
        await lifetime;
        handles.delete(id);
      }).catch(reject);
    });
  }
  return {
    async open(id, folder) {
      await replays.get(id);
      return open(id, folder);
    },
    notes, current, prefix, loadIndex,
    async retry() {
      if (!current() || !navigator.onLine) return;
      for (const name of notes.keys()) {
        if (!current()) return;
        const id = name.slice("rich-note-".length);
        const active = handles.get(id);
        if (active) { await active.sync(); continue; }
        const row = JSON.parse(localStorage.getItem(prefix + id));
        if (row && (row.sending || row.base !== row.draft)) {
          if (replays.has(id)) continue;
          const replay = open(id).then(handle => handle.close());
          replays.set(id, replay);
          try { await replay; }
          catch (error) { if (current()) notice(error.message); }
          finally { replays.delete(id); }
        }
      }
    }
  };
}
