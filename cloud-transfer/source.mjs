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

function requireHistory(ok) {
  if (!ok) throw Object.assign(new Error("A note’s iCloud history is incomplete."), { code: "HISTORY_INCOMPLETE" });
}

// Older version manifests predate retainedOriginals. Check the actual history
// bytes and the structured references, without interpreting prose as a link.
async function historyText(encoding, data, check) {
  if (encoding === "json") return data;
  requireHistory(encoding === "gzip");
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

// Pages may interleave manifests and encrypted pieces. Discard each assembled
// history as soon as it verifies. Leftovers mean stale or missing records.
async function historyRecord(name, payload, { inventory, check }) {
  const match = /^(History-[a-f0-9]{64})(?:-([0-7]))?$/u.exec(name);
  requireHistory(match);
  const [, key, index] = match;
  const group = inventory.histories.get(key) || { pieces: new Map() };
  inventory.histories.set(key, group);
  if (index != null) {
    requireHistory(present(payload) && encoder.encode(payload).length <= 96 * 1024);
    group.pieces.set(Number(index), payload);
  } else {
    const manifest = parse(payload);
    requireHistory(manifest?.version === 1);
    if (manifest.format === "arbor-note-versions-deleted") {
      requireHistory(Object.keys(manifest).length === 2 && !group.pieces.size);
      inventory.histories.delete(key);
      return;
    }
    requireHistory(manifest.format === "arbor-note-versions" && Number.isInteger(manifest.count) &&
      manifest.count > 0 && manifest.count <= 8 && /^[a-f0-9]{64}$/u.test(manifest.digest));
    group.manifest = manifest;
  }
  const { manifest, pieces } = group;
  if (!manifest || pieces.size < manifest.count) return;
  requireHistory(pieces.size === manifest.count);
  const data = Array.from({ length: manifest.count }, (_, i) => {
    requireHistory(pieces.has(i));
    return pieces.get(i);
  }).join("");
  requireHistory(await digest(data) === manifest.digest);
  const rows = parse(await historyText(manifest.encoding, data, check));
  requireHistory(Array.isArray(rows));
  const ids = versionOriginals(rows);
  if (manifest.retainedOriginals !== undefined) {
    requireHistory(JSON.stringify(manifest.retainedOriginals) === JSON.stringify(ids));
  }
  for (const id of ids) inventory.retained.add(key + ":" + id);
  inventory.liveHistories.add(key);
  inventory.histories.delete(key);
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
    inventory.deletedHistories.add("History-" + await digest(JSON.stringify([scope, recordName])));
  }
  if (zoneID.zoneName === "ArborNoteVersionsV1" && recordName.startsWith("History-")) {
    try {
      await historyRecord(recordName, raw.fields.payloadJSON?.value, context);
    } catch {
      check();
      requireHistory(false);
    }
    check();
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
export async function* readPrivateLibrary({ client, current, signal, ownerRecordName, fetchAsset = fetch, onScope }) {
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
    originals: new Map(), required: [], histories: new Map(), liveHistories: new Set(), deletedHistories: new Set(),
    retained: new Set(), available: new Set()
  };
  const context = { check, signal, fetchAsset, inventory };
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
  for (const zoneName of [...names].sort()) {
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
        yield* exportRecord(row, zoneID, context);
      }
      if (!page.moreComing) break;
      cursor = page.syncToken;
      cursors.add(cursor);
    }
  }
  for (const [name, expected] of inventory.required) {
    const actual = inventory.originals.get(name);
    requireOriginal(actual && (!expected || ["digest", "name", "type", "size"].every(key => actual[key] === expected[key])));
  }
  requireHistory(!inventory.histories.size);
  for (const key of inventory.deletedHistories) requireHistory(!inventory.liveHistories.has(key));
  for (const reference of inventory.retained) requireOriginal(inventory.available.has(reference));
  check();
}
