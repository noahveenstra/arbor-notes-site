import { cloudKitAssetURL } from "../cloudkit-share-reader.mjs";
import { originalDigest } from "./original.mjs";

// Private Web candidate. Release verification owns the signed schema and zone
// check. Shared notes must establish their own participant-authorized transport.
export const maxSharedAttachmentBytes = 300 * 1024 * 1024;
export const attachmentZone = Object.freeze({ zoneName: "ArborAttachmentOriginals-v1" });
export const recordType = "ArborAttachmentAssetV1";
// Production already has a plain String named metadata. That type cannot be
// changed to an encrypted string, so the description lives in a new field.
export const metadataField = "metadataJSON";
export const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;

// Same shape as payloadJSON and the other encrypted strings that already sync.
export function attachmentMetadataField(data) {
  return { type: "STRING", isEncrypted: true, value: JSON.stringify(data) };
}

// CloudKit's records/modify type token for an asset dictionary is ASSETID.
// ASSET is the schema field type. Sending it is rejected as unexpected input.
// The value keeps every key Apple's private-database asset dictionary requires.
export function attachmentAssetField(value) {
  return { type: "ASSETID", value };
}

export function privateOriginals(client, account, note, current, fetchOriginal = fetch) {
  if (!account || !uuid.test(note)) throw new Error("Invalid private attachment scope.");
  const check = () => { if (!current()) throw new Error("The attachment session changed."); };
  const replica = typeof client.readAsset === "function";
  function nameFor(id) {
    if (!uuid.test(id)) throw new Error("Invalid attachment identity.");
    return "original-" + note + "-" + id;
  }
  async function lookup(id) {
    check();
    const name = nameFor(id);
    const record = await client.lookupRecord(name, undefined, attachmentZone);
    check();
    const zone = record?.zoneID;
    const owner = zone?.ownerRecordName || zone?.ownerName;
    if (record?.recordName !== name || record.recordType !== recordType || !record.recordChangeTag || record.parent || record.share || record.shareInfo ||
        (zone && zone.zoneName !== attachmentZone.zoneName) || (owner && owner !== account && owner !== "_defaultOwner")) {
      throw new Error("The attachment belongs to a different note or account.");
    }
    const metadata = record.fields?.[metadataField] ?? (replica && record.fields?.metadata);
    const data = JSON.parse(metadata?.value || "null");
    const asset = record.fields?.asset?.value;
    if (data?.version !== 1 || data.note !== note || data.id !== id || typeof data.name !== "string" ||
        !Number.isSafeInteger(data.size) || data.size < 0 || !/^[a-f0-9]{64}$/u.test(data.digest) || asset?.size !== data.size) {
      throw new Error("The attachment metadata is incomplete.");
    }
    return { data, asset };
  }
  async function verified(original, signal) {
    check();
    signal?.throwIfAborted();
    if (!replica) return readVerifiedOriginal(original, signal, check, fetchOriginal);
    const { data, asset } = original;
    if (asset.sha256 !== data.digest) throw new Error("The original failed its integrity check.");
    const bytes = await client.readAsset(asset);
    signal?.throwIfAborted();
    check();
    return new File([bytes], data.name, { type: data.type });
  }
  async function read(id, signal, expected) {
    const original = await lookup(id);
    if (expected && ["note","id","size","name","type","digest"].some(k => expected[k] !== original.data[k])) {
      throw Error("The attachment changed.");
    }
    return verified(original, signal);
  }
  async function save(id, file, type, signal) {
    const name = nameFor(id);
    check();
    const digest = await originalDigest(file, check);
    const data = { version: 1, note, id, name: file.name, type, size: file.size, digest };
    const matches = existing => existing.data.digest === digest && existing.data.size === file.size &&
      existing.data.name === file.name && existing.data.type === type;
    await client.ensureRecordZone(attachmentZone);
    try {
      const existing = await lookup(id);
      if (matches(existing)) { await verified(existing, signal); return; }
      throw new Error("The original with this identity has different contents.");
    } catch (error) {
      if (!["UNKNOWN_ITEM", "RECORD_NOT_FOUND", "NOT_FOUND"].includes(error.code)) throw error;
    }
    check();
    signal?.throwIfAborted();
    const asset = replica ? file : await uploadOriginal(client, attachmentZone, name, file, check);
    const record = { recordName: name, recordType, fields: { [metadataField]: attachmentMetadataField(data), asset: attachmentAssetField(asset) } };
    let failure;
    try {
      const saved = await client.modifyRecords([{ operationType: "create", record }], attachmentZone, true);
      const rejected = saved.records?.[0];
      if (rejected?.serverErrorCode) {
        const error = new Error("iCloud could not create the attachment.");
        error.code = rejected.serverErrorCode;
        if (typeof rejected.reason === "string") error.reason = rejected.reason;
        throw error;
      }
    } catch (error) { failure = error; }
    check();
    // A lost receipt may already have committed. Never overwrite an original.
    try {
      const confirmed = await lookup(id);
      if (matches(confirmed)) { await verified(confirmed, signal); return; }
    }
    catch (error) { throw failure || error; }
    throw new Error("iCloud did not confirm this original.");
  }
  // Each completed upload was downloaded and verified before its staging
  // entry was cleared. Pinning another version only requires its record.
  async function confirmAvailable(id) {
    const original = await lookup(id);
    if (replica) await verified(original);
    else cloudKitAssetURL(original.asset.downloadURL);
  }
  return { read, save, confirmAvailable };
}

