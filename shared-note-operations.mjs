import { cloudKitAssetURL, containerIdentifier } from "./cloudkit-share-reader.mjs";

const recordType = "ArborCollaborativeOperation";
const existingRecordCodes = new Set(["ALREADY_EXISTS", "EXISTS", "CONFLICT", "SERVER_RECORD_CHANGED"]);
const fields = ["payload", "payloadAsset", "documentID", "operationID"];
const maxInlineBytes = 400 * 1024;
const maxOperationBytes = 4 * 1024 * 1024;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u;
const base64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u;

function isPayload(value, maxBytes) {
  if (typeof value !== "string" || !value.length || value.length > Math.ceil(maxBytes / 3) * 4
      || !base64.test(value)) return false;
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return value.length * 3 / 4 - padding <= maxBytes;
}

async function readAsset(value, fetchImpl) {
  const url = cloudKitAssetURL(value?.downloadURL);
  const response = await fetchImpl(url, { cache: "no-store", credentials: "omit", redirect: "error" });
  if (!response.ok || !response.body) throw new Error("Couldn’t read the shared edit asset.");
  const reader = response.body.getReader();
  const buffer = new Uint8Array(maxOperationBytes);
  let offset = 0;
  try {
    while (true) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      if (offset + chunk.length > maxOperationBytes) throw new Error("The shared edit asset is too large.");
      buffer.set(chunk, offset);
      offset += chunk.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (!offset) throw new Error("The shared edit asset is empty.");
  const parts = [];
  for (let start = 0; start < offset; start += 8192) {
    parts.push(String.fromCharCode(...buffer.subarray(start, Math.min(start + 8192, offset))));
  }
  return btoa(parts.join(""));
}

export function createSharedNoteOperations({ client, noteID, zoneID, permission, databaseScope = "shared", currentSession, fetchImpl = fetch }) {
  if (client.containerIdentifier !== containerIdentifier || client.environment !== "production"
      || !["private", "shared"].includes(databaseScope) || client.databaseScope !== databaseScope || !uuid.test(noteID)
      || zoneID?.zoneName !== "ArborCollaborativeNotes-v1" || !zoneID.ownerRecordName
      || !["READ_ONLY", "READ_WRITE"].includes(permission)) {
    throw new TypeError("A production collaboration session is required.");
  }
  const prefix = `op-${noteID}-`;
  function operationName(name) {
    return typeof name === "string" && name.startsWith(prefix) && uuid.test(name.slice(prefix.length));
  }
  function checkCurrent() {
    if (!currentSession()) throw new Error("The shared-note session changed.");
  }
  function inNote(record) {
    return record.recordType === recordType && operationName(record.recordName)
      && record.parent?.recordName === noteID;
  }
  function ownZone(zone) {
    const returned = zone.zoneID;
    return returned?.zoneName === zoneID.zoneName && (returned.ownerRecordName === zoneID.ownerRecordName
      || (databaseScope === "private" && returned.ownerRecordName == null));
  }

  async function lookup(names) {
    checkCurrent();
    const response = await client.lookupRecords(names, zoneID, fields);
    checkCurrent();
    if (response.records?.length !== names.length) throw new Error("CloudKit returned an incomplete set of shared edits.");
    const byName = new Map(response.records.map(record => [record.recordName, record]));
    return names.map(name => {
      const record = byName.get(name);
      if (!record || record.serverErrorCode || record.deleted || !inNote(record)
          || record.fields?.documentID?.value?.toLowerCase?.() !== noteID
          || record.fields?.operationID?.value?.toLowerCase?.() !== name.slice(prefix.length)) {
        throw new Error("CloudKit returned an unexpected shared edit.");
      }
      return record;
    });
  }

  return {
    async readPage(syncToken) {
      checkCurrent();
      const response = await client.request("changes/zone", {
        zones: [{ zoneID, ...(syncToken ? { syncToken } : {}) }],
        desiredRecordTypes: [recordType],
        desiredKeys: [],
        resultsLimit: 100,
      });
      checkCurrent();
      const zone = response.zones?.find(ownZone);
      if (!zone || zone.serverErrorCode || typeof zone.syncToken !== "string" || !zone.syncToken
          || (zone.moreComing && zone.syncToken === syncToken)) {
        throw new Error("CloudKit could not advance the shared edit cursor.");
      }
      const names = [...new Set((zone.records || []).filter(record => !record.deleted && record.recordType === recordType
        && operationName(record.recordName) && (!record.parent || inNote(record))).map(record => record.recordName))];
      const records = names.length ? await lookup(names) : [];
      const updates = [];
      for (const record of records) {
        const value = record.fields?.payload?.value;
        if (isPayload(value, maxOperationBytes)) {
          updates.push(value);
        } else if (record.fields?.payloadAsset?.value) {
          checkCurrent();
          updates.push(await readAsset(record.fields.payloadAsset.value, fetchImpl));
        } else {
          throw new Error("CloudKit did not expose the shared edit payload.");
        }
      }
      checkCurrent();
      return { updates, syncToken: zone.syncToken, moreComing: zone.moreComing === true };
    },

    async append({ id, update, createdAt }) {
      checkCurrent();
      if (permission !== "READ_WRITE") throw new Error("This invitation grants view-only access.");
      if (!uuid.test(id) || !isPayload(update, maxInlineBytes) || !Number.isSafeInteger(createdAt)) {
        throw new TypeError("A valid collaboration edit is required.");
      }
      const recordName = prefix + id;
      const operations = [{
        operationType: "create",
        record: {
          recordName,
          recordType,
          parent: { recordName: noteID, action: "NONE" },
          fields: {
            documentID: { type: "STRING", value: noteID.toUpperCase(), isEncrypted: true },
            operationID: { type: "STRING", value: id.toUpperCase(), isEncrypted: true },
            createdAt: { type: "TIMESTAMP", value: createdAt, isEncrypted: true },
            payload: { type: "BYTES", value: update, isEncrypted: true },
          },
        },
      }];
      try {
        const response = await client.modifyRecords(operations, zoneID, true);
        const saved = response.records?.[0];
        if (saved?.recordName !== recordName || (saved.serverErrorCode && !existingRecordCodes.has(saved.serverErrorCode))) {
          throw new Error("CloudKit did not confirm the shared edit write.");
        }
      } catch (error) {
        if (!existingRecordCodes.has(error.code)) throw error;
      }
      const [record] = await lookup([recordName]);
      if (record.fields.payload?.value !== update) throw new Error("CloudKit stored a different shared edit.");
      return id;
    },
  };
}
