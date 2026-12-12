import { decodeDocument, encodeDocument, matchingGeneratedTitle, mergeDisjointRichEdits, portableMarkdown } from "./writer.mjs";
import { sha256 } from "../intelligence-wire.mjs";
import { localNoteTitle, titleSource, unusableGeneratedTitle } from "../local-note-title.mjs";
import { richSourceText } from "../filing-text.mjs";
import { newUnfiledReceipt } from "../filing-eligibility.mjs";
import { editableDocument, remapTextSelection } from "./editor.mjs";
import { cloudKitRetryDelay, withCloudKitReason } from "../cloudkit-encrypted-web-services.mjs";
export { editableDocument };

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const empty = decoder.decode(encodeDocument({ format: "arbor.rich-text", version: 1, blocks: [{ type: "paragraph", runs: [] }] }));

function renameDocumentTitle(document, title, privateNote) {
    // iPhone projects only a leading H1 into userTitle. Match the inline
    // editor and keep all body blocks when replacing a generated label.
    const [lead] = document.blocks;
    const emptyLead = (lead?.type === "paragraph" || (lead?.type === "heading" && lead.level === 1)) && !lead.runs.length;
    if (emptyLead || (privateNote && !(lead.type === "heading" && lead.level === 1))) {
      const heading = { type: "heading", level: 1, runs: [{ text: title }] };
      return { ...document, blocks: [heading, ...document.blocks.slice(emptyLead ? 1 : 0)] };
    }
    const next = JSON.parse(JSON.stringify(document));
    function firstTitleSource(blocks) {
      for (const block of blocks || []) {
        if (Array.isArray(block.runs)) return block;
        if (block.blocks) {
          const nested = firstTitleSource(block.blocks);
          if (nested) return nested;
        }
        if (block.items) {
          for (const item of block.items) {
            const nested = firstTitleSource(item.blocks);
            if (nested) return nested;
          }
        }
        if (block.attachmentId && !block.attachmentId.startsWith("web-asset-v1:")) return { attachment: true };
      }
      return null;
    }
    const sourceBlock = firstTitleSource(next.blocks);
    if (!sourceBlock || sourceBlock.attachment) {
      const block = { type: "heading", level: 1, runs: [{ text: title }] };
      next.blocks.unshift(block);
      return next;
    }
    const block = sourceBlock;
    const runs = block.runs;
    const source = runs.map(run => run.text).join("");
    const newline = source.indexOf("\n");
    const titleEnd = newline < 0 ? source.length : newline;
    let offset = 0;
    let titleMarks;
    const remainder = [];
    for (const run of runs) {
      const start = offset;
      const end = start + run.text.length;
      if (!titleMarks && end > start && start < titleEnd) titleMarks = run.marks;
      if (newline >= 0 && end > newline + 1) {
        const text = run.text.slice(Math.max(0, newline + 1 - start));
        if (text) remainder.push({ ...run, text });
      }
      offset = end;
    }
    block.runs = [{ text: title, ...(titleMarks ? { marks: titleMarks } : {}) }];
    if (newline >= 0) {
      block.runs.push({ text: "\n" });
      block.runs.push(...remainder);
    }
    return next;
  }

