import { displayName, originalDigest } from "./original.mjs";
import { attachmentAssetField, attachmentMetadataField, metadataField, uploadOriginal, recordType, uuid } from "./cloud.mjs";

export function sharedAttachmentRecord({ noteID, id, data, asset }) {
  return {
    recordType, recordName: "attachment-" + noteID + "-" + id, parent: { recordName: noteID },
    fields: { [metadataField]: attachmentMetadataField(data), asset: attachmentAssetField(asset) },
  };
}

// Build shared attachment records before the root/checkpoint transaction. Their
// asset uploads are invisible until the atomic parent records are committed.
export async function stageSharedAttachmentRecords({ client, zoneID, noteID, attachments, anchored, check, maximumFiles = 198 }) {
  if (!attachments?.length) return [];
  if (attachments.length > maximumFiles) throw new Error("This note has too many files to start sharing at once.");
  const anchors = new Map((anchored || []).map(row => [row.id, row.anchor]));
  const used = new Set();
  const records = [];
  for (const item of attachments) {
    check();
    if (!item || !uuid.test(item.id) || used.has(item.id) || !(item.file instanceof Blob)) {
      throw new Error("A file in this note could not be prepared for sharing.");
    }
    used.add(item.id);
    const anchor = anchors.get(item.id);
    if (!anchor || typeof anchor !== "object") throw new Error("A file’s place in this note could not be preserved.");
    const name = "attachment-" + noteID + "-" + item.id;
    const fileName = displayName(item.file.name || item.name || item.label);
    const type = typeof item.type === "string" && item.type ? item.type : (item.file.type || "application/octet-stream");
    let digest, asset;
    try {
      digest = await originalDigest(item.file, check);
      check();
      asset = await uploadOriginal(client, zoneID, name, item.file, check);
    } catch (error) {
      throw new Error("Arbor couldn’t copy “" + fileName + "” into the shared note. No shared note was created.", { cause: error });
    }
    const data = { version: 1, id: item.id, note: noteID, name: fileName, type,
      size: item.file.size, digest, anchor, removed: false };
    records.push(sharedAttachmentRecord({ noteID, id: item.id, data, asset }));
  }
  return records;
}
