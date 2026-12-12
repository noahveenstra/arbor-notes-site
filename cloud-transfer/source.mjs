import { cloudKitAssetURL, collaborationZoneName, viewingZoneName } from "../cloudkit-share-reader.mjs";
import { attachmentIdentity, versionOriginals } from "../attachments/references.mjs";

const chunkSize = 4 * 1024 * 1024;
const encoder = new TextEncoder();
const originalsZone = "ArborAttachmentOriginals-v1";
// The default zone does not support changes/zone. These are the two singleton
// records written without an explicit zone by the Web client.
const preferences = new Map([
  ["arbor-keyboard-shortcuts-v1", "ArborKeyboardShortcuts"],
  ["arbor-proofreading-dictionary-v1", "ArborProofreadingDictionary"]
]);

function requireData(condition) {
  if (!condition) throw new Error("The private iCloud library was incomplete or could not be verified.");
}

function present(value) {
  return typeof value === "string" && value.length > 0;
}

function readable(reply) {
  return reply && !reply.serverErrorCode && !reply.hasErrors && !reply.errors?.length;
}

function parse(text) {
  try { return JSON.parse(text); }
  catch { throw new Error("A private iCloud record could not be read."); }
}

async function digest(text) {
  const hash = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

// Sort object keys only. Field strings, even if they contain JSON or Markdown,
// are opaque authored data. Reject unexpected transport metadata at any depth.
function canonical(key, value) {
  requireData(!/^(?:ckWebAuthToken|ckAPIToken|authToken|apiToken|authorization|downloadURL|uploadURL|wrappingKey|receipt|arborUploadGrant|syncToken)$/iu.test(key));
  if (typeof value === "number" && Number.isInteger(value)) requireData(Number.isSafeInteger(value));
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(name => [name, value[name]]));
}

