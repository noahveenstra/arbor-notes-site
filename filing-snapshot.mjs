// This reader has no dependency on the display cache. A change token is usable
// only after the last page of the requested private account zone was observed.
import { filingMarkdownSource, filingTitle } from "./filing-eligibility.mjs";
import { verifiedOrganization } from "./organization-features.mjs";
import { metadataChangeOptions, isLibraryRecord } from "./cloudkit-web-zone.mjs";
import { isPermanentlyDeletedNote } from "./note-metadata.mjs";
import { cloudKitAssetURL } from "./cloudkit-share-reader.mjs";
import { markdownFilingText, richFilingText } from "./filing-text.mjs";

const value = (record, name) => (record.fields?.[name] ?? record.fields?.["CD_" + name])?.value;
const textId = id => typeof id === "string" && id.trim() !== "";
const requireFact = fact => { if (!fact) throw new Error("Folder evidence is incomplete or changed."); };
const directory = path => path.split("/").slice(0, -1).join("/");
const safePath = path => textId(path) && path.split("/").every(part => part.trim() && ![".", ".."].includes(part));
const shared = record => Boolean(record.share || record.parent || record.shareInfo);
const archived = record => value(record, "archivedAt") != null || /^Archive\//iu.test(value(record, "relativePath") || "");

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

async function readText(record, native, fetchAsset, imported) {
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
    return project(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  }
  requireFact(typeof raw === "string" && (native || [undefined, null, "inline"].includes(value(record, "bodyStorageRaw"))));
  return project(raw);
}

export async function filingSnapshot({ accountId, appleId, current, database, zoneID, native, richStore,
  privateNote, preparePrivate, organizationFor, noteIds = new Set(), includeUnfiled = false, allowAbsentRichZone = includeUnfiled, importIds = new Set(), fetchAsset = fetch }) {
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
    const page = await richStore.changes(token === absentToken ? undefined : token,{filingIds:noteIds,includeUnfiled});
    if (allowAbsentRichZone && page.missing && (!token || token === absentToken)) {
      return {rows:[],more:false,token:"missing-rich-zone",absent:true};
    }
    requireFact(!page.missing && Array.isArray(page.entries));
    return { rows: page.entries.map(entry => ({ ...entry, id: "rich-note-" + entry.id })), more: page.more, token: page.cursor };
  }
  const [legacy, rich] = await Promise.all([scan(legacyPage, current), scan(richPage, current)]);
  const folders = [], folderIDs = new Map(), byPath = new Map(), sources = new Map(), evidence = [];
  const types = native ? ["CD_NoteFolder", "CD_CapturedNote"] : ["ArborFolder", "ArborNote"];
  const rows = [...legacy.records.values()].map(entry => entry.record).filter(record =>
    !record.deleted && !shared(record) && !archived(record) && !isPermanentlyDeletedNote(record));
  for (const record of rows.filter(record => record.recordType === types[0])) {
    const id = value(record, native ? "id" : "folderUUID");
    requireFact(textId(id) && !folderIDs.has(id));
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
    byPath.set(path, folder);
    folders.push(folder);
  }
  async function add(record, id, revision, folderId, body, title) {
    requireFact(current() && textId(revision) && !sources.has(id));
    if (!await privateNote(record)) return;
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
  const logicalNotes = new Set();
  const notes = rows.filter(record => record.recordType === types[1]);
  const richRecord = id => ({ recordName: id, fields: { noteUUID: { value: id.slice(10) } } });
  const visible = notes.filter(record => includeUnfiled || noteIds.has(record.recordName) ||
    (native ? value(record, "folderID") : directory(value(record, "relativePath") || "")));
  const richVisible = [...rich.records.values()].filter(row => !row.omitted && !row.removed && (row.folder || includeUnfiled || noteIds.has(row.id)));
  requireFact(visible.length + richVisible.length <= 400 + noteIds.size && folders.length <= 200);
  if (preparePrivate) await preparePrivate([...visible, ...richVisible.map(row => richRecord(row.id))]);
  for (const record of notes) {
    const id = record.recordName;
    const path = value(record, "relativePath");
    requireFact(native || safePath(path));
    const uuid = value(record, native ? "id" : "noteUUID")?.toLowerCase();
    if (uuid) { requireFact(!logicalNotes.has(uuid)); logicalNotes.add(uuid); }
    const folder = native ? value(record, "folderID") : directory(path);
    if (!folder && !includeUnfiled && !noteIds.has(id)) continue;
    const folderId = native ? folder : byPath.get(folder)?.id;
    if (folder) requireFact(folderIDs.has(folderId));
    await add(record, id, record.recordChangeTag, folderId || "", async () => {
      const reply = await database.fetchRecords([id], { zoneID });
      const full = reply?.records?.[0];
      requireFact(!reply?.hasErrors && !reply?.errors?.length && reply?.records?.length === 1 && full.recordName === id &&
        full.recordType === record.recordType && full.recordChangeTag === record.recordChangeTag &&
        !full.serverErrorCode && (!full.zoneID || ownZone(full.zoneID)) && !shared(full) && current());
      return readText(full, native, fetchAsset, importIds.has(id));
    }, filingTitle(native, value(record, "userTitle"), importIds.has(id)));
  }
  for (const [id, row] of rich.records) {
    requireFact(!legacy.records.has(id));
    if (row.removed) continue;
    requireFact(!logicalNotes.has(id.slice(10)));
    if (row.omitted) continue;
    const folder = byPath.get(row.folder);
    if (row.folder) requireFact(folder);
    if (folder || includeUnfiled || noteIds.has(id)) await add(richRecord(id),
      id, row.revision, folder?.id || "", async () => {
        const { decodeDocument } = await import("./rich-document/writer.mjs");
        return richFilingText(decodeDocument(row.body));
      }, "");
  }
  async function unchanged() {
    if (!current()) return false;
    const [a, b] = await Promise.all([legacyPage(legacy.token), richPage(rich.absent ? absentToken : rich.token)]);
    return current() && rich.absent === (b.absent === true) && !a.more && !b.more && !a.rows.length && !b.rows.length && textId(a.token) && textId(b.token);
  }
  requireFact(await unchanged());
  function pathAvailable(path, id, records = legacy.records) {
    const target = path.toLowerCase();
    for (const { record } of records.values()) {
      if (record.recordName === id || record.deleted || isPermanentlyDeletedNote(record)) continue;
      const other = value(record, "relativePath");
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
    pathAvailable, pathAvailableNow, unchanged };
}