// Discovery keeps the searchable text projection in memory. Opened bodies and unsent edits
// use the account-scoped journal with the existing sign-out purge prefix.
export function compositionLibrary({ owner, storage: localStorage = globalThis.localStorage, filingOptions, resumeFiling, current, notice, changed, mergeText, preferLocalEdit, canReconcile, paintReconciled, historyAuthor, writeHistory, historyError, filingRevision, readSharedPlacements, moveSharedPlacement, readIndexSnapshot, writeIndexSnapshot, localSimilarities, portableTitle, forgetIntelligence, acknowledgedSave, requestDiscovery, sharedCooldown = () => 0 }) {
  const prefix = "arbor.web.draft.rich-v1." + encodeURIComponent(owner) + ".";
  const notes = new Map();
  const handles = new Map();
  const replays = new Map();
  // Remember pending IDs across cursor advances. Only a fresh conditional
  // claim, never this cache, authorizes a background move.
  const requests = new Set();
  function resume() {
    for (const id of requests) {
      const note = notes.get("rich-note-"+id);
      if (note?.filingEligible && note.shared===false && !note.folderPath && !note.archived &&
          !note.removed && note.bodyFingerprint) resumeFiling?.(id);
    }
  }
  let remote = new Map(), generatedTitles = new Map(), cursor, discovery, pendingDiscovery;
  let discoveryReady = false;
  const reread = new Set();
  // Cached drafts can be edited before Apple restores the account session.
  let store;
  const connected = () => Boolean(store) && navigator.onLine;
  let retryAt = 0, rateLimitTimer, consecutiveLimits = 0;
  const paused = () => Math.max(0, retryAt - Date.now(), Number(sharedCooldown()) || 0);
  function scheduleRateLimitRetry(error) {
    const delay = cloudKitRetryDelay(error, Math.min(60_000, 2000 * 2 ** consecutiveLimits));
    if (delay === null) return false;
    if (!current()) return true;
    consecutiveLimits = Math.min(5, consecutiveLimits + 1);
    retryAt = Math.max(retryAt, Date.now() + delay);
    clearTimeout(rateLimitTimer);
    rateLimitTimer = setTimeout(resumeSync, Math.min(2 ** 31 - 1, retryAt - Date.now()));
    return true;
  }
  function resumeSync() {
    if (!current() || !connected()) return;
    const remaining = retryAt - Date.now();
    if (remaining > 0) {
      rateLimitTimer = setTimeout(resumeSync, Math.min(2 ** 31 - 1, remaining));
      return;
    }
    void retryPending().then(() => requestDiscovery ? requestDiscovery() : discover(true)).catch(error => {
      if (!scheduleRateLimitRetry(error) && current()) notice(withCloudKitReason(error.message, error));
    });
  }
  function check() {
    if (!current()) throw new Error("The rich-note account changed.");
  }
  function summary(row, doc) {
    const name = "rich-note-" + row.id;
    const {body:text, blocks:sourceBlocks, attachments:searchFiles, filingText} = richSourceText(doc);
    const lead = doc.blocks[0];
    const firstLine = row.shared || (lead?.type === "heading" && lead.level === 1) ? text.split("\n", 1)[0] : "";
    return { rich: true, shared: row.shared, filingEligible: !row.sending && row.draft === row.base && !row.removed,
      filingFolderId: row.filingFolderId,
      filingPlacementRevision: row.filingPlacementRevision, filingMove: row.filingMove,
      recordName: name, revision: row.revision, title: firstLine.slice(0, 180) || "Untitled",
      hasAuthoredTitle: Boolean(firstLine.trim()), bodyFingerprint: row.bodyFingerprint,
      sourceBlocks, searchFiles, filingText, hasLocation: row.hasLocation, archived: Boolean(row.archived), archivedAt: row.archivedAt ?? null,
      preview: text.slice(0, 240), editorBody: text, folderPath: row.folder || "", createdAt: new Date(row.created), modifiedAt: new Date(row.modified) };
  }
  // Local suggestions live outside the saved document and the iCloud metadata
  // stream. A matching synced suggestion always takes precedence.
  const localTitles = new Map(), pendingTitles = new Map();
  function display(note) {
    if (note.archived || note.removed || !note.filingEligible) return note;
    const saved = matchingGeneratedTitle(note, generatedTitles.get(note.recordName));
    const generatedTitle = unusableGeneratedTitle(saved)
      ? matchingGeneratedTitle(note, localTitles.get(note.recordName)) : saved;
    return generatedTitle ? { ...note, title: generatedTitle, generatedTitle } : note;
  }

  function requestTitle(name) {
    const note = notes.get(name);
    if (!localSimilarities || !note || note.generatedTitle || note.hasAuthoredTitle ||
        !note.bodyFingerprint || !note.filingEligible || note.shared || note.archived) return;
    const fingerprint = note.bodyFingerprint;
    const prior = pendingTitles.get(name);
    if (prior?.fingerprint === fingerprint || localTitles.get(name)?.bodyFingerprint === fingerprint) return;
    const eligible = () => {
      if (!current() || pendingTitles.get(name) !== job) return false;
      const latest = notes.get(name);
      return latest?.bodyFingerprint === fingerprint && latest.filingEligible && !latest.generatedTitle &&
        !latest.hasAuthoredTitle && latest.shared === false && !latest.removed && !latest.archived;
    };
    clearTimeout(prior?.timer);
    const job = { fingerprint };
    pendingTitles.set(name, job);
    job.timer = setTimeout(async () => {
      try {
        if (!eligible()) return;
        const source = titleSource(notes.get(name));
        if (!source) return;
        let work;
        const generate = () => work ||= localNoteTitle(source, localSimilarities);
        let title;
        try { title = await portableTitle?.(notes.get(name),generate,eligible); }
        catch { /* Offline titles are still available locally. */ }
        if (!eligible()) return;
        if (!title) title = await generate();
        if (!title || !eligible()) return;
        localTitles.set(name, { noteID: name.slice(10), bodyFingerprint: fingerprint, title });
        const previous = notes.get(name);
        notes.set(name, display(previous));
        changed(name, previous);
      } catch { /* Title generation must never block a save or a subsequent edit. */ }
      finally { if (pendingTitles.get(name) === job) pendingTitles.delete(name); }
    }, 1200);
  }

  // A move or archive restore can change the CloudKit revision while the
  // saved document bytes stay identical. Keep that proof only for this open
  // editor. Never advance its write baseline or certify a pending draft.
  const openedBodies = new Map();
  function remember(row, doc) {
    const note = summary(row, doc);
    const indexed = remote.get(note.recordName);
    const opened = openedBodies.get(row.id);
    const sameBytes = opened && opened.base === row.base && opened.fingerprint === indexed?.bodyFingerprint;
    const unchanged = indexed && row.base === row.draft && !row.sending && !row.removed &&
      (indexed.revision === row.revision || (sameBytes && indexed.shared === false && !indexed.archived));
    notes.set(note.recordName, unchanged ? display({ ...note, bodyFingerprint: indexed.bodyFingerprint }) : note);
  }
  function persist(row) {
    check();
    // The draft, base and submission retain their existing on-disk format.
    // A pending history event often references one of those exact strings.
    const packed = row.historyQueue?.length ? JSON.stringify(row, (name, value) => {
      if (name === "body" && typeof value === "string") {
        for (const key of ["base", "draft", "sending"]) if (row[key] === value) return { journalBody: key };
      }
      return value;
    }) : JSON.stringify(row);
    localStorage.setItem(prefix + row.id, packed);
  }
  function readJournal(key) {
    const row = JSON.parse(localStorage.getItem(key));
    for (const event of row?.historyQueue || []) {
      for (const version of [event.stage, event.version]) {
        const field = version?.body?.journalBody;
        if (field === undefined) continue;
        if (!["base", "draft", "sending"].includes(field) || typeof row[field] !== "string") {
          throw new Error("The rich-note history journal is incomplete.");
        }
        version.body = row[field];
      }
    }
    return row;
  }
  function loadIndex() {
    check();
    notes.clear();
    for (const [name, entry] of remote) {
      if (entry) notes.set(name, display(entry));
    }
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      const row = JSON.parse(localStorage.getItem(key));
      if (key !== prefix + row.id) throw new Error("The rich-note journal has an invalid identity.");
      const name = "rich-note-" + row.id;
      const clean = !handles.has(row.id) && !row.sending && row.draft === row.base;
      if (row.removed && !row.sending && row.base === row.draft && !remote.get(name)) continue;
      if (clean && remote.has(name)) {
        const entry = remote.get(name);
        if (entry?.shared === true) {
          const next = { ...row, shared: true, folder: entry.folderPath || "", filingFolderId: entry.filingFolderId || "",
            filingPlacementRevision: entry.filingPlacementRevision || null };
          if (entry.filingMove) next.filingMove = entry.filingMove;
          else delete next.filingMove;
          persist(next);
        }
        // Notes created before folder paths were synced retain their local folder.
        if (entry?.shared !== true && entry && !entry.hasLocation && !entry.folderPath && row.folder) notes.set(name, { ...display(entry), folderPath: row.folder });
        continue;
      }
      remember(row, decodeDocument(encoder.encode(row.draft)));
    }
  }
  loadIndex();

  async function restoreIndexSnapshot() {
    const cached = await readIndexSnapshot?.();
    if (!current() || cached?.format !== 1 || !Array.isArray(cached.entries) ||
        !Array.isArray(cached.generatedTitles) || (cached.cursor != null && typeof cached.cursor !== "string")) return false;
    const validEntry = ([name, note]) => typeof name === "string" && name.startsWith("rich-note-") &&
      (note === null || note?.recordName === name && note.rich === true && typeof note.revision === "string" && typeof note.editorBody === "string");
    if (!cached.entries.every(validEntry)) return false;

    const titles = new Map();
    for (const [name, title] of cached.generatedTitles) {
      if (typeof title?.title === "string" && title.title.trim() && /^[0-9a-f]{64}$/u.test(title.bodyFingerprint) &&
          title.version === 1 && name === "rich-note-" + title.noteID) titles.set(name, title);
    }
    remote = new Map(cached.entries);
    // Older index snapshots promoted a plain first paragraph to a title.
    for (const entry of remote.values()) {
      if (entry?.shared === false && entry.sourceBlocks?.[0]?.level !== 1) {
        entry.title = "Untitled";
        entry.hasAuthoredTitle = false;
      }
    }
    generatedTitles = titles;
    for (const id of cached.filingIDs || []) if (typeof id==="string" && id.length===36) requests.add(id);
    cursor = cached.cursor || undefined;
    loadIndex();
    discoveryReady = true;
    changed();
    return true;
  }

  const indexCacheReady = restoreIndexSnapshot().catch(() => false);

  async function persistIndexSnapshot() {
    if (!writeIndexSnapshot || !current()) return;
    try {
      await writeIndexSnapshot({ format: 1, cursor: cursor || null,
        filingIDs:[...requests], entries: [...remote.entries()], generatedTitles: [...generatedTitles.entries()] });
    } catch { /* Local cache failure must not interrupt note editing or sync. */ }
  }

  // A confirmed deletion can hide a clean cache offline. Mark it only while
  // holding the same cross-tab lock used by the editor, and retain its bytes.
  async function rememberRemovals(updates) {
    for (const [name, entry] of updates) {
      check();
      if (entry || !navigator.locks) continue;
      const id = name.slice("rich-note-".length);
      const active = handles.get(id);
      if (active) {
        if (canReconcile(id)) active.confirmRemoval();
        continue;
      }
      const key = prefix + id;
      if (!localStorage.getItem(key)) continue;
      await navigator.locks.request(key, { ifAvailable: true }, lock => {
        check();
        if (!lock || remote.get(name) !== null) return;
        const row = readJournal(key);
        if (row && !row.removed && !row.sending && row.base === row.draft) persist({ ...row, removed: true });
      });
    }
  }

  async function refresh(canContinue) {
    await indexCacheReady;
    check();
    if (canContinue && !canContinue()) return false;
    // A page can succeed before the scheduler yields to typing or CloudKit asks
    // the next page to back off. Keep the pages and their cursor together until
    // the full snapshot is ready. They cannot authorize filing on their own.
    const scan = pendingDiscovery ??= {
      token: cursor, updates: new Map(), titleUpdates: new Map(), filingUpdates:new Map(), seen: new Set(),
      restarted: false, atStart: new Map(notes), remoteAtStart: new Map(remote)
    };
    const { updates, titleUpdates, seen, atStart, remoteAtStart } = scan;
    for (;;) {
      if (canContinue && !canContinue()) return false;
      let page;
      try { page = await store.changes(scan.token); }
      catch (error) {
        if (scan.token && ["CHANGE_TOKEN_EXPIRED", "SYNC_TOKEN_EXPIRED"].includes(error.code)) {
          if (scan.restarted) {
            pendingDiscovery = undefined;
            throw error;
          }
          scan.restarted = true;
          scan.token = undefined;
          seen.clear();
          updates.clear();
          titleUpdates.clear(); scan.filingUpdates.clear();
          continue;
        }
        throw error;
      }
      check();
      if (page.more && (!page.cursor || page.cursor === scan.token || seen.has(page.cursor))) {
        throw new Error("iCloud repeated a rich-note change page.");
      }
      if (page.missing) {
        scan.restarted = true;
        scan.token = undefined;
        updates.clear();
        titleUpdates.clear(); scan.filingUpdates.clear();
      }
      for (const {id,job} of page.filingRequests || []) {
        scan.filingUpdates.set(id, job?.state==="pending" || job?.state==="claimed");
      }
      for (const entry of page.generatedTitles || []) {
        titleUpdates.set("rich-note-" + entry.id, entry.value);
      }
      for (const entry of page.entries) {
        const name = "rich-note-" + entry.id;
        updates.set(name, entry.removed ? null : summary(entry, decodeDocument(entry.body)));
      }
      if (!page.more) {
        const incoming = [...updates].some(([name, entry]) => entry === null ? Boolean(remote.get(name)) :
          remote.get(name)?.revision !== entry.revision) ||
          [...titleUpdates].some(([name, entry]) => JSON.stringify(generatedTitles.get(name)) !== JSON.stringify(entry));
        const merged = new Map(updates);
        const overlayAcknowledgedChanges = () => {
          for (const [name, entry] of remote) {
            if (remoteAtStart.get(name) !== entry) merged.set(name, entry);
          }
        };
        overlayAcknowledgedChanges();
        const sharedEntries = [...merged].filter(([, entry]) => entry?.shared === true);
        const placements = sharedEntries.length
          ? await readSharedPlacements?.(sharedEntries.map(([name]) => name)) || new Map()
          : new Map();
        check();
        // An acknowledgement may have arrived after this cloud request began.
        // Keep it when the page still describes the older revision.
        overlayAcknowledgedChanges();
        if (!cursor || scan.restarted) {
          for (const [name, note] of atStart) {
            if (!merged.has(name) && notes.get(name) === note) merged.set(name, null);
          }
          remote = merged;
          generatedTitles = new Map();
        } else {
          for (const [name, entry] of merged) remote.set(name, entry);
        }
        for (const [name, value] of titleUpdates) {
          if (value) generatedTitles.set(name, value);
          else generatedTitles.delete(name);
        }
        for (const [name, entry] of merged) {
          if (entry === null) {
            generatedTitles.delete(name);
            localTitles.delete(name);
            if (updates.has(name) && atStart.has(name)) forgetIntelligence?.(name);
          }
        }
        for (const [name, entry] of sharedEntries) {
          if (remote.get(name) !== entry) continue;
          const placement = placements.get(name);
          const updated = { ...entry, folderPath: placement?.folderPath || "", filingFolderId: placement?.folderId || "",
            filingPlacementRevision: placement?.recordChangeTag || null,
            filingMove: placement?.sourceRevision === entry.revision ? placement.moveId : null };
          remote.set(name, updated);
          handles.get(name.slice("rich-note-".length))?.applySharedPlacement?.(updated);
        }
        if (scan.restarted) requests.clear();
        for (const [id,pending] of scan.filingUpdates) {
          if (pending) requests.add(id);
          else requests.delete(id);
        }
        cursor = page.cursor;
        pendingDiscovery = undefined;
        await rememberRemovals(merged);
        check();
        loadIndex();
        discoveryReady = true;
        resume();
        changed();
        await persistIndexSnapshot();
        return incoming;
      }
      seen.add(page.cursor);
      scan.token = page.cursor;
    }
  }

  async function adoptIndex() {
    try { return await restoreIndexSnapshot(); }
    catch { return false; }
  }

  function discover(quiet = false, canContinue) {
    if (!current() || !connected() || paused() > 0) return;
    discovery ??= refresh(canContinue)
      .finally(() => { discovery = undefined; });
    if (canContinue) return discovery;
    return discovery.catch(error => { if (!scheduleRateLimitRetry(error) && current() && !quiet) notice(withCloudKitReason(error.message, error)); });
  }

  // Hold one origin-wide writer lease through read, edit and acknowledged save.
  // A remote device can still race us. The cloud writer compares the exact
  // opened revision and bytes, and a rejected save leaves that base on disk.
  async function open(id, newFolder, origin = "authored") {
    check();
    if (!navigator.locks) throw new Error("This browser cannot protect concurrent rich-note drafts.");
    let release;
    const lifetime = new Promise(resolve => { release = resolve; });
    let finished;
    return new Promise((resolve, reject) => {
      finished = navigator.locks.request(prefix + id, { ifAvailable: true }, async lock => {
        if (!lock) throw new Error("This rich note is already open in another tab.");
        check();
        let row = readJournal(prefix + id);
        if (newFolder !== undefined) {
          if (row) throw new Error("A rich note already uses this ID.");
          const time = Date.now();
          row = { id, shared: false, folder: newFolder, created: time, modified: time, base: empty, revision: null, draft: empty };
          if (!newFolder && filingOptions?.(origin)) row.filingOrigin = origin;
          persist(row);
        } else if (!row) {
          const note = remote.get("rich-note-" + id);
          if (!note || !connected()) throw new Error("Connect to iCloud to open this rich note.");
          row = { id, shared: note.shared, folder: note.folderPath, revision: note.revision,
            archived: Boolean(note.archived), archivedAt: note.archivedAt ?? null, filingFolderId: note.filingFolderId || "",
            filingPlacementRevision: note.filingPlacementRevision || null,
            filingMove: note.filingMove || null, created: note.createdAt.getTime(), modified: note.modifiedAt.getTime() };
        }
        if (row.id !== id) throw new Error("This rich-note journal has a different identity.");
        const indexed = remote.get("rich-note-" + id);
        if (indexed?.revision === row.revision) {
          row.archived = Boolean(indexed.archived);
          row.archivedAt = indexed.archivedAt ?? null;
          if (row.shared !== true) row.folder = indexed.folderPath || row.folder || "";
        }
        const cleanCache = !row.sending && row.base === row.draft;
        const removed = cleanCache && (row.removed || remote.get("rich-note-" + id) === null);
        const missingRevision = cleanCache && !row.revision && row.draft !== empty && connected();
        let loaded;
        if (typeof row.draft === "string" && !removed && !missingRevision) {
          try { loaded = decodeDocument(encoder.encode(row.draft)); }
          catch (error) {
            if (!cleanCache || !connected()) throw error;
          }
        }
        // A valid journal opens immediately. The foreground refresh checks its
        // revision and only paints if no typing or editor switch intervened.
        if (!loaded) {
          if (!cleanCache) throw new Error("The local rich-note draft could not be opened.");
          if (!connected()) throw new Error("Connect to iCloud to open this rich note.");
          const fresh = await store.read(id);
          check();
          if (!fresh) throw new Error("The rich note was removed from iCloud. Its cached copy is retained.");
          row.shared = fresh.shared;
          row.archived = fresh.archived;
          row.archivedAt = fresh.archivedAt;
          loaded = decodeDocument(fresh.body);
          row.base = row.draft = decoder.decode(fresh.body);
          if (fresh.shared !== true && fresh.path != null) row.folder = fresh.folder;
          row.revision = fresh.revision;
          row.modified = fresh.modified ?? row.modified;
          delete row.removed;
          persist(row);
        }
        if (cleanCache && row.shared === false && indexed?.shared === false &&
            indexed.bodyFingerprint && row.revision && indexed.revision !== row.revision) {
          const fingerprint = await sha256(row.base);
          check();
          openedBodies.set(id, { base: row.base, fingerprint });
        }
        check();
        remember(row, loaded);
        requestTitle("rich-note-" + id);
        let timer, flight, locationFlight, closing = false, deferredMerge = false;
        // Commit each editing boundary to the same journal as its document. The
        // queue survives a closed tab between the local edit and the IndexedDB write.
        let historyTimer, historyFlight;
        function checkpointHistory() {
          clearTimeout(historyTimer);
          if (!row.historyBurst || !current()) return;
          const event = { version: { ...row.historyBurst, format: "arbor.rich-text", title: "", body: row.draft },
            revision: row.draft === row.base && !row.sending ? null : row.historyWriter + ":" + row.historySequence };
          const next = { ...row, historyQueue: [...(row.historyQueue || []), event] };
          if (event.revision) next.historyPending = true;
          delete next.historyBurst;
          persist(next);
          row = next;
        }
        function deliverHistory() {
          if (!row.historyQueue?.length || !current()) return Promise.resolve(true);
          if (!historyFlight) historyFlight = (async () => {
            while (row.historyQueue?.length && current()) {
              await writeHistory(id, row.historyQueue[0]);
              check();
              const next = { ...row, historyQueue: row.historyQueue.slice(1) };
              if (!next.historyQueue.length) delete next.historyQueue;
              persist(next);
              row = next;
            }
            return true;
          })().catch(() => {
            if (current()) historyError?.(id);
            return false;
          }).finally(() => { historyFlight = null; });
          return historyFlight;
        }
        function captureHistory() {
          try { checkpointHistory(); }
          catch (error) { if (current()) notice(withCloudKitReason(error.message, error)); return Promise.resolve(false); }
          return deliverHistory();
        }
        function reconcile(fresh, orderInsertions, submitted, submittedAt) {
          if (!row.base || !fresh || fresh.id !== id || fresh.revision === row.revision) return false;
          const submittedBytes = encoder.encode(submitted);
          const options = time => ({ orderInsertions,
            independentTitle: row.shared === false && fresh.shared === false,
            overlapWinner: preferLocalEdit(time, fresh.authoredAt) ? "local" : "remote" });
          // Resolve what was submitted using its own authoring time. Later
          // keystrokes must not make an earlier replacement win retroactively.
          let merged = mergeDisjointRichEdits(encoder.encode(row.base), submittedBytes, fresh.body,
            mergeText, options(submittedAt));
          if (merged && submitted !== row.draft) {
            merged = mergeDisjointRichEdits(submittedBytes, encoder.encode(row.draft), merged,
              mergeText, options(row.modified));
          }
          if (!merged) return false;
          const previous = row.draft;
          const draft = decoder.decode(merged);
          if (draft !== previous) checkpointHistory();
          const next = { ...row, shared: fresh.shared, base: decoder.decode(fresh.body), revision: fresh.revision, draft,
            modified: Math.max(row.modified, fresh.authoredAt ?? row.modified) };
          delete next.filingReceipt;
          delete next.filingMove;
          if (fresh.shared !== true && fresh.path != null) next.folder = fresh.folder;
          delete next.sending;
          delete next.sendingAt;
          delete next.sendingSequence;
          if (draft !== previous) {
            delete next.historyWriter;
            delete next.historySequence;
          }
          persist(next);
          row = next;
          const document = decodeDocument(merged);
          remember(row, document);
          remote.set("rich-note-" + id, summary({ ...row, bodyFingerprint: fresh.bodyFingerprint, modified: fresh.modified ?? row.modified }, decodeDocument(fresh.body)));
          if (draft !== previous) paintReconciled(id, document);
          changed();
          return true;
        }
        async function drain() {
          let rebases = 0;
          deferredMerge = false;
          while (current() && connected() && (row.sending || row.base !== row.draft)) {
            // Keep the exact submission across a crash or missing acknowledgement.
            // Later typing may have already advanced the draft beyond these bytes.
            // A replay may already be part of a newer revision after an acknowledgement was lost.
            const replay = Boolean(row.sending);
            const submitted = row.sending || row.draft;
            if (!row.sending) {
              const next = { ...row, sending: submitted, sendingAt: row.modified, sendingSequence: row.historySequence };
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
                ? await store.save({ id, revision: row.revision, format: "arbor.rich-text", body: encoder.encode(row.base) }, bytes, { modifiedAt,
                    checkFiling: !!(row.filingOrigin || row.filingReceipt || requests.has(id)),
                    filing: filingOptions?.(row.filingOrigin || row.filingReceipt?.origin) })
                : await store.create(id, bytes, row.folder, { createdAt: row.created, modifiedAt,
                  filing: row.filingOrigin && !row.folder ? filingOptions?.(row.filingOrigin) : null });
            } catch (error) {
              check();
              if (error.code !== "SERVER_RECORD_CHANGED" || !row.revision || !error.current) throw error;
              if (!canReconcile(id) || rebases >= 3) { deferredMerge = true; return; }
              if (!reconcile(error.current, !replay && error.writeRejected, submitted, modifiedAt)) throw error;
              rebases++;
              continue;
            }
            check();
            consecutiveLimits = 0;
            const acknowledged = { ...row, shared: confirmed.shared, revision: confirmed.revision, base: decoder.decode(confirmed.body) };
            if (row.revision === null && (newFolder !== undefined || row.filingOrigin)) {
              const receipt = newUnfiledReceipt({ accountId: owner, noteId: "rich-note-" + id,
                revision: confirmed.revision, origin:row.filingOrigin || origin, folder: row.folder, created: confirmed.createdHere });
              if (receipt) acknowledged.filingReceipt = receipt;
            } else if (row.filingReceipt?.revision === row.revision && confirmed.writtenHere) {
              acknowledged.filingReceipt = { ...row.filingReceipt, revision: confirmed.revision };
            } else {
              delete acknowledged.filingReceipt;
            }
            if (acknowledged.filingMove && !confirmed.writtenHere) delete acknowledged.filingMove;
            if (confirmed.shared !== true && confirmed.path != null) acknowledged.folder = confirmed.folder;
            if (confirmed.shared === true && confirmed.revision !== row.revision) delete acknowledged.filingMove;
            delete acknowledged.sending;
            delete acknowledged.sendingAt;
            delete acknowledged.sendingSequence;
            if (row.sendingSequence && row.historyWriter && (row.historyQueue?.length || row.historyPending)) {
              acknowledged.historyQueue = [...(row.historyQueue || []), { keep: row.historyWriter + ":" + row.sendingSequence }];
              if (row.sendingSequence === row.historySequence) delete acknowledged.historyPending;
            }
            delete acknowledged.removed;
            persist(acknowledged);
            if (confirmed.writtenHere && confirmed.shared === false && confirmed.folder && confirmed.folder === row.folder) {
              filingRevision?.(id,row.revision,confirmed.revision,row.folder,confirmed.createdHere && newFolder !== undefined);
            }
            row = acknowledged;
            void deliverHistory();
            const name = "rich-note-" + id;
            const saved = summary({ ...row, draft: row.base, bodyFingerprint: confirmed.bodyFingerprint,
              modified: confirmed.modified ?? row.modified }, decodeDocument(confirmed.body));
            remote.set(name, saved);
            // Typing may have continued while the write was in flight.
            if (row.draft === row.base) {
              notes.set(name, display(saved));
              requestTitle(name);
            } else if (notes.has(name)) {
              notes.set(name, { ...notes.get(name), revision: row.revision });
            }
            if (confirmed.writtenHere) acknowledgedSave?.();
          }
        }
        function sync() {
          clearTimeout(timer);
          void deliverHistory();
          if (locationFlight) return locationFlight.catch(() => {}).then(sync);
          if (!flight && paused() > 0) {
            timer = setTimeout(sync, Math.min(2 ** 31 - 1, paused()));
            return Promise.resolve();
          }
          if (!flight) flight = drain().catch(error => {
            if (!scheduleRateLimitRetry(error) && current()) notice(withCloudKitReason(error.message, error));
          }).finally(() => { flight = null; });
          return flight;
        }
        let pulling;
        const clean = () => current() && !closing && connected() && !row.sending &&
          Boolean(row.revision) && row.draft === row.base;
        async function pull(canPaint, paint, alreadyDiscovered) {
          const opened = row;
          const base = row.revision;
          const eligible = () => clean() && row === opened && row.revision === base && canPaint();
          if (!eligible() || locationFlight) return;
          if (!alreadyDiscovered) await discover(true);
          if (!eligible() || locationFlight) return;
          const name = "rich-note-" + id;
          const hint = remote.get(name);
          if (!hint || hint.revision === base) return;
          const fresh = await store.read(id);
          if (locationFlight || !fresh || !eligible() || hint !== remote.get(name)) return;
          if (fresh.revision !== hint.revision) {
            if (!reread.has(id)) {
              reread.add(id);
              requestDiscovery?.();
            }
            return;
          }
          reread.delete(id);
          const document = decodeDocument(fresh.body);
          const bytes = decoder.decode(fresh.body);
          if (bytes !== row.draft) checkpointHistory();
          const next = { ...row, shared: fresh.shared, base: bytes, draft: bytes, revision: fresh.revision, modified: hint.modifiedAt.getTime(),
            archived: fresh.archived, archivedAt: fresh.archivedAt };
          delete next.filingReceipt;
          delete next.filingMove;
          if (fresh.shared !== true && fresh.path != null) next.folder = fresh.folder;
          persist(next);
          row = next;
          remote.set(name, summary({ ...row, bodyFingerprint: fresh.bodyFingerprint }, document));
          remember(row, document);
          if (opened.base !== bytes) paint(document);
          changed();
        }
        function rememberPlacement(saved) {
          const name = "rich-note-" + id;
          // Placement writes can finish while a new draft is being typed.
          // Keep the server's fingerprint with the saved bytes only.
          const base = decodeDocument(row.shared ? encoder.encode(row.base) : saved.body);
          const bodyFingerprint = row.shared ? remote.get(name)?.bodyFingerprint : saved.bodyFingerprint;
          remote.set(name, summary({ ...row, bodyFingerprint }, base));
          remember(row, row.draft === row.base ? base : decodeDocument(encoder.encode(row.draft)));
          changed(name);
        }
        const handle = {
          id, document: loaded,
          attachmentPrivate: () => (remote.get("rich-note-" + id)?.shared ?? row.shared) === false,
          currentBody: () => row.draft, captureHistory,
          pendingHistoryRevision: () => row.historyWriter && (row.sending || row.draft !== row.base)
            ? row.historyWriter + ":" + row.historySequence : undefined,
          filingReceipt() { return clean() ? row.filingReceipt : null; },
          undoRevision(moveId) { return clean() && row.filingMove === moveId ? (row.shared === true ? row.filingPlacementRevision : row.revision) : null; },
          applySharedPlacement(entry) {
            if (!current() || row.shared !== true || locationFlight) return;
            const next = { ...row, folder: entry.folderPath || "", filingFolderId: entry.filingFolderId || "",
              filingPlacementRevision: entry.filingPlacementRevision || null };
            if (entry.filingMove) next.filingMove = entry.filingMove;
            else delete next.filingMove;
            persist(next);
            row = next;
            remember(row, decodeDocument(encoder.encode(row.draft)));
          },
          async relocate({ revision, from, to, moveId, undo, approvedRevision, allowed, validate, lease }) {
            const ready = () => clean() && allowed() && row.folder === from &&
              (undo ? row.filingMove === moveId && (row.shared === true ? Boolean(row.filingPlacementRevision) : row.revision === revision) :
                row.revision === revision && (row.filingReceipt?.revision === revision || approvedRevision === revision && typeof validate === "function"));
            if (locationFlight || flight || !ready()) return false;
            locationFlight = (async () => {
              const saved = row.shared === true
                ? await moveSharedPlacement?.({ noteId: "rich-note-" + id, sourceRevision: row.revision, from, to, moveId,
                  undo: Boolean(undo), allowed: ready, validate })
                : await store.moveFolder(id, revision, from, to, ready, validate, lease);
              if (!saved) return false;
              check();
              // Typing can continue after the conditional request leaves the browser.
              // Keep the newest local draft and only advance its location and base tag.
              const next = { ...row, folder: to, hasLocation: true };
              if (row.shared === true) {
                next.filingFolderId = saved.folderId;
                next.filingPlacementRevision = saved.recordChangeTag;
              }
              else next.revision = saved.revision;
              delete next.filingReceipt;
              if (undo) delete next.filingMove; else next.filingMove = moveId;
              persist(next);
              row = next;
              rememberPlacement(saved);
              acknowledgedSave?.();
              return true;
            })();
            try { return await locationFlight; }
            finally { locationFlight = null; }
          },
          async setArchived({ revision, archived, archivedAt, allowed, validate }) {
            const nextArchived = Boolean(archived);
            const ready = () => clean() && allowed() && row.shared !== true && row.revision === revision &&
              Boolean(row.archived) !== nextArchived;
            if (locationFlight || flight || !ready()) return false;
            locationFlight = (async () => {
              const saved = await store.setArchived(id, revision, nextArchived, archivedAt, ready, validate);
              if (!saved) return false;
              check();
              const next = { ...row, revision: saved.revision, folder: saved.folder || "", archived: saved.archived, archivedAt: saved.archivedAt };
              persist(next);
              row = next;
              rememberPlacement(saved);
              return { revision: saved.revision, archived: saved.archived, archivedAt: saved.archivedAt };
            })();
            try { return await locationFlight; }
            finally { locationFlight = null; }
          },
          confirmRemoval() {
            if (!row.revision || row.sending || row.base !== row.draft) return;
            row = { ...row, removed: true };
            persist(row);
          },
          edit(doc, kind = "edit") {
            check();
            if (closing) throw new Error("The rich note is closing.");
            const draft = decoder.decode(encodeDocument(doc));
            const before = row.draft;
            if (before === draft) return;
            // Match iPhone's millisecond edit ordering when the browser
            // clock trails the revision the user actually edited.
            const modified = Math.max(Date.now(), Number.isFinite(row.modified) ? row.modified + 1 : 0);
            const next = { ...row, draft, modified };
            if (writeHistory) {
              const author = historyAuthor();
              next.historyWriter ||= crypto.randomUUID();
              next.historySequence = (row.historySequence || 0) + 1;
              if (row.revision && !row.historySequence) {
                const stage = { id: crypto.randomUUID(), kind: "original", author: "", format: "arbor.rich-text", title: "",
                  body: row.base, editedAt: Math.min(row.modified, next.modified - 1) };
                next.historyQueue = [...(row.historyQueue || []), { stage }];
              }
              const burst = row.historyBurst || { id: crypto.randomUUID() };
              next.historyBurst = { ...burst, author, editedAt: next.modified, kind };
            }
            persist(next);
            row = next;
            if (writeHistory) {
              void deliverHistory();
              clearTimeout(historyTimer);
              if (kind === "restore") void captureHistory();
              else historyTimer = setTimeout(captureHistory, 30_000);
            }
            const name = "rich-note-" + id;
            const previous = notes.get(name);
            remember(row, doc);
            changed(name, previous);
            clearTimeout(timer);
            timer = setTimeout(sync, 350);
            return { before, after: draft };
          },
          restore(expected, desired, kind = "edit") {
            check();
            const desiredBytes = encoder.encode(desired);
            const restored = row.draft === expected ? desiredBytes :
              mergeDisjointRichEdits(encoder.encode(expected), desiredBytes, encoder.encode(row.draft), mergeText);
            if (!restored) throw new Error("This passage has changed since your edit.");
            const document = decodeDocument(restored);
            handle.edit(document, kind);
            return document;
          },
          refresh(canPaint, paint, alreadyDiscovered = false) {
            if (deferredMerge && canPaint()) return sync();
            if (!clean()) return;
            pulling ??= pull(canPaint, paint, alreadyDiscovered).finally(() => { pulling = undefined; });
            return pulling;
          },
          saving: () => Boolean(flight || locationFlight),
          markdown() { return portableMarkdown(encoder.encode(row.draft)); },
          sync,
          isClosing: () => closing,
          close() {
            if (!closing) {
              closing = true;
              Promise.all([captureHistory(), sync()]).then(deliverHistory).finally(() => {
                if (current() && !row.revision && !row.sending && row.base === empty && row.draft === empty) {
                  localStorage.removeItem(prefix + id);
                }
                release();
              });
            }
            return finished;
          }
        };
        if (row.historyBurst || row.historyQueue?.length) void captureHistory();
        handles.set(id, handle);
        resolve(handle);
        await lifetime;
        handles.delete(id);
        openedBodies.delete(id);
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
  async function retryPending() {
    if (!current() || !connected() || paused() > 0) return;
    for (const name of [...notes.keys()]) {
      if (!current() || paused() > 0) return;
      const id = name.slice("rich-note-".length);
      const active = handles.get(id);
      if (active) { await active.sync(); continue; }
      const row = readJournal(prefix + id);
      if (row && (row.sending || row.base !== row.draft || row.historyQueue?.length || row.historyBurst)) {
        if (replays.has(id)) continue;
        const replay = open(id).then(handle => handle.close());
        replays.set(id, replay);
        try { await replay; }
        catch (error) { if (!scheduleRateLimitRetry(error) && current()) notice(withCloudKitReason(error.message, error)); }
        finally { replays.delete(id); }
      }
    }
  }
  return {
    acceptCapture(saved) {
      check();
      if (readJournal(prefix + saved.id)) return false;
      const text = decoder.decode(saved.body);
      const row = { id: saved.id, shared: false, folder: saved.folder, created: saved.created, modified: saved.modified,
        revision: saved.revision, draft: text, base: text, hasLocation: saved.path != null };
      const receipt = newUnfiledReceipt({ accountId: owner, noteId: "rich-note-" + saved.id,
        revision: saved.revision, origin: "capture", folder: saved.folder, created: saved.createdHere });
      if (receipt) row.filingReceipt = receipt;
      try { persist(row); }
      catch { return false; }
      const document = decodeDocument(saved.body);
      remote.set("rich-note-" + saved.id, summary({ ...row, bodyFingerprint: saved.bodyFingerprint }, document));
      remember(row, document);
      requestTitle("rich-note-" + saved.id);
      changed();
      if (saved.writtenHere) acknowledgedSave?.();
      return Boolean(receipt);
    },
    async open(id, folder, origin) {
      await replays.get(id);
      return open(id, folder, origin);
    },
    // Export the canonical document, never a flattened list preview. Reading
    // an unopened note for a ZIP must not acquire a writer or start a save.
    async exportMarkdown(note) {
      check();
      const id = note.recordName.slice("rich-note-".length);
      const handle = handles.get(id);
      if (handle) return handle.markdown();
      const row = readJournal(prefix + id);
      if (row && row.id === id && !row.removed && !row.archived &&
          (row.revision === note.revision || row.draft !== row.base || row.sending)) {
        return portableMarkdown(encoder.encode(row.draft));
      }
      if (!connected()) throw Error("Connect to iCloud to download the remaining notes.");
      const fresh = await store.read(id);
      check();
      if (!fresh || fresh.id !== id || fresh.revision !== note.revision || fresh.archived ||
          fresh.shared !== note.shared || notes.get(note.recordName)?.revision !== note.revision) {
        throw Error("A note changed during export. Refresh the folder and retry.");
      }
      return portableMarkdown(fresh.body);
    },
    async withFilingHandle(id, action) {
      const existing = handles.get(id);
      if (existing && !existing.isClosing()) return action(existing);
      if (existing) await existing.close();
      await replays.get(id);
      const reopened = handles.get(id);
      if (reopened && !reopened.isClosing()) return action(reopened);
      const handle = await open(id);
      try { return await action(handle); } finally { await handle.close(); }
    },
    async renameTitle(id, title, currentDocument) {
      return this.withFilingHandle(id, handle => {
        const source = currentDocument || decodeDocument(encoder.encode(handle.currentBody()));
        const document = renameDocumentTitle(source, String(title || "Untitled").slice(0, 180), notes.get("rich-note-" + id)?.shared === false);
        const change = handle.edit(document, "rename");
        return { document, change };
      });
    },
    connect(authenticatedStore) { check(); store = authenticatedStore; },
    finishFiling(id) { requests.delete(id); },
    notes, current, prefix, loadIndex, adoptIndex, discover, editableDocument, remapTextSelection, requestTitle,
    get discoveryReady() { return discoveryReady && !discovery && !pendingDiscovery; },
    get saving() { return [...handles.values()].some(handle => handle.saving()); },
    retry: retryPending
  };
}
