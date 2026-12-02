import { decodeDocument, encodeDocument, mergeDisjointRichEdits, portableMarkdown } from "./writer.mjs";
import { editableDocument, remapTextSelection } from "./editor.mjs";
export { editableDocument };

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

// Discovery retains only previews in memory. Opened bodies and unsent edits
// use the account-scoped journal with the existing sign-out purge prefix.
export function compositionLibrary({ owner, current, store, notice, changed, mergeText, canReconcile, paintReconciled }) {
  const prefix = "arbor.web.draft.rich-v1." + encodeURIComponent(owner) + ".";
  const notes = new Map();
  const handles = new Map();
  const replays = new Map();
  let remote = new Map(), cursor, discovery;
  function check() {
    if (!current()) throw new Error("The rich-note account changed.");
  }
  function summary(row, doc) {
    const name = "rich-note-" + row.id;
    const text = preview(doc);
    return { rich: true, recordName: name, revision: row.revision, title: text.split("\n")[0]?.slice(0, 180) || "Untitled",
      preview: text.slice(0, 240), folderPath: row.folder || "", createdAt: new Date(row.created), modifiedAt: new Date(row.modified) };
  }
  function remember(row, doc) {
    const note = summary(row, doc);
    notes.set(note.recordName, note);
  }
  function persist(row) {
    check();
    localStorage.setItem(prefix + row.id, JSON.stringify(row));
  }
  function loadIndex() {
    check();
    notes.clear();
    for (const [name, entry] of remote) {
      if (entry) notes.set(name, entry);
    }
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      const row = JSON.parse(localStorage.getItem(key));
      if (key !== prefix + row.id) throw new Error("The rich-note journal has an invalid identity.");
      const name = "rich-note-" + row.id;
      const clean = !handles.has(row.id) && !row.sending && row.draft === row.base;
      if (clean && row.removed && !remote.get(name)) continue;
      if (clean && remote.has(name)) {
        const entry = remote.get(name);
        // Notes created before folder paths were synced retain their local folder.
        if (entry && !entry.folderPath && row.folder) notes.set(name, { ...entry, folderPath: row.folder });
        continue;
      }
      remember(row, decodeDocument(encoder.encode(row.draft)));
    }
  }
  loadIndex();

  // A confirmed deletion can hide a clean cache offline. Mark it only while
  // holding the same cross-tab lock used by the editor, and retain its bytes.
  async function rememberRemovals(updates) {
    for (const [name, entry] of updates) {
      check();
      if (entry || !navigator.locks) continue;
      const key = prefix + name.slice("rich-note-".length);
      if (!localStorage.getItem(key)) continue;
      await navigator.locks.request(key, { ifAvailable: true }, lock => {
        check();
        if (!lock || remote.get(name) !== null) return;
        const row = JSON.parse(localStorage.getItem(key));
        if (row && !row.removed && !row.sending && row.base === row.draft) persist({ ...row, removed: true });
      });
    }
  }

  async function refresh() {
    let token = cursor;
    const updates = new Map();
    const seen = new Set();
    let restarted = false;
    // Keep rows created or changed locally while the initial scan was in flight.
    const atStart = new Map(notes);
    const remoteAtStart = new Map(remote);
    for (;;) {
      let page;
      try { page = await store.changes(token); }
      catch (error) {
        if (token && !restarted && ["CHANGE_TOKEN_EXPIRED", "SYNC_TOKEN_EXPIRED"].includes(error.code)) {
          restarted = true;
          token = undefined;
          seen.clear();
          updates.clear();
          continue;
        }
        throw error;
      }
      check();
      if (page.missing) {
        token = undefined;
        updates.clear();
      }
      for (const entry of page.entries) {
        const name = "rich-note-" + entry.id;
        updates.set(name, entry.removed ? null : summary(entry, decodeDocument(entry.body)));
      }
      if (!page.more) {
        if (cursor && !updates.size && !restarted && !page.missing) {
          cursor = page.cursor;
          return;
        }
        // An acknowledgement may have arrived after this cloud request began.
        // Keep it when the page still describes the older revision.
        for (const [name, entry] of remote) {
          if (remoteAtStart.get(name) !== entry) updates.set(name, entry);
        }
        if (!cursor || restarted || page.missing) {
          for (const [name, note] of atStart) {
            if (!updates.has(name) && notes.get(name) === note) updates.set(name, null);
          }
          remote = updates;
        } else {
          for (const [name, entry] of updates) remote.set(name, entry);
        }
        cursor = page.cursor;
        await rememberRemovals(updates);
        check();
        loadIndex();
        changed();
        return;
      }
      if (page.cursor === token || seen.has(page.cursor)) throw new Error("iCloud repeated a rich-note change page.");
      seen.add(page.cursor);
      token = page.cursor;
    }
  }

  function discover(quiet = false) {
    if (!current() || !navigator.onLine) return;
    discovery ??= refresh().catch(error => { if (current() && !quiet) notice(error.message); })
      .finally(() => { discovery = undefined; });
    return discovery;
  }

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
        } else if (!row) {
          const note = remote.get("rich-note-" + id);
          if (!note || !navigator.onLine) throw new Error("Connect to iCloud to open this rich note.");
          row = { id, folder: note.folderPath, created: note.createdAt.getTime(), modified: note.modifiedAt.getTime() };
        }
        if (row.id !== id) throw new Error("This rich-note journal has a different identity.");
        if (!row.sending && row.base === row.draft && navigator.onLine) {
          const fresh = await store.read(id);
          check();
          if (fresh === null) throw new Error("The rich note was removed from iCloud. Its cached copy is retained.");
          if (fresh) {
            row.base = row.draft = decoder.decode(fresh.body);
            row.revision = fresh.revision;
            row.modified = fresh.modified ?? row.modified;
            delete row.removed;
            persist(row);
          }
        }
        check();
        const loaded = decodeDocument(encoder.encode(row.draft));
        remember(row, loaded);
        let timer, flight, closing = false, deferredMerge = false;
        function reconcile(fresh) {
          if (!row.base || !fresh || fresh.id !== id || fresh.revision === row.revision) return false;
          const merged = mergeDisjointRichEdits(encoder.encode(row.base), encoder.encode(row.draft), fresh.body, mergeText);
          if (!merged) return false;
          const previous = row.draft;
          const draft = decoder.decode(merged);
          const next = { ...row, base: decoder.decode(fresh.body), revision: fresh.revision, draft,
            modified: Math.max(row.modified, fresh.modified ?? row.modified) };
          delete next.sending;
          delete next.sendingAt;
          persist(next);
          row = next;
          const document = decodeDocument(merged);
          remember(row, document);
          remote.set("rich-note-" + id, summary({ ...row, modified: fresh.modified ?? row.modified }, decodeDocument(fresh.body)));
          if (draft !== previous) paintReconciled(id, document);
          changed();
          return true;
        }
        async function drain() {
          let rebases = 0;
          deferredMerge = false;
          while (current() && navigator.onLine && (row.sending || row.base !== row.draft)) {
            // Keep the exact submission across a crash or missing acknowledgement.
            // Later typing may have already advanced the draft beyond these bytes.
            const submitted = row.sending || row.draft;
            if (!row.sending) {
              const next = { ...row, sending: submitted, sendingAt: row.modified };
              persist(next);
              row = next;
            }
            // Old journals did not timestamp the in-flight bytes separately.
            // A later keystroke's timestamp belongs only to that later draft.
            const modifiedAt = row.sendingAt ?? (submitted === row.draft ? row.modified : null);
            const bytes = encoder.encode(submitted);
            let confirmed;
            try {
              confirmed = row.revision
                ? await store.save({ id, revision: row.revision, format: "arbor.rich-text", body: encoder.encode(row.base) }, bytes, { modifiedAt })
                : await store.create(id, bytes, row.folder, { createdAt: row.created, modifiedAt });
            } catch (error) {
              check();
              if (error.code !== "SERVER_RECORD_CHANGED" || !row.revision || !error.current) throw error;
              if (!canReconcile(id) || rebases >= 3) { deferredMerge = true; return; }
              if (!reconcile(error.current)) throw error;
              rebases++;
              continue;
            }
            check();
            const acknowledged = { ...row, revision: confirmed.revision, base: decoder.decode(confirmed.body) };
            delete acknowledged.sending;
            delete acknowledged.sendingAt;
            delete acknowledged.removed;
            persist(acknowledged);
            row = acknowledged;
            remote.set("rich-note-" + id, summary({ ...row, modified: confirmed.modified ?? row.modified }, decodeDocument(confirmed.body)));
          }
        }
        function sync() {
          clearTimeout(timer);
          if (!flight) flight = drain().catch(error => {
            if (current()) notice(error.message);
          }).finally(() => { flight = null; });
          return flight;
        }
        let pulling;
        const clean = () => current() && !closing && navigator.onLine && !row.sending &&
          Boolean(row.revision) && row.draft === row.base;
        async function pull(canPaint, paint) {
          const opened = row;
          const base = row.revision;
          const eligible = () => clean() && row === opened && row.revision === base && canPaint();
          if (!eligible()) return;
          await discover(true);
          if (!eligible()) return;
          const name = "rich-note-" + id;
          const hint = remote.get(name);
          if (!hint || hint.revision === base) return;
          const fresh = await store.read(id);
          if (!fresh || fresh.revision !== hint.revision || !eligible() || hint !== remote.get(name)) return;
          const document = decodeDocument(fresh.body);
          const bytes = decoder.decode(fresh.body);
          const next = { ...row, base: bytes, draft: bytes, revision: fresh.revision, modified: hint.modifiedAt.getTime() };
          persist(next);
          row = next;
          remote.set(name, summary(row, document));
          remember(row, document);
          if (opened.base !== bytes) paint(document);
          changed();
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
          refresh(canPaint, paint) {
            if (deferredMerge && canPaint()) return sync();
            if (!clean()) return;
            pulling ??= pull(canPaint, paint).finally(() => { pulling = undefined; });
            return pulling;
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
        if (current()) {
          if (remote.get("rich-note-" + id) === null && !row.sending && row.base === row.draft) {
            persist({ ...row, removed: true });
          }
          loadIndex();
          changed();
        }
      }).catch(reject);
    });
  }
  return {
    async open(id, folder) {
      await replays.get(id);
      return open(id, folder);
    },
    notes, current, prefix, loadIndex, discover, editableDocument, remapTextSelection,
    async retry() {
      if (!current() || !navigator.onLine) return;
      for (const name of [...notes.keys()]) {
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
