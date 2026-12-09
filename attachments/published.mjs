import { viewingZoneName } from "../cloudkit-share-reader.mjs";
import { attachmentAssetField, readVerifiedOriginal, recordType, uploadOriginal, uuid } from "./cloud.mjs";

function copyName(snapshot, id) {
  if (!uuid.test(id)) throw new Error("Invalid published file identity.");
  return snapshot + "-file-" + id;
}

// The checkpoint is still private while these children are prepared. Parenting
// that checkpoint to the published note commits the whole generation at once.
export async function copyPublishedFiles({ client, zoneID, snapshot, publication, check }) {
  for (const data of publication.files) {
    check();
    const file = await publication.read(data.id);
    const name = copyName(snapshot, data.id);
    check();
    const asset = await uploadOriginal(client, zoneID, name, file, check);
    const record = { recordType, recordName: name, parent: { recordName: snapshot },
      fields: { asset: attachmentAssetField(asset) } };
    const result = await client.modifyRecords([{ operationType: "create", record }], zoneID, true);
    check();
    if (result.records?.[0]?.recordName !== name || result.records[0].serverErrorCode) throw new Error("Couldn’t prepare a published file.");
    const saved = await client.lookupRecord(name, ["asset"], zoneID);
    if (saved.recordName !== name || saved.recordType !== recordType || saved.parent?.recordName !== snapshot ||
        saved.fields?.asset?.value?.size !== data.size) throw new Error("Incomplete published file.");
    await readVerifiedOriginal({ data, asset: saved.fields.asset.value }, undefined, check);
  }
}

export function publishedAttachments({ database, share, current, verifyAccess, fetchOriginal = fetch }) {
  const { noteID, zoneID, snapshot, checkpoint } = share;
  if (!share.publishedView || share.permission !== "READ_ONLY" || zoneID.zoneName !== viewingZoneName ||
      !checkpoint?.startsWith("snapshot-" + noteID + "-") || !uuid.test(noteID) ||
      !uuid.test(checkpoint.slice(noteID.length + 10, -3)) || !checkpoint.endsWith("-v1")) throw new Error("Invalid published snapshot.");
  const rows = new Map();
  for (const data of snapshot.publishedFiles || []) {
    if (!uuid.test(data.id) || typeof data.name !== "string" || typeof data.type !== "string" ||
        !/^[a-f0-9]{64}$/u.test(data.digest) || !Number.isSafeInteger(data.size) || data.size < 0 ||
        !Number.isSafeInteger(data.offset) || data.offset < 0 || rows.has(data.id)) throw new Error("Invalid published file.");
    rows.set(data.id, { id: data.id, tag: checkpoint, data: { ...data, anchor: { head: data.offset } } });
  }
  const check = () => { if (!current()) throw new Error("The published snapshot changed."); };
  async function authorized(id) {
    check();
    const access = await verifyAccess();
    check();
    if (!rows.has(id) || !access?.publishedView || access.permission !== "READ_ONLY" || access.noteID !== noteID ||
        access.zoneID.zoneName !== zoneID.zoneName || access.zoneID.ownerRecordName !== zoneID.ownerRecordName) throw new Error("Published access changed.");
    const { records } = await database.fetchRecords(noteID, { zoneID, desiredKeys: ["currentSnapshotRecordName"] });
    check();
    if (records?.[0]?.recordName !== noteID || records[0].fields?.currentSnapshotRecordName?.value !== checkpoint) throw new Error("Reopen the latest published snapshot.");
  }
  return {
    changes: async () => ({ rows: [...rows.values()], cursor: checkpoint, more: false }),
    canOpen: authorized,
    async read(id, signal) {
      await authorized(id);
      const name = copyName(checkpoint, id);
      const response = await database.fetchRecords(name, { zoneID, desiredKeys: ["asset"] });
      check();
      const record = response.records?.[0];
      if (record?.recordName !== name || record.recordType !== recordType || record.parent?.recordName !== checkpoint ||
          record.fields?.asset?.value?.size !== rows.get(id).data.size) throw new Error("Unexpected published file.");
      const asset = record.fields.asset.value;
      return readVerifiedOriginal({ data: rows.get(id).data, asset }, signal, check, fetchOriginal);
    },
  };
}

// Only names from the discarded publication are removed. These copies are
// independent of both the invited note and every newer publication.
export async function discardPublishedFiles(client, zoneID, checkpoint, files, check) {
  for (let i = 0; i < files.length; i += 100) {
    check();
    await client.modifyRecords(files.slice(i, i + 100).map(({ id }) => ({
      operationType: "delete", record: { recordName: copyName(checkpoint, id) },
    })), zoneID, false);
  }
}
