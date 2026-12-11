import { withCloudKitReason } from "../cloudkit-encrypted-web-services.mjs";
import { ArborShareAccessError, collaborationZoneName, containerIdentifier } from "../cloudkit-share-reader.mjs";
import { displayName, originalDigest } from "./original.mjs";
import { attachmentAssetField, attachmentMetadataField, metadataField, readVerifiedOriginal, maxSharedAttachmentBytes, uploadOriginal, recordType, uuid } from "./cloud.mjs";

// Each file is a direct child of its invitation's root. The original and its
// encrypted presentation metadata travel together, independently of text edits.
export function sharedAttachments({ client, share, account, current, verifyAccess, fetchOriginal = fetch }) {
  const { noteID, zoneID, permission } = share;
  const scope = share.databaseScope || "shared";
  if (!uuid.test(noteID) || !account || client.environment !== "production" || client.containerIdentifier !== containerIdentifier ||
      !["private", "shared"].includes(scope) || client.databaseScope !== scope || zoneID?.zoneName !== collaborationZoneName ||
      !zoneID.ownerRecordName || (scope === "private" && account !== zoneID.ownerRecordName) ||
      !["READ_ONLY", "READ_WRITE"].includes(permission)) throw new ArborShareAccessError("A named Arbor invitation is required.");
  const prefix = "attachment-" + noteID + "-";
  function check() {
    if (!current()) throw new ArborShareAccessError("The shared note changed.");
  }
  async function authorize(write = false) {
    check();
    const access = await verifyAccess();
    check();
    if (!access || access.noteID !== noteID || access.zoneID?.zoneName !== zoneID.zoneName ||
        access.zoneID.ownerRecordName !== zoneID.ownerRecordName || access.permission !== permission ||
        (write && permission !== "READ_WRITE")) throw new ArborShareAccessError("Shared note access changed.");
  }
  function nameFor(id) {
    if (!uuid.test(id)) throw new Error("Invalid attachment identity.");
    return prefix + id;
  }
  function unpack(record, id) {
    if (record?.recordType !== recordType || record.recordName !== nameFor(id) || !record.recordChangeTag ||
        record.parent?.recordName !== noteID || record.deleted || (record.zoneID &&
        (record.zoneID.zoneName !== zoneID.zoneName || (record.zoneID.ownerRecordName && record.zoneID.ownerRecordName !== zoneID.ownerRecordName)))) {
      throw new Error("Unexpected shared attachment.");
    }
    const data = JSON.parse(record.fields?.[metadataField]?.value || "null");
    if (data?.version !== 1 || data.note !== noteID || data.id !== id || typeof data.name !== "string" ||
        typeof data.type !== "string" || !Number.isSafeInteger(data.size) || data.size < 0 ||
        !/^[a-f0-9]{64}$/u.test(data.digest) || typeof data.removed !== "boolean") throw new Error("Incomplete shared attachment.");
    return { id, data, asset: record.fields?.asset?.value, tag: record.recordChangeTag,
      uploader: record.created?.userRecordName, modifiedBy: record.modified?.userRecordName };
  }
  async function lookup(id, withAsset = false) {
    const record = await client.lookupRecord(nameFor(id), withAsset ? [metadataField, "asset"] : [metadataField], zoneID);
    check();
    return unpack(record, id);
  }
  async function original(row, signal) {
    if (row.data.removed || row.asset?.size !== row.data.size) throw new Error("This attachment is unavailable.");
    const file = await readVerifiedOriginal(row, signal, check, fetchOriginal, maxSharedAttachmentBytes);
    await authorize();
    return file;
  }
  return {
    async canOpen(id, tag) {
      await authorize();
      const row = await lookup(id);
      if (row.tag !== tag || row.data.removed) throw new Error("The attachment changed.");
    },
    async read(id, signal) {
      await authorize();
      return original(await lookup(id, true), signal);
    },
    async save(id, file, type, anchor, signal) {
      await authorize(true);
      const name = nameFor(id);
      const digest = await originalDigest(file, check);
      const data = { version: 1, id, note: noteID, name: displayName(file.name), type, size: file.size, digest, anchor, removed: false };
      let row;
      try { row = await lookup(id, true); }
      catch (error) { if (!["NOT_FOUND", "UNKNOWN_ITEM", "RECORD_NOT_FOUND"].includes(error.code)) throw error; }
      if (!row) {
        const asset = await uploadOriginal(client, zoneID, name, file, check);
        await authorize(true);
        const record = { recordType, recordName: name, parent: { recordName: noteID },
          fields: { [metadataField]: attachmentMetadataField(data), asset: attachmentAssetField(asset) } };
        // If the response is lost, Retry uses the same ID and verifies the committed record.
        const result = await client.modifyRecords([{ operationType: "create", record }], zoneID, true);
        check();
        const saved = result.records?.[0];
        if (saved?.serverErrorCode || saved?.recordName !== name) {
          throw Object.assign(new Error(withCloudKitReason("iCloud did not confirm the file (" + (saved?.serverErrorCode || "BAD_REQUEST") + ").", saved)), {
            code: saved?.serverErrorCode, reason: saved?.reason,
          });
        }
        row = await lookup(id, true);
      }
      if (row.data.digest !== digest || row.data.type !== type || row.data.name !== data.name || row.data.size !== file.size ||
          row.uploader !== account) throw new Error("The stored original does not match this upload.");
      await original(row, signal);
      return row;
    },
    async setRemoved(id, tag, removed) {
      await authorize(true);
      const row = await lookup(id);
      if (row.tag !== tag || row.data.removed === removed) throw new Error("The attachment changed. Reopen it and try again.");
      if (!removed && row.modifiedBy !== account) throw new ArborShareAccessError("Only the person who removed this attachment can undo it.");
      await authorize(true);
      const data = { ...row.data, removed };
      await client.updateMetadataRecord({ operationType: "update", record: { recordName: nameFor(id), recordType,
        recordChangeTag: tag, fields: { [metadataField]: attachmentMetadataField(data) } } }, zoneID);
      check();
      return lookup(id);
    },
    async changes(cursor) {
      check();
      const result = await client.request("changes/zone", { zones: [{ zoneID, ...(cursor ? { syncToken: cursor } : {}) }],
        desiredRecordTypes: [recordType], desiredKeys: [], resultsLimit: 100 });
      check();
      const zone = result.zones?.[0];
      if (zone?.serverErrorCode) throw Object.assign(new Error("Couldn’t refresh shared attachments."), { code: zone.serverErrorCode });
      if (zone?.zoneID?.zoneName !== zoneID.zoneName ||
          (zone.zoneID.ownerRecordName !== zoneID.ownerRecordName && !(scope === "private" && !zone.zoneID.ownerRecordName)) ||
          !zone.syncToken || (zone.moreComing && zone.syncToken === cursor)) throw new Error("Couldn’t refresh shared attachments.");
      const rows = [], names = new Set();
      for (const record of zone.records || []) {
        if (!record.recordName?.startsWith(prefix)) continue;
        const id = record.recordName.slice(prefix.length);
        if (!uuid.test(id)) continue;
        if (record.deleted) rows.push({ id, deleted: true });
        else if (record.recordType === recordType && (!record.parent || record.parent.recordName === noteID)) names.add(record.recordName);
      }
      if (names.size) {
        const response = await client.lookupRecords([...names], zoneID, [metadataField]);
        check();
        const records = new Map((response.records || []).map(record => [record.recordName, record]));
        for (const name of names) {
          const id = name.slice(prefix.length), record = records.get(name);
          if (record?.deleted || ["NOT_FOUND", "UNKNOWN_ITEM", "RECORD_NOT_FOUND"].includes(record?.serverErrorCode)) rows.push({ id, deleted: true });
          else rows.push(unpack(record, id));
        }
      }
      return { rows, cursor: zone.syncToken, more: zone.moreComing === true };
    },
  };
}
