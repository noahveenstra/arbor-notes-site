import {canonicalID} from "./intelligence-wire.mjs";
// This reader has no dependency on the display cache. A change token is usable
// only after the last page of the requested private account zone was observed.
import { filingMarkdownSource, filingTitle } from "./filing-eligibility.mjs";
import { verifiedOrganization } from "./organization-features.mjs";
import { metadataChangeOptions, isLibraryRecord } from "./cloudkit-web-zone.mjs";
import { isPermanentlyDeletedNote } from "./note-metadata.mjs";
import { cloudKitAssetURL } from "./cloudkit-share-reader.mjs";
import { markdownFilingText, richFilingText } from "./filing-text.mjs";
import { cloudKitRetryDelay } from "./cloudkit-encrypted-web-services.mjs";

const value = (record, name) => (record.fields?.[name] ?? record.fields?.["CD_" + name])?.value;
const textId = id => typeof id === "string" && id.trim() !== "";
const requireFact = fact => { if (!fact) throw new Error("Folder evidence is incomplete or changed."); };
const directory = path => path.split("/").slice(0, -1).join("/");
const safePath = path => textId(path) && path.split("/").every(part => part.trim() && ![".", ".."].includes(part));
const shared = record => Boolean(record.share || record.parent || record.shareInfo);
const archived = record => value(record, "archivedAt") != null || /^Archive\//iu.test(value(record, "relativePath") || "");
const pathKey = path => path.normalize("NFC").toLowerCase();
const newestFirst = (a, b) => b.modified - a.modified || a.id.localeCompare(b.id);
const time = value => new Date(value ?? 0).getTime() || 0;

async function scan(readPage, current) {
  const records = new Map(), seen = new Set();
  let token;
  for (let count = 0; count < 1000; count++) {
    requireFact(current());
    const page = await readPage(token);
    requireFact(current() && textId(page.token));
    for (const row of page.rows) {
      requireFact(textId(row.id) && !records.has(row.id));
      records.set(row.id, row);
    }
    if (!page.more) return { records, token: page.token, absent:page.absent === true };
    requireFact(!seen.has(page.token));
    seen.add(page.token);
    token = page.token;
  }
  throw new Error("The private folder snapshot exceeded its page limit.");
}

async function readText(record, native, fetchAsset, imported, rememberRaw) {
  const project = text => markdownFilingText(filingMarkdownSource(text, native, value(record,"relativePath"), imported));
  const raw = value(record, native ? "text" : "body");
  const asset = value(record, native ? "text_ckAsset" : "bodyAsset");
  if (native ? (!raw && asset) : value(record, "bodyStorageRaw") === "asset") {
    requireFact(asset && Number.isSafeInteger(asset.size) && asset.size >= 0);
    const url = cloudKitAssetURL(asset.downloadURL || asset.url);
    const response = await fetchAsset(url, { credentials: "omit", cache: "no-store", redirect: "error" });
    requireFact(response.ok);
    const bytes = await response.arrayBuffer();
    requireFact(bytes.byteLength === asset.size);
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    rememberRaw?.(text);
    return project(text);
  }
  requireFact(typeof raw === "string" && (native || [undefined, null, "inline"].includes(value(record, "bodyStorageRaw"))));
  rememberRaw?.(raw);
  return project(raw);
}

