// A private database bound to one unlocked replica. The existing browser clients
// speak two dialects (CloudKit JS and Web Services). Neither path uses the network
// here. Only replica.commit() can publish a revision.
import { collaborationZoneName, containerIdentifier, viewingZoneName } from "../cloudkit-share-reader.mjs";

const defaultZone = { zoneName: "_defaultZone" };
const webZone = { zoneName: "ArborNotes" };
const chunkSize = 4 * 1024 * 1024;
const maxAssetSize = 300 * 1024 * 1024;
const keyPattern = /^[0-9a-f]{64}$/;
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
const hash = async bytes => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
const named = value => typeof value === "string" && value.length > 0;
const array = value => Array.isArray(value) ? value : [value];

function requireValue(condition, code = "INVALID_ARGUMENTS") {
  if (!condition) throw Object.assign(new Error(code), { code, serverErrorCode: code });
}

function zoneKey(zone = defaultZone) {
  requireValue(named(zone?.zoneName));
  requireValue(![collaborationZoneName, viewingZoneName].includes(zone.zoneName) &&
    [zone.ownerName, zone.ownerRecordName].every(id => !id || id === "_defaultOwner"), "ACCESS_DENIED");
  return zone.zoneName;
}

function project(record, zoneID, keys) {
  const fields = keys ? Object.fromEntries(keys.filter(k => Object.hasOwn(record.fields, k)).map(k => [k, record.fields[k]])) : record.fields;
  return structuredClone({ ...record, fields, zoneID: { zoneName: zoneKey(zoneID) } });
}

function fieldType(name, value) {
  if (value instanceof Blob || name === "bodyAsset") return "ASSETID";
  if (/^(?:CD_)?(?:created|modified|archived)At$/.test(name)) return "TIMESTAMP";
  if (typeof value === "string") return "STRING";
  if (Number.isSafeInteger(value)) return "INT64";
}

async function splitAsset(blob, assets) {
  requireValue(blob.size <= maxAssetSize, "TOO_LARGE");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const parts = [];
  do {
    const id = hex(crypto.getRandomValues(new Uint8Array(32)));
    const start = parts.length * chunkSize;
    parts.push(id);
    assets.push({ id, bytes: bytes.subarray(start, start + chunkSize) });
  } while (parts.length * chunkSize < bytes.length);
  return { size: bytes.length, sha256: await hash(bytes), parts };
}

function validRef(ref) {
  return ref && Number.isSafeInteger(ref.size) && ref.size >= 0 && ref.size <= maxAssetSize &&
    keyPattern.test(ref.sha256) && Array.isArray(ref.parts) &&
    ref.parts.length === Math.max(1, Math.ceil(ref.size / chunkSize)) && ref.parts.every(id => keyPattern.test(id)) &&
    Object.keys(ref).every(key => ["size", "sha256", "parts"].includes(key));
}

async function patchFields(old, patch, assets) {
  requireValue(patch && !Array.isArray(patch) && Object.keys(patch).length);
  const fields = { ...old };
  for (const [name, field] of Object.entries(patch)) {
    requireValue(named(name) && !Object.hasOwn(Object.prototype, name) && field && Object.hasOwn(field, "value"));
    const original = old?.[name];
    const type = original?.type || field.type || fieldType(name, field.value);
    requireValue(!original?.type || !field.type || original.type === field.type ||
      (["ASSET", "ASSETID"].includes(type) && ["ASSET", "ASSETID"].includes(field.type)));
    requireValue(original?.isEncrypted == null || field.isEncrypted == null || original.isEncrypted === field.isEncrypted);
    let value = field.value;
    if (value instanceof Date) value = value.getTime();
    if (value != null) {
      if (type === "ASSET" || type === "ASSETID") {
        if (value instanceof Blob) value = await splitAsset(value, assets);
        else requireValue(validRef(value) && JSON.stringify(value) === JSON.stringify(original?.value), "UNSUPPORTED_ASSET");
      } else if (type === "STRING") requireValue(typeof value === "string");
      else if (type === "INT64" || type === "TIMESTAMP") requireValue(Number.isSafeInteger(value));
      else if (type === "DOUBLE") requireValue(Number.isFinite(value));
      else requireValue(original && JSON.stringify(original.value) === JSON.stringify(value), "UNSUPPORTED_FIELD");
    } else requireValue(value === null);
    const encrypted = original?.isEncrypted ?? field.isEncrypted;
    fields[name] = { value, ...(type && { type }), ...(encrypted != null && { isEncrypted: encrypted }) };
  }
  return fields;
}