async function* download(asset, key, expected, { check, signal, fetchAsset }, consume) {
  const { size } = asset;
  requireData(Number.isSafeInteger(size) && size >= 0);
  const parts = Math.max(1, Math.ceil(size / chunkSize));
  const ids = [];
  const sha = await import("../vendor/js-sha256/sha256.min.js");
  const hash = (sha.default || globalThis.sha256).create();
  check();
  const url = cloudKitAssetURL(asset.downloadURL);
  let response;
  try {
    response = await fetchAsset(url, {
      cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal
    });
  } catch {
    check();
    throw new Error("An iCloud original could not be downloaded.");
  }
  requireData(response.status === 200 && response.body);
  const reader = response.body.getReader();
  let remaining = size;
  let bytes = new Uint8Array(Math.min(remaining, chunkSize)), offset = 0;
  async function item() {
    const part = ids.length;
    const id = await digest(JSON.stringify([...key, part]));
    ids.push(id);
    check();
    return { id, kind: "asset", bytes, part, parts };
  }
  try {
    check();
    for (;;) {
      const { done, value } = await reader.read();
      check();
      if (done) break;
      requireData(value.byteLength <= remaining);
      hash.update(value);
      consume?.(value);
      for (let start = 0; start < value.byteLength;) {
        const count = Math.min(bytes.length - offset, value.byteLength - start);
        bytes.set(value.subarray(start, start + count), offset);
        start += count;
        offset += count;
        remaining -= count;
        if (offset === bytes.length && remaining) {
          yield await item();
          check();
          bytes = new Uint8Array(Math.min(remaining, chunkSize));
          offset = 0;
        }
      }
    }
    const sha256 = hash.hex();
    requireData(!remaining && (!expected || sha256 === expected));
    yield await item();
    check();
    return { size, sha256, parts: ids };
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function requireOriginal(ok) {
  if (!ok) throw Object.assign(new Error("An original file is missing or incomplete in iCloud."), { code: "MISSING_ORIGINAL" });
}

function requireHistory(ok, reason = "format") {
  if (!ok) throw Object.assign(new Error("A note’s iCloud history is incomplete."), { code: "HISTORY_INCOMPLETE", reason });
}

// Older version manifests predate retainedOriginals. Check the actual history
// bytes and the structured references, without interpreting prose as a link.
async function historyText(encoding, data, check) {
  if (encoding === "json") return data;
  requireHistory(encoding === "gzip");
  requireHistory(typeof DecompressionStream === "function", "browser");
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let length = 0, text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      check();
      if (done) return text + decoder.decode();
      length += value.byteLength;
      requireHistory(length <= 32 * 1024 * 1024); // Same limit as note-versions.mjs.
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

const historyZone = "ArborNoteVersionsV1";
const historyName = /^(History-[a-f0-9]{64})(?:-([0-7]))?$/u;
const notFound = new Set(["UNKNOWN_ITEM", "NOT_FOUND", "RECORD_NOT_FOUND"]);

// Nothing from a history group enters an upload until its manifest, required
// pieces, digest, decoding and references all agree. Never log the group ID.
function envelope(row) {
  requireHistory(row, "manifest");
  const data = row.fields?.payloadJSON?.value;
  let value;
  try { value = JSON.parse(data); } catch { requireHistory(false, "format"); }
  requireHistory(value?.version === 1, "format");
  if (value.format === "arbor-note-versions-deleted") {
    requireHistory(Object.keys(value).length === 2, "format");
    return { count: 0 };
  }
  requireHistory(value.format === "arbor-note-versions" && Number.isInteger(value.count) &&
    value.count > 0 && value.count <= 8 && /^[a-f0-9]{64}$/u.test(value.digest), "format");
  return value;
}

async function verifiedHistory(key, group, check) {
  const root = group.get(key);
  const manifest = envelope(root);
  const rows = [root];
  if (!manifest.count) return { rows, ids: [] };
  let data = "";
  for (let i = 0; i < manifest.count; i++) {
    const row = group.get(key + "-" + i);
    const payload = row?.fields?.payloadJSON?.value;
    requireHistory(present(payload) && encoder.encode(payload).length <= 96 * 1024, "part");
    data += payload;
    rows.push(row);
  }
  requireHistory(await digest(data) === manifest.digest, "digest");
  check();
  let versions;
  try { versions = JSON.parse(await historyText(manifest.encoding, data, check)); }
  catch (error) {
    check();
    if (error.code === "HISTORY_INCOMPLETE") throw error;
    requireHistory(false, "decode");
  }
  requireHistory(Array.isArray(versions) && versions.every(row => typeof row?.body === "string"), "decode");
  let ids;
  try { ids = versionOriginals(versions); }
  catch { requireHistory(false, "attachments"); }
  if (manifest.retainedOriginals !== undefined) {
    requireHistory(JSON.stringify(manifest.retainedOriginals) === JSON.stringify(ids), "attachments");
  }
  return { rows, ids };
}

// Look up a whole suspect group together, not one replacement chunk mixed
// with a different revision from the paginated feed. Never trust a partial
// response, a different owner, or a different zone.
async function currentRows(names, zoneID, { client, check, verifyZone }) {
  check();
  let response;
  try { response = await client.lookupRecords(names, zoneID); }
  catch { check(); requireHistory(false, "lookup"); }
  check();
  requireHistory(readable(response) && Array.isArray(response.records), "lookup");
  const expected = new Set(names), result = new Map();
  for (const row of response.records) {
    requireHistory(expected.delete(row?.recordName), "lookup");
    if (row.zoneID) verifyZone(row.zoneID, zoneID.zoneName);
    if (notFound.has(row.serverErrorCode)) continue;
    requireHistory(readable(row) && !row.deleted && present(row.recordChangeTag) &&
      !row.share && !row.parent && !row.shareInfo, "lookup");
    result.set(row.recordName, row);
  }
  requireHistory(!expected.size, "lookup");
  return result;
}

async function* emitHistory(key, verified, zoneID, context) {
  const { inventory } = context;
  for (const id of verified.ids) inventory.retained.add(key + ":" + id);
  inventory.verified.set(key, verified.rows.map(row => row.recordChangeTag));
  inventory.histories.delete(key);
  for (const row of verified.rows) yield* exportRecord(row, zoneID, context);
}

async function* collectHistory(row, zoneID, context) {
  const { inventory, check } = context;
  const match = historyName.exec(row.recordName);
  requireHistory(match && row.recordType === "ArborMetadataState", "format");
  const key = match[1];
  const group = inventory.histories.get(key) || new Map();
  group.set(row.recordName, row);
  inventory.histories.set(key, group);
  // A late extra part must not create a second history after an earlier
  // group was verified. Validate it together with all other leftovers below.
  if (inventory.verified.has(key) || inventory.deletedHistories.has(key) || !group.has(key)) return;
  let verified;
  try {
    if (group.size !== envelope(group.get(key)).count + 1) return;
    verified = await verifiedHistory(key, group, check);
  } catch (error) {
    check();
    if (error.code !== "HISTORY_INCOMPLETE") throw error;
    return; // one targeted, read-only refetch at the end of the zone
  }
  yield* emitHistory(key, verified, zoneID, context);
}

async function* reconcileHistories(zoneID, context) {
  const { inventory, check } = context;
  for (const [key, group] of inventory.histories) {
    check();
    const deletion = inventory.deletedHistories.get(key);
    if (deletion) {
      const marker = group.get(key);
      if (marker && group.size === 1 && envelope(marker).count === 0) {
        yield* exportRecord(marker, zoneID, context);
        continue;
      }
      // A permanent note deletion and cleanup of its history are separate
      // writes. Only suppress former versions if the tombstone still matches.
      const { name, zone, tag, uuid } = deletion;
      const actual = (await currentRows([name], zone, context)).get(name);
      requireHistory(actual?.recordType === "ArborNote" && actual.recordChangeTag === tag &&
        actual.fields?.noteUUID?.value === uuid && actual.fields?.bodyStorageRaw?.value === "deleted" &&
        actual.fields?.schemaEpoch?.value === 2 && actual.fields.body?.value == null &&
        actual.fields.bodyAsset?.value == null, "deletion");
      // Retain a genuine deletion marker. Never copy the old history bytes.
      if (marker && envelope(marker).count === 0) yield* exportRecord(marker, zoneID, context);
      inventory.historyReport.retired++;
      continue;
    }
    const names = [key, ...Array.from({ length: 8 }, (_, i) => key + "-" + i)];
    const fresh = await currentRows(names, zoneID, context);
    requireHistory(fresh.has(key), group.has(key) ? "changed" : "manifest");
    for (const row of fresh.values()) requireHistory(row.recordType === "ArborMetadataState", "format");
    const verified = await verifiedHistory(key, fresh, check);
    const sent = inventory.verified.get(key);
    if (sent) {
      requireHistory(sent.length === verified.rows.length &&
        verified.rows.every((row, i) => sent[i] === row.recordChangeTag), "changed");
    } else {
      yield* emitHistory(key, verified, zoneID, context);
    }
    inventory.historyReport.rechecked++;
  }
  check();
}

const mediaField = /^(?:CD_)?(attachmentsData|additionalAudioClipsData|audioFileName)(?:_ckAsset)?$/u;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;

// Mirrored SwiftData attachment lists contain filenames, not the originals.
// Match only the immutable IDs used by iPhone's publishLocalMedia. Never
// assume that a transcript, filename or a metadata asset contains the file.
async function nativeMedia(fields, key, raw, inventory) {
  const kind = mediaField.exec(key)[1];
  if (!key.endsWith("_ckAsset") && fields[key].type === "BYTES") {
    raw = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(raw), c => c.charCodeAt(0)));
  }
  const files = kind === "audioFileName" ? [{ fileName: raw }] : typeof raw === "string" ? parse(raw) : raw;
  requireOriginal(Array.isArray(files));
  if (!files.length) return;
  const note = (fields.CD_id ?? fields.CD_noteUUID ?? fields.noteUUID ?? fields.id)?.value?.toLowerCase();
  requireOriginal(uuid.test(note));
  for (const file of files) {
    let id;
    if (kind === "attachmentsData") {
      id = file?.id?.toLowerCase();
      requireOriginal(uuid.test(id));
    } else {
      requireOriginal(present(file?.fileName));
      const hash = await digest(note.toUpperCase() + "/" + file.fileName);
      id = [hash.slice(0, 8), hash.slice(8, 12), hash.slice(12, 16), hash.slice(16, 20), hash.slice(20, 32)].join("-");
    }
    inventory.required.push(["original-" + note + "-" + id]);
  }
}

// Preserve every field in the private records, including archived rows and
// application tombstones. Refuse a partial response for a known body type.
function inspectRecord({ recordType, fields, recordName }, zoneName, inventory) {
  const storage = fields.bodyStorageRaw?.value;
  switch (recordType) {
    case "ArborNote": {
      if (storage === "deleted") {
        requireData(fields.schemaEpoch?.value === 2 && present(fields.noteUUID?.value) &&
          fields.body?.value == null && fields.bodyAsset?.value == null);
        return { removed: true };
      }
      const rich = zoneName === "ArborRichDocuments-v1";
      const asset = rich ? storage === "rich-v1-asset" : storage === "asset";
      const fingerprint = fields.contentFingerprint?.value?.toLowerCase();
      if (rich) requireData(fields.schemaEpoch?.value === 2 && present(fields.noteUUID?.value) &&
        recordName === "rich-note-" + fields.noteUUID.value.toLowerCase() && present(fingerprint));
      requireData(asset ? fields.bodyAsset?.value?.downloadURL :
        (rich ? storage === "rich-v1-inline" : !storage || storage === "inline") &&
        (typeof fields.body?.value === "string" || storage === "inline" && fields.body?.value == null && fingerprint));
      return { rich, asset, fingerprint };
    }
    case "ArborAttachmentAssetV1": {
      requireOriginal(fields.asset?.value?.downloadURL);
      // Earlier beta records used metadata. Never fall back past an
      // inaccessible encrypted field or rewrite the original field name.
      const meta = parse((fields.metadataJSON ?? fields.metadata)?.value);
      requireData(zoneName === originalsZone && meta?.version === 1 && uuid.test(meta.note) && uuid.test(meta.id) &&
        recordName === "original-" + meta.note + "-" + meta.id &&
        meta.size === fields.asset.value.size && /^[a-f0-9]{64}$/u.test(meta.digest));
      inventory.originals.set(recordName, meta);
      return { original: meta };
    }
    case "ArborMetadataState": {
      const payload = fields.payloadJSON?.value;
      requireData(present(payload));
      if (zoneName === originalsZone && recordName.startsWith("phone-files-")) {
        const data = parse(payload);
        requireOriginal(data?.version === 1 && uuid.test(data.note) && recordName === "phone-files-" + data.note && Array.isArray(data.files));
        const seen = new Set();
        for (const file of data.files) {
          requireOriginal(file.version === 1 && file.note === data.note && uuid.test(file.id) && !seen.has(file.id) &&
            present(file.name) && present(file.type) && Number.isSafeInteger(file.size) && file.size >= 0 &&
            /^[a-f0-9]{64}$/u.test(file.digest));
          seen.add(file.id);
          inventory.required.push(["original-" + data.note + "-" + file.id, file]);
        }
      }
      break;
    }
    case "ArborKeyboardShortcuts": requireData(typeof fields.shortcutsJSON?.value === "string"); break;
    case "ArborProofreadingDictionary": requireData(typeof fields.entriesJSON?.value === "string"); break;
    case "ArborFolder": requireData(typeof fields.relativePath?.value === "string"); break;
    case "ArborCollaborativeProfile": requireData(zoneName === "ArborPrivateProfile-v1"); break;
    case "CD_CapturedNote":
      requireData(fields.CD_collaborationDescriptorData?.value == null &&
        fields.CD_collaborationDescriptorData_ckAsset?.value == null &&
        (typeof fields.CD_text?.value === "string" || fields.CD_text_ckAsset?.value?.downloadURL));
      break;
    case "CD_NoteFolder": break;
    default: throw new Error("An unfamiliar iCloud record needs support before the library can be copied.");
  }
  return {};
}

function richReferences(source, note, inventory) {
  const doc = parse(source);
  requireData(doc?.format === "arbor.rich-text" && doc.version === 1 && Array.isArray(doc.blocks));
  function visit(block) {
    if (block.type === "attachment") {
      const match = attachmentIdentity.exec(block.attachmentId);
      requireData(match);
      inventory.required.push(["original-" + note + "-" + match[2]]);
    }
    block.blocks?.forEach(visit);
    block.items?.forEach(visit);
  }
  doc.blocks.forEach(visit);
}

async function* exportRecord(raw, zoneID, context) {
  const { recordType, recordName, recordChangeTag, created, modified } = raw;
  requireData(present(recordType) && present(recordName) && present(recordChangeTag) && !raw.deleted &&
    !raw.parent && !raw.share && !raw.shareInfo && readable(raw) && raw.fields && Object.keys(raw.fields).length);
  const { inventory, check } = context;
  const { rich, asset, fingerprint, original, removed } = inspectRecord(raw, zoneID.zoneName, inventory);
  if (removed) {
    const scope = zoneID.zoneName === "ArborRichDocuments-v1" ? "rich-v1" : "web";
    inventory.deletedHistories.set("History-" + await digest(JSON.stringify([scope, recordName])),
      { zone: zoneID, name: recordName, tag: recordChangeTag, uuid: raw.fields.noteUUID.value });
  }
  const key = [zoneID.zoneName, recordName];
  const fields = Object.create(null);
  let body = "";
  for (const name of Object.keys(raw.fields).sort()) {
    const field = raw.fields[name];
    requireData(field && Object.hasOwn(field, "value") && !field.serverErrorCode && !field.error &&
      !(field.isEncrypted && field.value == null));
    const { value, type, isEncrypted } = field;
    fields[name] = { value, type, isEncrypted };
    if (value == null) continue;
    const list = Array.isArray(value);
    const values = list ? value : [value];
    const media = mediaField.test(name);
    if (!/^ASSET/u.test(type) && !values.some(v => v?.downloadURL)) {
      if (media) await nativeMedia(raw.fields, name, value, inventory);
      continue;
    }
    const refs = [];
    for (const [index, descriptor] of values.entries()) {
      requireData(descriptor?.downloadURL && !descriptor.serverErrorCode);
      const isBody = name === "bodyAsset" && asset;
      const decoder = media || isBody && rich ? new TextDecoder("utf-8", { fatal: true }) : null;
      let content = "";
      refs.push(yield* download(descriptor, [...key, name, index], isBody ? fingerprint : name === "asset" ? original?.digest : null,
        context, decoder ? data => { content += decoder.decode(data, { stream: true }); } : null));
      if (media) await nativeMedia(raw.fields, name, content + decoder.decode(), inventory);
      if (isBody && rich) body = content + decoder.decode();
    }
    fields[name].value = list ? refs : refs[0];
  }
  if (original) {
    const history = "History-" + await digest(JSON.stringify(["rich-v1", "rich-note-" + original.note]));
    inventory.available.add(history + ":" + original.id);
  }
  if (!asset && fingerprint) requireData(await digest(fields.body?.value ?? "") === fingerprint);
  if (rich) richReferences(asset ? body : fields.body.value, fields.noteUUID.value.toLowerCase(), inventory);
  const record = { recordType, recordName, recordChangeTag, created, modified, fields };
  const bytes = encoder.encode(JSON.stringify({ zoneID, record }, canonical));
  const id = await digest(JSON.stringify(key));
  check();
  yield { id, kind: "record", bytes, part: 0, parts: 1 };
  check();
}

/**
 * Read only the signed-in container's private library. The two publication
 * zones hold collaboration copies and invitations, not private originals.
 * Treat the output as provisional until iteration finishes and a second scan
 * agrees by ID and digest. No local staging, account writes or sync cursors.
 */
export async function* readPrivateLibrary({ client, current, signal, ownerRecordName, fetchAsset = fetch, onScope, onHistory }) {
  function check() {
    signal?.throwIfAborted();
    if (client?.databaseScope !== "private" || !current()) throw new Error("An active private iCloud session is required.");
  }
  function verifyZone(zone, name) {
    requireData(present(name) && zone?.zoneName === name);
    for (const owner of [zone.ownerName, zone.ownerRecordName]) {
      if (!owner || owner === "_defaultOwner") continue;
      ownerRecordName ||= owner;
      requireData(owner === ownerRecordName);
    }
  }
  const inventory = {
    originals: new Map(), required: [], histories: new Map(), verified: new Map(), deletedHistories: new Map(),
    historyReport: { rechecked: 0, retired: 0 },
    retained: new Set(), available: new Set()
  };
  const context = { check, signal, fetchAsset, inventory, client, verifyZone };
  check();
  const listing = await client.listRecordZones();
  check();
  requireData(readable(listing) && !listing.moreComing && Array.isArray(listing.zones));
  const names = new Set();
  for (const zone of listing.zones) {
    const name = zone?.zoneID?.zoneName;
    requireData(readable(zone) && !zone.deleted && !names.has(name));
    verifyZone(zone.zoneID, name);
    names.add(name);
  }
  onScope?.({sharedZones:[collaborationZoneName,viewingZoneName].filter(name=>names.has(name)).length});
  check();
  const defaults = await client.lookupRecords([...preferences.keys()]);
  check();
  const pending = new Map(preferences);
  requireData(readable(defaults) && Array.isArray(defaults.records));
  for (const row of defaults.records) {
    requireData(pending.has(row?.recordName));
    const type = pending.get(row.recordName);
    pending.delete(row.recordName);
    if (row.zoneID) verifyZone(row.zoneID, "_defaultZone");
    if (["UNKNOWN_ITEM", "NOT_FOUND", "RECORD_NOT_FOUND"].includes(row.serverErrorCode)) continue;
    requireData(row.recordType === type);
    yield* exportRecord(row, { zoneName: "_defaultZone" }, context);
  }
  requireData(!pending.size);
  // See all note tombstones before considering any version payloads.
  const zones = [...names].filter(name => name !== historyZone).sort();
  if (names.has(historyZone)) zones.push(historyZone);
  for (const zoneName of zones) {
    if (["_defaultZone", collaborationZoneName, viewingZoneName].includes(zoneName)) continue;
    const zoneID = { zoneName };
    const seen = new Set(), cursors = new Set();
    let cursor;
    for (;;) {
      check();
      const reply = await client.fetchRecordZoneChanges(zoneID, cursor, 50);
      check();
      requireData(readable(reply) && Array.isArray(reply.zones) && reply.zones.length === 1);
      const page = reply.zones[0];
      verifyZone(page?.zoneID, zoneName);
      requireData(readable(page) && Array.isArray(page.records) && present(page.syncToken) &&
        (page.moreComing == null || typeof page.moreComing === "boolean") && !cursors.has(page.syncToken) &&
        (page.deletedRecords == null || Array.isArray(page.deletedRecords)));
      for (const row of [...page.records, ...(page.deletedRecords || []).map(item => ({ ...item, deleted: true }))]) {
        requireData(present(row?.recordName) && !row.serverErrorCode && !seen.has(row.recordName));
        seen.add(row.recordName);
        if (row.zoneID) verifyZone(row.zoneID, zoneName);
        if (row.deleted === true) continue;
        if (zoneName === historyZone && row.recordName.startsWith("History-")) {
          yield* collectHistory(row, zoneID, context);
        } else {
          yield* exportRecord(row, zoneID, context);
        }
      }
      if (!page.moreComing) break;
      cursor = page.syncToken;
      cursors.add(cursor);
    }
    if (zoneName === historyZone) yield* reconcileHistories(zoneID, context);
  }
  for (const [name, expected] of inventory.required) {
    const actual = inventory.originals.get(name);
    requireOriginal(actual && (!expected || ["digest", "name", "type", "size"].every(key => actual[key] === expected[key])));
  }
  for (const reference of inventory.retained) requireOriginal(inventory.available.has(reference));
  check();
  onHistory?.(inventory.historyReport);
}