export async function readVerifiedOriginal({ data, asset }, signal, check, fetchOriginal = fetch, maxBytes = Infinity) {
  check();
  if (!Number.isSafeInteger(data.size) || data.size < 0 || data.size > maxBytes) {
    throw new RangeError("This attachment exceeds the download size limit.");
  }
  const response = await fetchOriginal(cloudKitAssetURL(asset.downloadURL), { signal, cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
  if (!response.ok || !response.body) throw new Error("The original could not be downloaded.");
  const length = response.headers.get("Content-Length");
  if (length !== null && (!/^\d+$/u.test(length) || Number(length) > maxBytes)) {
    void response.body.cancel().catch(() => {});
    throw new Error("The original failed its size check.");
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0, complete = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      check();
      if (done) { complete = true; break; }
      size += value.byteLength;
      if (size > data.size) throw new Error("The original failed its size check.");
      chunks.push(value);
    }
  } finally {
    if (!complete) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const file = new File(chunks, data.name, { type: data.type });
  if (size !== data.size || await originalDigest(file, check) !== data.digest) throw new Error("The original failed its integrity check.");
  return file;
}

// CloudKit Web Services records/modify accepts only this asset dictionary.
// downloadURL is returned when a record is fetched and is rejected on write.
// The private and shared databases also require the wrapping key and its checksum.
// Sending any other key, or omitting a required one, is a BAD_REQUEST.
const writableAssetKeys = ["wrappingKey", "fileChecksum", "receipt", "referenceChecksum"];

export function attachmentAssetValue(upload, byteCount) {
  if (!upload || typeof upload !== "object" || Array.isArray(upload) ||
      !Number.isSafeInteger(byteCount) || byteCount < 0 || upload.size !== byteCount) {
    throw new Error("The attachment upload is incomplete.");
  }
  const value = {};
  for (const key of writableAssetKeys) {
    const part = upload[key];
    if (typeof part !== "string" || !part) throw new Error("The attachment upload is incomplete.");
    value[key] = part;
  }
  value.size = byteCount;
  return value;
}

export async function uploadOriginal(client, zoneID, name, file, check) {
  const response = await client.requestAssetUploads([{ recordName: name, recordType, fieldName: "asset" }], zoneID);
  const token = response.tokens?.[0];
  // Apple's JS client pairs tokens by position. A single reply can contain
  // just the URL. Reject conflicting identifiers when the service echoes them.
  if (response.tokens?.length !== 1 || !token?.url ||
      (token.recordName != null && token.recordName !== name) ||
      (token.fieldName != null && token.fieldName !== "asset")) throw new Error("Unexpected attachment upload token.");
  check();
  const asset = attachmentAssetValue(await client.uploadAssetData(cloudKitAssetURL(token.url).href, file), file.size);
  check();
  return asset;
}

// Phone files live beside the note, not in its editable text. Never enumerate
// unrelated originals or infer a relationship from filenames or titles.
export async function phoneInventory(client, account, note, current) {
  if (!current() || !account || !uuid.test(note)) return [];
  const name = "phone-files-" + note;
  let row;
  try { row = await client.lookupRecord(name, ["payloadJSON"], attachmentZone); }
  catch (error) {
    if (["NOT_FOUND", "RECORD_NOT_FOUND", "UNKNOWN_ITEM", "ZONE_NOT_FOUND"].includes(error.code)) return [];
    throw error;
  }
  const owner = row?.zoneID?.ownerRecordName || row?.zoneID?.ownerName;
  if (!current() || row?.recordName !== name || row.recordType !== "ArborMetadataState" ||
      !row.recordChangeTag || row.parent || row.share || row.shareInfo ||
      (row.zoneID && row.zoneID.zoneName !== attachmentZone.zoneName) ||
      (owner && owner !== "_defaultOwner" && owner !== account)) throw Error("Invalid private inventory.");
  const payload = JSON.parse(row.fields?.payloadJSON?.value || "null");
  const ids = new Set();
  if (payload?.version !== 1 || payload.note !== note || !Array.isArray(payload.files)) throw Error("Invalid attachment list.");
  for (const f of payload.files) {
    if (f?.version !== 1 || f.note !== note || !uuid.test(f.id) || ids.has(f.id) ||
        typeof f.name !== "string" || !f.name || typeof f.type !== "string" ||
        !Number.isSafeInteger(f.size) || f.size < 0 || !/^[a-f0-9]{64}$/.test(f.digest)) throw Error("Invalid original.");
    ids.add(f.id);
  }
  return payload.files;
}