export function createDatabase(replica) {
  let closed = false, snapshotVersion, index, writes = Promise.resolve();
  const cursors = new Map(), ensured = new Set();
  const check = () => requireValue(!closed, "AUTHENTICATION_REQUIRED");
  function snapshot() {
    check();
    if (!index || replica.version !== snapshotVersion) {
      const next = new Map();
      for (const { zoneID, record } of replica.records()) {
        const zone = zoneKey(zoneID);
        if (!next.has(zone)) next.set(zone, new Map());
        requireValue(named(record.recordName) && named(record.recordType) && named(record.recordChangeTag) &&
          !record.share && !record.shareInfo && !record.parent && !record.deleted &&
          !next.get(zone).has(record.recordName), "INTEGRITY");
        next.get(zone).set(record.recordName, record);
      }
      index = next;
      snapshotVersion = replica.version;
    }
    return index;
  }
  function rows(zoneID) { return snapshot().get(zoneKey(zoneID)) || new Map(); }

  async function readAsset(ref) {
    check();
    requireValue(validRef(ref), "UNSUPPORTED_ASSET");
    const bytes = new Uint8Array(ref.size);
    let offset = 0;
    for (const id of ref.parts) {
      const part = await replica.asset(id);
      check();
      requireValue(part instanceof Uint8Array && part.length === Math.min(chunkSize, ref.size - offset), "INTEGRITY");
      bytes.set(part, offset);
      offset += part.length;
    }
    requireValue(offset === ref.size && await hash(bytes) === ref.sha256, "INTEGRITY");
    check();
    return bytes;
  }

  async function ensureRecordZone(input) {
    const zoneName = zoneKey(typeof input === "string" ? { zoneName: input } : input);
    const alreadyExists = snapshot().has(zoneName) || ensured.has(zoneName);
    // Empty zones are virtual. The first record makes the zone durable.
    ensured.add(zoneName);
    return { alreadyExists, zoneID: { zoneName }, record: { zoneID: { zoneName } } };
  }

  async function listRecordZones() {
    const names = new Set([...snapshot().keys(), ...ensured]);
    return { zones: [...names].map(zoneName => ({ zoneID: { zoneName } })) };
  }

  async function lookupRecords(names, zoneID, keys) {
    check();
    // The transferred library has no share roots. Filing and on-device
    // discovery probe these two absent zones before using a private note.
    requireValue(![collaborationZoneName, viewingZoneName].includes(zoneID?.zoneName), "ZONE_NOT_FOUND");
    requireValue(Array.isArray(names) && names.length <= 200 && names.every(named));
    const group = rows(zoneID);
    return { records: names.map(name => group.has(name) ? project(group.get(name), zoneID, keys) :
      { recordName: name, serverErrorCode: "UNKNOWN_ITEM" }) };
  }

  // The editor only uses performQuery for launch-library.js title hydration.
  // Use the same field boundaries locally without searching private bodies.
  async function performQuery({ recordType, zoneID, filterBy, resultsLimit = 50 }) {
    const filter = filterBy?.[0];
    requireValue(filterBy?.length === 1 && filter.comparator === "CONTAINS_ALL_TOKENS" &&
      ((recordType === "ArborNote" && filter.fieldName === "relativePath") ||
       (recordType === "CD_CapturedNote" && filter.fieldName === "CD_userTitle")) &&
      named(filter.fieldValue?.value) && Number.isSafeInteger(resultsLimit) && resultsLimit > 0, "UNSUPPORTED_QUERY");
    const words = text => text.normalize("NFC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || [];
    const terms = words(filter.fieldValue.value);
    const records = [];
    for (const record of rows(zoneID).values()) {
      if (record.recordType !== recordType || record.fields.bodyStorageRaw?.value === "deleted") continue;
      const title = record.fields[filter.fieldName]?.value;
      if (!terms.length || !named(title)) continue;
      const tokens = new Set(words(title));
      if (terms.every(term => tokens.has(term))) records.push(project(record, zoneID));
      if (records.length >= Math.min(resultsLimit, 200)) break;
    }
    return { records };
  }

  async function lookupRecord(name, keys, zoneID) {
    const row = (await lookupRecords([name], zoneID, keys)).records[0];
    requireValue(!row.serverErrorCode, row.serverErrorCode);
    return row;
  }

  // Each cursor remembers the revisions the caller actually received. Comparing
  // that set, rather than just the root version, detects remote edits and deletes
  // even if a peer commits while this reader is between pages.
  async function fetchRecordZoneChanges(input, token, limit = 200) {
    const { zoneID, syncToken, resultsLimit = 200, desiredRecordTypes, desiredKeys } =
      input?.zoneID ? input : { zoneID: input, syncToken: token, resultsLimit: limit };
    const zone = zoneKey(zoneID);
    requireValue(zone !== defaultZone.zoneName && Number.isSafeInteger(resultsLimit) && resultsLimit > 0);
    const signature = JSON.stringify([zone, desiredRecordTypes, desiredKeys]);
    const before = cursors.get(syncToken);
    requireValue(!syncToken || before?.signature === signature, "CHANGE_TOKEN_EXPIRED");
    const known = new Map(before?.known);
    const group = rows(zoneID);
    const records = [];
    let moreComing = false;
    function full() {
      if (records.length < Math.min(resultsLimit, 200)) return false;
      moreComing = true;
      return true;
    }
    for (const [name, tag] of known) {
      if (group.has(name)) continue;
      if (full()) break;
      known.delete(name);
      records.push({ recordName: name, recordChangeTag: tag, deleted: true });
    }
    for (const record of group.values()) {
      if (desiredRecordTypes && !desiredRecordTypes.includes(record.recordType)) continue;
      if (known.get(record.recordName) === record.recordChangeTag) continue;
      if (full()) break;
      records.push(project(record, zoneID, desiredKeys));
      known.set(record.recordName, record.recordChangeTag);
    }
    const next = records.length || !before ? crypto.randomUUID() : syncToken;
    cursors.delete(next);
    cursors.set(next, { signature, known });
    if (cursors.size > 32) cursors.delete(cursors.keys().next().value);
    return { zones: [{ zoneID: { zoneName: zone }, records, moreComing, syncToken: next }] };
  }

  async function apply(operations, zoneID, atomic, canRetry = true) {
    const group = rows(zoneID);
    const expectedVersion = snapshotVersion;
    const names = new Set(), records = [], puts = [], deletes = [], assets = [];
    requireValue(Array.isArray(operations) && operations.length > 0 && operations.length <= 200);
    for (const { operationType, record } of operations) {
      const name = record?.recordName;
      requireValue(named(name) && !names.has(name));
      names.add(name);
      const old = group.get(name);
      const added = [];
      try {
        requireValue(["create", "update", "delete"].includes(operationType));
        requireValue(!record.share && !record.parent && !record.shareInfo && !record.deleted &&
          (!record.zoneID || zoneKey(record.zoneID) === zoneID.zoneName), "ACCESS_DENIED");
        if (operationType === "create") {
          requireValue(!old, "SERVER_RECORD_CHANGED");
          requireValue(!record.recordChangeTag);
        } else {
          requireValue(old, "UNKNOWN_ITEM");
          requireValue(record.recordChangeTag === old.recordChangeTag, "SERVER_RECORD_CHANGED");
        }
        if (operationType === "delete") {
          deletes.push({ zoneID, recordName: name });
          records.push({ recordName: name, deleted: true });
          continue;
        }
        requireValue(named(record.recordType) && (!old || old.recordType === record.recordType));
        const fields = await patchFields(old?.fields, record.fields, added);
        const timestamp = Date.now();
        const next = { ...old, recordName: name, recordType: record.recordType, fields,
          recordChangeTag: crypto.randomUUID(), created: old?.created ?? { timestamp }, modified: { timestamp } };
        assets.push(...added);
        puts.push({ zoneID, record: next });
        records.push(project(next, zoneID));
      } catch (error) {
        if (atomic || !error.serverErrorCode) throw error;
        records.push({ recordName: name, serverErrorCode: error.serverErrorCode });
      }
    }
    check();
    if (puts.length || deletes.length) {
      try { await replica.commit({ expectedVersion, puts, deletes, assets }); }
      catch (error) {
        // A different note or preference may have advanced the library head.
        // Re-evaluate the original record tags once against that new version.
        // Never replace a stale tag with a freshly fetched one.
        if (error.code === "CONFLICT" && canRetry && replica.refresh) {
          await replica.refresh();
          check();
          return apply(operations, zoneID, atomic, false);
        }
        if (error.code === "CONFLICT") requireValue(false, "SERVER_RECORD_CHANGED");
        throw error;
      }
      check();
    }
    return { records };
  }

  async function modifyRecords(operations, zoneID, atomic = true) {
    const zone = { zoneName: zoneKey(zoneID) };
    const input = structuredClone(operations);
    const result = writes.then(() => apply(input, zone, atomic));
    writes = result.catch(() => {});
    return result;
  }

  function encryptedString(recordType, recordName, field, value, recordChangeTag, zoneID) {
    requireValue(named(field) && typeof value === "string");
    const record = { recordType, recordName, recordChangeTag, fields: { [field]: { value, type: "STRING", isEncrypted: true } } };
    return modifyRecords([{ operationType: recordChangeTag ? "update" : "create", record }], zoneID).then(reply => reply.records[0]);
  }

  async function request(operation, body = {}) {
    switch (operation) {
      case "zones/list": return listRecordZones();
      case "zones/modify":
        requireValue(body.operations?.length === 1 && body.operations[0].operationType === "create");
        return { zones: [(await ensureRecordZone(body.operations[0].zone.zoneID)).record] };
      case "records/lookup": return lookupRecords(body.records.map(row => row.recordName), body.zoneID, body.desiredKeys);
      case "records/modify": return modifyRecords(body.operations, body.zoneID, body.atomic ?? true);
      case "changes/zone":
        requireValue(body.zones?.length === 1);
        return fetchRecordZoneChanges({ ...body.zones[0], resultsLimit: body.resultsLimit, desiredKeys: body.desiredKeys,
          desiredRecordTypes: body.desiredRecordTypes });
      default: requireValue(false, "UNSUPPORTED_OPERATION");
    }
  }

  // Consume Web Services requests entirely in memory. Never forward a URL,
  // token or request body. Blob writers bind to the database directly.
  async function fetchForSession(input, init, current = () => true) {
    try {
      check();
      const url = new URL(input);
      const prefix = "/database/1/" + containerIdentifier + "/production/private/";
      requireValue(current() && url.origin === "https://api.apple-cloudkit.com" && url.pathname.startsWith(prefix), "ACCESS_DENIED");
      const operation = url.pathname.slice(prefix.length);
      const payload = await request(operation, init?.body ? JSON.parse(init.body) : {});
      check();
      requireValue(current(), "AUTHENTICATION_REQUIRED");
      return Response.json({ ...payload, ckWebAuthToken: "replica" });
    } catch (error) {
      return Response.json({ serverErrorCode: error.code || "INTERNAL_ERROR" }, { status: 400 });
    }
  }

  const database = {
    databaseScope: "private",
    close() { closed = true; index = null; cursors.clear(); ensured.clear(); },
    transport: {
      get replicaDatabase() { return database; },
      fetchForSession, fetch: (input, init) => fetchForSession(input, init),
      hasToken: () => !closed,
      authTokenStore: { getToken: () => closed ? null : "replica", putToken() {} },
    },
    readAsset, ensureRecordZone, listRecordZones, lookupRecords, lookupRecord, modifyRecords, request,
    fetchAllRecordZones: listRecordZones, fetchRecordZoneChanges, performQuery,
    createEncryptedStringRecord: (type, name, key, value, zone) => encryptedString(type, name, key, value, null, zone),
    async updateEncryptedStringRecord(type, name, key, value, tag, zone) {
      requireValue(named(tag));
      return encryptedString(type, name, key, value, tag, zone);
    },
    async deleteRecord(name, zone) {
      const record = await lookupRecord(name, [], zone);
      return (await modifyRecords([{ operationType: "delete", record }], zone)).records[0];
    },
    async updateMetadataRecord(operation, zone = webZone) {
      requireValue(operation.operationType === "update");
      return (await modifyRecords([operation], zone)).records[0];
    },
    async updateMetadataRecords(operations, zone = webZone) {
      requireValue(operations.every(op => op.operationType === "update"));
      return modifyRecords(operations, zone, false);
    },
    async fetchRecords(input, { zoneID, desiredKeys } = {}) {
      const { records } = await lookupRecords(array(input), zoneID, desiredKeys);
      const errors = records.filter(row => row.serverErrorCode);
      return { records: records.filter(row => !row.serverErrorCode), errors, hasErrors: !!errors.length };
    },
    saveRecords(input, { zoneID } = {}) {
      return modifyRecords(array(input).map(record => ({ operationType: record.recordChangeTag ? "update" : "create", record })), zoneID);
    },
    deleteRecords(input, { zoneID } = {}) {
      return modifyRecords(array(input).map(record => ({ operationType: "delete", record })), zoneID);
    },
    newRecordsBatch({ zoneID } = {}) {
      const operations = [];
      return {
        create(record) { operations.push({ operationType: "create", record }); return this; },
        update(record) { operations.push({ operationType: "update", record }); return this; },
        delete(record) { operations.push({ operationType: "delete", record }); return this; },
        commit() { return modifyRecords(operations.splice(0), zoneID); },
      };
    },
  };
  return database;
}