export async function filingSnapshot({ accountId, appleId, current, database, zoneID, native, richStore,
  privateNote, preparePrivate, organizationFor, readLocalFilingBody, rememberLocalFilingBody, adaptiveEnabled, markers,
  noteIds = new Set(), includeUnfiled = false, allowAbsentRichZone = includeUnfiled,
  proposalScan = includeUnfiled, importIds = new Set(), fetchAsset = fetch, localSnapshot = null }) {
  const zoneName = native ? "com.apple.coredata.cloudkit.zone" : "ArborNotes";
  const ownZone = zone => zone?.zoneName === zoneName && [zone.ownerName, zone.ownerRecordName]
    .every(owner => owner == null || owner === "_defaultOwner" || owner === appleId);
  requireFact(textId(accountId) && textId(appleId) && ownZone(zoneID) && current());
  async function legacyPage(token) {
    const request = metadataChangeOptions(native, zoneID);
    if (token) request.syncToken = token;
    const reply = await database.fetchRecordZoneChanges(request);
    const page = reply?.zones?.[0];
    requireFact(!reply?.hasErrors && !reply?.errors?.length && reply?.zones?.length === 1 && ownZone(page.zoneID) &&
      !page.serverErrorCode && Array.isArray(page.records) && (page.deletedRecords == null || Array.isArray(page.deletedRecords)) &&
      (page.moreComing == null || typeof page.moreComing === "boolean"));
    const rows = [...page.records, ...(page.deletedRecords || []).map(record => ({ ...record, deleted: true }))].map(record => {
      requireFact(!record.serverErrorCode && (!record.zoneID || ownZone(record.zoneID)) &&
        (record.deleted || isLibraryRecord(record, native) && textId(record.recordChangeTag)));
      return { id: record.recordName, record };
    });
    return { rows, more: !!page.moreComing, token: page.syncToken };
  }
  // A private, explicitly absent rich zone is a valid empty source for a
  // legacy-only proposal. Recheck absence at each write boundary.
  const absentToken = Symbol("absent private rich zone");
  async function richPage(token) {
    const page = await richStore.changes(token === absentToken ? undefined : token, {
      filingIds: noteIds, includeUnfiled, proposalMetadata: true,
    });
    if (allowAbsentRichZone && page.missing && (!token || token === absentToken)) {
      return {rows:[],more:false,token:"missing-rich-zone",absent:true};
    }
    requireFact(!page.missing && Array.isArray(page.entries));
    return { rows: page.entries.map(entry => ({ ...entry, id: "rich-note-" + entry.id })), more: page.more, token: page.cursor };
  }
  const localMode = Array.isArray(localSnapshot?.records) && Array.isArray(localSnapshot?.richNotes);
  const legacy = localMode
    ? { records: new Map(localSnapshot.records.map(record => [record.recordName, { id: record.recordName, record }])) }
    : await scan(legacyPage, current);
  const rich = localMode
    ? { records: new Map(localSnapshot.richNotes.filter(note => note?.recordName).map(note => [note.recordName, {
        id: note.recordName, revision: note.revision, folder: note.folderPath || "", modified: note.modifiedAt?.getTime?.() || 0,
        shared: note.shared === true, archived: note.archived === true, removed: note.removed === true,
        omitted: note.omitted === true, filingEligible: note.filingEligible !== false, filingText: note.filingText,
      }])) }
    : await scan(richPage, current);
  const folders = [], folderIDs = new Map(), byPath = new Map(), sources = new Map(), evidence = [];
  const reservedPaths = new Set();
  function reservePath(path) {
    for (let part = path; safePath(part); part = directory(part)) reservedPaths.add(pathKey(part));
  }
  const types = native ? ["CD_NoteFolder", "CD_CapturedNote"] : ["ArborFolder", "ArborNote"];
  const rows = [...legacy.records.values()].map(entry => entry.record).filter(record =>
    !record.deleted && !shared(record) && !archived(record) && !isPermanentlyDeletedNote(record));
  const folderRows = rows.filter(record => record.recordType === types[0]);
  const folderIdCounts = new Map(), folderPathCounts = new Map();
  if (proposalScan && !native) for (const record of folderRows) {
    const id = value(record, "folderUUID"), path = value(record, "relativePath");
    folderIdCounts.set(id, (folderIdCounts.get(id) || 0) + 1);
    if (safePath(path)) {
      reservePath(path);
      const key = pathKey(path);
      folderPathCounts.set(key, (folderPathCounts.get(key) || 0) + 1);
    }
  }
  const canonicalFolders = new Set();
  for (const record of folderRows) {
    const id = value(record, native ? "id" : "folderUUID");
    if (proposalScan && !native) {
      const path = value(record, "relativePath");
      if (!textId(id) || !safePath(path) || folderIdCounts.get(id) !== 1 || folderPathCounts.get(pathKey(path)) !== 1) continue;
    }
    requireFact(textId(id) && !canonicalFolders.has(canonicalID(id)));
    canonicalFolders.add(canonicalID(id));
    folderIDs.set(id, record);
  }
  function pathFor(id, seen = new Set()) {
    requireFact(!seen.has(id) && folderIDs.has(id));
    const folder = folderIDs.get(id);
    if (!native) return value(folder, "relativePath");
    seen.add(id);
    const parent = value(folder, "parentID"), name = value(folder, "name");
    requireFact(textId(name) && !name.includes("/"));
    return parent ? pathFor(parent, seen) + "/" + name : name;
  }
  for (const [id, record] of folderIDs) {
    const path = pathFor(id);
    requireFact(safePath(path) && !byPath.has(path));
    const folder = { id, name: path.split("/").pop(), path, accountId, record };
    reservePath(path);
    byPath.set(path, folder);
    folders.push(folder);
  }
  async function add(record, id, revision, folderId, body, title) {
    requireFact(current() && textId(revision) && !sources.has(id));
    if (localMode ? shared(record) : !await privateNote(record)) return;
    requireFact(current());
    const projection = { id, revision, title: title || "", body: await body(), accountId };
    requireFact(current() && typeof projection.body === "string");
    // The private snapshot owns eligibility. Only reuse a previously indexed
    // feature set when its vocabulary matches this fresh source projection.
    projection.organization = await verifiedOrganization(projection.title,projection.body,organizationFor?.(id,revision));
    requireFact(current());
    sources.set(id, { record, folderId, projection });
    if (folderId) evidence.push({ id, revision, folderId, title: projection.title, text: projection.body, organization:projection.organization, accountId });
  }
  const notes = rows.filter(record => record.recordType === types[1]);
  const richRecord = id => ({ recordName: id, fields: { noteUUID: { value: id.slice(10) } } });
  function verifiedLegacyBody(record, id, full) {
    requireFact(full?.recordName === id &&
      full.recordType === record.recordType && full.recordChangeTag === record.recordChangeTag &&
      !full.serverErrorCode && (!full.zoneID || ownZone(full.zoneID)) && !shared(full) && !archived(full) && current());
    return readText(full, native, fetchAsset, importIds.has(id), raw => rememberLocalFilingBody?.(id, record, raw));
  }
  async function legacyBody(record, id) {
    const reply = await database.fetchRecords([id], { zoneID });
    requireFact(!reply?.hasErrors && !reply?.errors?.length && reply?.records?.length === 1);
    return verifiedLegacyBody(record, id, reply.records[0]);
  }
  // Legacy and rich records can legitimately coexist. Their physical record
  // IDs differ and recency can pick either representation. Only use identities
  // that appear once, including when a hidden shadow carries the other copy.
  const identities = new Map();
  const countIdentity = id => { if (id) identities.set(id, (identities.get(id) || 0) + 1); };
  const legacyIdentity = record => {
    const uuid = value(record, native ? "id" : "noteUUID");
    return textId(uuid) ? uuid.toLowerCase() : "";
  };
  for (const { record } of legacy.records.values()) {
    if (record.recordType !== types[1]) continue;
    countIdentity(legacyIdentity(record));
    const path = value(record, "relativePath");
    if (proposalScan && !record.deleted && !isPermanentlyDeletedNote(record) && safePath(path) && !archived(record)) {
      reservePath(directory(path));
    }
  }
  for (const [id, row] of rich.records) {
    countIdentity(id.slice(10).toLowerCase());
    if (proposalScan && row.folder && !row.omitted && !row.removed) reservePath(row.folder);
  }
  const uniqueLegacy = record => {
    const uuid = legacyIdentity(record);
    return (!uuid || identities.get(uuid) === 1) && !rich.records.has(record.recordName);
  };
  const uniqueRich = id => identities.get(id.slice(10).toLowerCase()) === 1 && !legacy.records.has(id);

  if (proposalScan) {
    const candidates = [];
    for (const record of notes) {
      const id = record.recordName, path = value(record, "relativePath");
      if (!native && !safePath(path) || !uniqueLegacy(record)) continue;
      const location = native ? value(record, "folderID") : directory(path);
      const folder = native ? folderIDs.has(location) && location : byPath.get(location)?.id;
      if (location && !folder) continue;
      candidates.push({ id, record, revision: record.recordChangeTag, folderId: folder || "",
        modified: time(value(record, "modifiedAt") ?? value(record, "createdAt")),
        title: filingTitle(native, value(record, "userTitle"), importIds.has(id)) });
    }
    for (const [id, row] of rich.records) {
      if (row.removed || row.omitted || row.archived || localMode && (row.shared || !row.filingEligible) ||
          !textId(row.revision) || !uniqueRich(id)) continue;
      const folder = byPath.get(row.folder);
      if (row.folder && !folder) continue;
      candidates.push({ id, record: richRecord(id), revision: row.revision, folderId: folder?.id || "",
        modified: time(row.modified), title: "", rich: true, folder: row.folder });
    }
    const selected = includeUnfiled ? [
      ...candidates.filter(note => !note.folderId).sort(newestFirst).slice(0, 150),
      ...candidates.filter(note => note.folderId).sort(newestFirst).slice(0, 250),
    ] : candidates.filter(note => noteIds.has(note.id));
    if (!localMode && preparePrivate) await preparePrivate(selected.map(note => note.record));
    if (includeUnfiled) await (localMode ? readLocalProposalBodies(selected) : readProposalBodies(selected));
    else for (const note of selected) await add(note.record, note.id, note.revision, note.folderId, () => "", note.title);
  } else await collectFilingEvidence();

  async function readProposalBodies(selected) {
    const readable = [];
    for (const note of selected) {
      requireFact(current());
      if (await privateNote(note.record)) readable.push(note);
    }
    // A small batch limits bytes in memory while avoiding one request per note.
    for (const rich of [false, true]) {
      const notes = readable.filter(note => Boolean(note.rich) === rich);
      for (let start = 0; start < notes.length; start += 20) {
        requireFact(current());
        const batch = notes.slice(start, start + 20);
        const ids = batch.map(note => rich ? note.id.slice(10) : note.id);
        const records = rich ? await richStore.readProposalBatch(ids, current) : await legacyBatch(ids);
        for (const [index, note] of batch.entries()) {
          requireFact(current());
          const full = records.get(ids[index]);
          if (cloudKitRetryDelay(full) !== null) throw full;
          if (!full) continue;
          let body;
          try {
            if (rich) {
              requireFact(full.revision === note.revision && full.folder === note.folder && !full.shared && !full.archived);
              const { decodeDocument } = await import("./rich-document/writer.mjs");
              body = richFilingText(decodeDocument(full.body));
            } else body = await verifiedLegacyBody(note.record, note.id, full);
          } catch (error) {
            requireFact(current());
            if (cloudKitRetryDelay(error) !== null) throw error;
            continue;
          }
          await add(note.record, note.id, note.revision, note.folderId, () => body, note.title);
        }
      }
    }
  }

  async function readLocalProposalBodies(selected) {
    const legacy = selected.filter(note => !note.rich);
    const missing = legacy.filter(note => typeof readLocalFilingBody?.(note.id, note.record) !== "string");
    const fetched = new Map();
    for (let start = 0; start < missing.length; start += 20) {
      requireFact(current());
      const batch = missing.slice(start, start + 20);
      const rows = await legacyBatch(batch.map(note => note.id));
      for (const note of batch) {
        const full = rows.get(note.id);
        requireFact(full?.recordType === note.record.recordType && full.recordChangeTag === note.revision);
        fetched.set(note.id, full);
      }
    }
    for (const note of selected) {
      requireFact(current());
      if (note.rich) {
        const row = rich.records.get(note.id);
        if (!row?.filingEligible || row.shared || typeof row.filingText !== "string") continue;
        await add(note.record, note.id, note.revision, note.folderId, () => row.filingText, note.title);
        continue;
      }
      const cachedBody = readLocalFilingBody?.(note.id, note.record);
      const full = fetched.get(note.id);
      const body = typeof cachedBody === "string"
        ? () => markdownFilingText(filingMarkdownSource(cachedBody, native, value(note.record, "relativePath"), importIds.has(note.id)))
        : () => verifiedLegacyBody(note.record, note.id, full);
      await add(note.record, note.id, note.revision, note.folderId, body, note.title);
    }
  }

  async function legacyBatch(ids) {
    const reply = await database.fetchRecords(ids, { zoneID });
    const rateLimit = reply?.errors?.find(error => cloudKitRetryDelay(error) !== null);
    if (rateLimit) throw rateLimit;
    const expected = new Set(ids), records = new Map();
    for (const record of reply?.records || []) {
      if (expected.has(record?.recordName)) records.set(record.recordName, records.has(record.recordName) ? null : record);
    }
    return records;
  }

  async function collectFilingEvidence() {
    // A dangling path cannot be a destination or a reference. Exclude it
    // before fetching bodies so it cannot block every other folder.
    let visible = notes.filter(record => {
      if (!uniqueLegacy(record)) return false;
      if (includeUnfiled || noteIds.has(record.recordName)) return true;
      if (native) return folderIDs.has(value(record, "folderID"));
      const path = value(record, "relativePath");
      return safePath(path) && byPath.has(directory(path));
    });
    // Archived notes can retain paths to folders that no longer exist. They
    // and known shared notes are outside the filing evidence set, so their
    // paths must not affect whether the active library can be verified.
    let richVisible = [...rich.records.values()].filter(row => uniqueRich(row.id) && !row.omitted &&
      !row.removed && !row.archived && (!localMode || (!row.shared && row.filingEligible)) &&
      (byPath.has(row.folder) || includeUnfiled || noteIds.has(row.id)));
    requireFact(folders.length <= 200);
    if (localMode && adaptiveEnabled && visible.length + richVisible.length > 400 + noteIds.size) {
      // Enforce the matcher cap on eligible evidence, not on unrelated older
      // notes. Check the same revision-bound markers before loading bodies.
      const identities = visible.map(record => ({
        id: record.recordName, revision: record.recordChangeTag,
        folderId: native ? value(record, "folderID") : byPath.get(directory(value(record, "relativePath")))?.id
      })).concat(richVisible.map(row => ({ id: row.id, revision: row.revision, folderId: byPath.get(row.folder)?.id })));
      const references = identities.filter(entry => entry.folderId && !noteIds.has(entry.id));
      requireFact(references.length <= 2000 && references.every(entry => textId(entry.revision)));
      const signals = await markers.read(references);
      requireFact(current());
      const approved = new Set(signals.filter(signal => signal.accountId === accountId &&
        ["keep", "manual"].includes(signal.disposition)).map(signal => signal.noteId));
      visible = visible.filter(record => noteIds.has(record.recordName) || approved.has(record.recordName));
      richVisible = richVisible.filter(row => noteIds.has(row.id) || approved.has(row.id));
    }
    requireFact(visible.length + richVisible.length <= 400 + noteIds.size);
    if (!localMode && preparePrivate) await preparePrivate([...visible, ...richVisible.map(row => richRecord(row.id))]);
    const fetchedBodies = new Map();
    if (localMode) {
      const missing = visible.filter(record => typeof readLocalFilingBody?.(record.recordName, record) !== "string");
      for (let start = 0; start < missing.length; start += 20) {
        requireFact(current());
        const batch = missing.slice(start, start + 20);
        const fetched = await legacyBatch(batch.map(record => record.recordName));
        for (const record of batch) {
          const full = fetched.get(record.recordName);
          requireFact(full?.recordType === record.recordType && full.recordChangeTag === record.recordChangeTag);
          fetchedBodies.set(record.recordName, full);
        }
      }
    }
    for (const record of visible) {
      const id = record.recordName;
      const path = value(record, "relativePath");
      requireFact(native || safePath(path));
      const folder = native ? value(record, "folderID") : directory(path);
      const folderId = native ? folder : byPath.get(folder)?.id;
      if (folder) requireFact(folderIDs.has(folderId));
      const cachedBody = localMode ? readLocalFilingBody?.(id, record) : null;
      const body = typeof cachedBody === "string"
        ? () => markdownFilingText(filingMarkdownSource(cachedBody, native, path, importIds.has(id)))
        : () => localMode ? verifiedLegacyBody(record, id, fetchedBodies.get(id)) : legacyBody(record, id);
      await add(record, id, record.recordChangeTag, folderId || "", body,
        filingTitle(native, value(record, "userTitle"), importIds.has(id)));
    }
    const authorized = [];
    for (const row of richVisible) {
      requireFact(current() && textId(row.revision) && (!row.folder || byPath.has(row.folder)));
      const record = richRecord(row.id);
      if (localMode || await privateNote(record)) authorized.push({ row, record });
    }
    if (localMode) {
      for (const { row, record } of authorized) {
        requireFact(current() && typeof row.filingText === "string");
        await add(record, row.id, row.revision, byPath.get(row.folder)?.id || "", () => row.filingText, "");
      }
      return;
    }
    for (let start = 0; start < authorized.length; start += 20) {
      requireFact(current());
      const batch = authorized.slice(start, start + 20);
      const ids = batch.map(({ row }) => row.id.slice(10));
      const records = await richStore.readProposalBatch(ids, current);
      for (const [index, { row, record }] of batch.entries()) {
        const full = records.get(ids[index]);
        requireFact(full?.revision === row.revision && full.folder === row.folder && !full.shared && !full.archived);
        const { decodeDocument } = await import("./rich-document/writer.mjs");
        await add(record, row.id, row.revision, byPath.get(row.folder)?.id || "", () => richFilingText(decodeDocument(full.body)), "");
      }
    }
  }
  async function unchanged() {
    if (!current()) return false;
    if (localMode) return true;
    const [a, b] = await Promise.all([legacyPage(legacy.token), richPage(rich.absent ? absentToken : rich.token)]);
    return current() && rich.absent === (b.absent === true) && !a.more && !b.more && !a.rows.length && !b.rows.length && textId(a.token) && textId(b.token);
  }
  if (!await unchanged()) {
    throw Object.assign(new Error("Folder evidence is incomplete or changed."), { code: "FILING_SNAPSHOT_CHANGED" });
  }
  function pathAvailable(path, id, records = legacy.records) {
    const target = proposalScan ? pathKey(path) : path.toLowerCase();
    for (const { record } of records.values()) {
      if (record.recordName === id || record.deleted || isPermanentlyDeletedNote(record)) continue;
      const other = value(record, "relativePath");
      if (proposalScan) {
        if (pathKey(typeof other === "string" && other ? other : "Untitled.md") === target) return false;
        continue;
      }
      if (!safePath(other) || other.toLowerCase() === target) return false;
    }
    return true;
  }
  async function pathAvailableNow(path, id) {
    const fresh = await scan(legacyPage, current);
    if (!pathAvailable(path, id, fresh.records)) return false;
    const changes = await legacyPage(fresh.token);
    return current() && textId(changes.token) && !changes.more && !changes.rows.length;
  }
  return { snapshot: { accountId, id: crypto.randomUUID(), complete: true }, evidence, sources, folders,
    pathAvailable, pathAvailableNow, unchanged, folderPathOccupied: path => reservedPaths.has(pathKey(path)) };
}
