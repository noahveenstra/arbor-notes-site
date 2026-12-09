import { metadataField } from "./attachments/cloud.mjs";
import {
  cloudKitAssetURL, collaborationZoneName, containerIdentifier, privateShareMembers, readCollaborationCheckpoint, viewingZoneName,
} from "./cloudkit-share-reader.mjs";
import { openSharedNoteReplica } from "./shared-note-engine.mjs";
import { createSharedNoteProfiles } from "./shared-note-profiles.mjs";

const noteType = "ArborCollaborativeNote";
const snapshotType = "ArborCollaborativeSnapshot";
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u;
const absent = new Set(["NOT_FOUND", "RECORD_NOT_FOUND", "UNKNOWN_ITEM", "ZONE_NOT_FOUND"]);
const existing = new Set(["ALREADY_EXISTS", "EXISTS", "CONFLICT"]);
export const ownerAccessInterval = 12_000;
const checkpointKeys = ["currentSnapshotRecordName"];
const maxOwnerSnapshotSize = 15 * 1024 * 1024;

function encrypted(type, value) { return { type, value, isEncrypted: true }; }

async function encodeSnapshot(noteID, source) {
  const replica = await openSharedNoteReplica({ noteID, initial: source });
  try {
    const initial = await replica.snapshot();
    const attachmentAnchors = [];
    for (const attachment of source.attachments || []) {
      if (!attachment?.file) continue;
      const offset = attachment.offset;
      if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("A file’s place in this note could not be preserved.");
      const anchor = await replica.anchor({ anchor: offset, head: offset, anchorAffinity: -1, headAffinity: -1 });
      attachmentAnchors.push({ id: attachment.id, anchor });
    }
    return {
      ...initial,
      bodyMarkdown: source.bodyMarkdown,
      stateUpdate: await replica.exportState(),
      attachmentAnchors,
    };
  } finally {
    replica.close();
  }
}

export function createWebShareOwner({ client, privateDatabase, accountID, currentSession, makeSnapshot = encodeSnapshot, publishedView = false }) {
  if (client.containerIdentifier !== containerIdentifier || client.environment !== "production"
      || client.databaseScope !== "private" || typeof accountID !== "string" || !accountID) {
    throw new TypeError("A signed-in production owner is required.");
  }
  const zoneID = { zoneName: publishedView ? viewingZoneName : collaborationZoneName, ownerRecordName: accountID };
  const verifiedRoots = new Map();
  function checkCurrent() {
    if (!currentSession()) throw new Error("The sharing account changed.");
  }
  function ownerAccess(noteID) {
    if (typeof noteID !== "string" || !uuidPattern.test(noteID)) throw new Error("The note does not have a shared document identity.");
    return { noteID, zoneID, permission: publishedView ? "READ_ONLY" : "READ_WRITE", databaseScope: "private" };
  }

  function rememberVerifiedRoot(route, root) {
    const { noteID } = route;
    const pointer = root.fields?.currentSnapshotRecordName?.value;
    if (root.serverErrorCode || root.deleted || root.recordType !== noteType || root.recordName !== noteID
        || typeof pointer !== "string" || !pointer.startsWith(`snapshot-${noteID}-`)
        || !pointer.endsWith("-v1") || !uuidPattern.test(pointer.slice(noteID.length + 10, -3))) return null;
    const prepared = { ...route, root, verifiedAt: Date.now() };
    verifiedRoots.set(noteID, prepared);
    return prepared;
  }

  async function findRoot(noteID) {
    const route = ownerAccess(noteID);
    checkCurrent();
    verifiedRoots.delete(noteID);
    let response;
    try {
      response = await client.lookupRecords([noteID], zoneID, checkpointKeys);
    } catch (error) {
      if ((error?.code || error?.serverErrorCode) === "ZONE_NOT_FOUND") return null;
      throw error;
    }
    checkCurrent();
    const root = response?.records?.[0];
    if (response?.records?.length !== 1 || root?.recordName !== noteID) {
      throw new Error("iCloud could not confirm this note’s sharing state.");
    }
    if (absent.has(root.serverErrorCode)) return null;
    const prepared = rememberVerifiedRoot(route, root);
    if (!prepared) throw new Error("iCloud returned a shared note with an invalid checkpoint.");
    return prepared;
  }

  async function members(noteID, ownerName) {
    const prepared = await findRoot(noteID);
    const shareID = prepared?.root.share?.recordName;
    if (!shareID) return [];
    const response = await privateDatabase.fetchRecords(shareID, { zoneID });
    checkCurrent();
    const share = response?.records?.[0];
    const participants = share?.participants ?? share?.users;
    if (response?.hasErrors || share?.recordName !== shareID || share.recordType !== "cloudkit.share"
        || share.deleted || !Array.isArray(participants)) throw new Error("Sharing details are unavailable.");
    const roster = privateShareMembers(share, accountID, ownerName || "Owner");
    if (roster.length < 2) return [];
    const profiles = createSharedNoteProfiles({ client, share: prepared, accountID, currentSession });
    const photos = await profiles.read(roster.map(member => member.accountID)).catch(() => new Map());
    checkCurrent();
    return roster.map(member => ({ ...member, photo: photos.get(member.accountID) }));
  }

  async function open(noteID, cached) {
    checkCurrent();
    const recent = verifiedRoots.get(noteID);
    const prepared = recent && Date.now() - recent.verifiedAt < ownerAccessInterval
      ? recent : await findRoot(noteID);
    if (!prepared) return null;
    const pointer = prepared.root.fields.currentSnapshotRecordName.value;
    const snapshot = cached?.pointer === pointer && cached.snapshot?.stateUpdate
      ? cached.snapshot : await readCollaborationCheckpoint(privateDatabase, prepared);
    checkCurrent();
    return { ...prepared, snapshot };
  }

  async function prepare(noteID, source, publication) {
    ownerAccess(noteID);
    const previous = await findRoot(noteID);
    if (previous && !publishedView) return previous;
    if (previous && !previous.root.recordChangeTag) throw new Error("iCloud could not confirm the published version.");
    const snapshot = await makeSnapshot(noteID, source);
    checkCurrent();
    if (publishedView && publication?.files.length) snapshot.publishedFiles = publication.files;
    const { attachmentAnchors = [], ...snapshotData } = snapshot;
    const data = new Blob([JSON.stringify(snapshotData)]);
    if (data.size > maxOwnerSnapshotSize) throw new Error("This note is too large to start sharing on Web.");
    await client.ensureRecordZone(zoneID);
    checkCurrent();
    const snapID = `snapshot-${noteID}-${crypto.randomUUID()}-v1`;
    const upload = (await client.requestAssetUploads([
      { recordType: snapshotType, recordName: snapID, fieldName: "payloadAsset" },
    ], zoneID))?.tokens?.[0];
    checkCurrent();
    if (upload?.recordName !== snapID || upload.fieldName !== "payloadAsset") {
      throw new Error("iCloud did not issue a checkpoint upload for this note.");
    }
    const asset = await client.uploadAssetData(cloudKitAssetURL(upload.url).href, data);
    checkCurrent();
    if (!asset.receipt || asset.size !== data.size || !asset.referenceChecksum || !asset.wrappingKey) {
      throw new Error("iCloud did not confirm the encrypted checkpoint asset.");
    }
    const now = Date.now();
    const rootOperation = previous
      ? { operationType: "update", record: { recordType: noteType, recordName: noteID,
        recordChangeTag: previous.root.recordChangeTag, fields: { currentSnapshotRecordName: encrypted("STRING", snapID) } } }
      : { operationType: "create", record: { recordType: noteType, recordName: noteID, fields: {
        documentID: encrypted("STRING", noteID.toUpperCase()),
        createdAt: encrypted("TIMESTAMP", now),
        schemaVersion: encrypted("INT64", 1),
        currentSnapshotRecordName: encrypted("STRING", snapID),
      } } };
    const checkpoint = { recordType: snapshotType, recordName: snapID, fields: {
      payloadAsset: { type: "ASSET", value: asset },
      revision: encrypted("BYTES", snapshot.stateVector),
      createdAt: encrypted("TIMESTAMP", now),
    } };
    // CloudKit Web Services accepts only recordName in the special parent field.
    let attachCheckpoint = { operationType: "create", record: { ...checkpoint, parent: { recordName: noteID } } };
    let sharedAttachmentRecords = [];
    if (!publishedView && source.attachments?.length) {
      const { stageSharedAttachmentRecords } = await import("./attachments/shared-copy.mjs");
      sharedAttachmentRecords = await stageSharedAttachmentRecords({ client, zoneID, noteID,
        attachments: source.attachments, anchored: attachmentAnchors, check: checkCurrent,
        maximumFiles: 200 - (previous ? 3 : 2) });
      checkCurrent();
    }
    if (publishedView && publication?.files.length) {
      const { copyPublishedFiles, discardPublishedFiles } = await import("./attachments/published.mjs");
      const staged = await client.modifyRecords([{ operationType: "create", record: checkpoint }], zoneID, true);
      const saved = staged.records?.[0];
      if (saved?.recordName !== snapID || saved.serverErrorCode) throw new Error("Couldn’t stage the published snapshot.");
      const tag = saved.recordChangeTag || (await client.lookupRecord(snapID, [], zoneID)).recordChangeTag;
      if (!tag) throw new Error("Couldn’t verify the staged checkpoint.");
      try {
        await copyPublishedFiles({ client, zoneID, snapshot: snapID, publication, check: checkCurrent });
      } catch (error) {
        // No root mutation has been sent: this generation was never shared.
        checkCurrent();
        await discardPublishedFiles(client, zoneID, snapID, publication.files, checkCurrent).catch(() => {});
        checkCurrent();
        await client.modifyRecords([{ operationType: "delete", record: { recordName: snapID } }], zoneID).catch(() => {});
        throw error;
      }
      checkCurrent();
      attachCheckpoint = { operationType: "update", record: { recordType: snapshotType, recordName: snapID,
        recordChangeTag: tag, parent: { recordName: noteID } } };
    }
    const priorSnapshot = previous && publishedView
      ? await readCollaborationCheckpoint(privateDatabase, previous).catch(() => null) : null;
    checkCurrent();
    const response = await client.modifyRecords([
      rootOperation, attachCheckpoint,
      ...sharedAttachmentRecords.map(record => ({ operationType: "create", record })),
      ...(previous ? [{ operationType: "delete", record: {
        recordName: previous.root.fields.currentSnapshotRecordName.value,
      } }] : []),
    ], zoneID, true);
    checkCurrent();
    const byName = new Map((response?.records || []).map(record => [record.recordName, record]));
    const root = byName.get(noteID);
    const child = byName.get(snapID);
    if (!publishedView && existing.has(root?.serverErrorCode)) {
      const winner = await findRoot(noteID);
      if (winner) return winner;
    }
    const failedFile = sharedAttachmentRecords.find(record => {
      const saved = byName.get(record.recordName);
      return !saved || saved.serverErrorCode;
    });
    if (failedFile) {
      const name = JSON.parse(failedFile.fields[metadataField].value).name;
      throw new Error("iCloud couldn’t add “" + name + "” to the shared note. No shared note was created.");
    }
    if (response.records?.length !== (previous ? 3 : 2) + sharedAttachmentRecords.length || !root || root.serverErrorCode || !child || child.serverErrorCode) {
      throw new Error("iCloud could not prepare the collaborative note.");
    }
    const confirmed = await findRoot(noteID);
    if (!confirmed || confirmed.root.fields.currentSnapshotRecordName.value !== snapID) {
      throw new Error("iCloud did not confirm the shared checkpoint for this note.");
    }
    if (priorSnapshot?.publishedFiles?.length) {
      const { discardPublishedFiles } = await import("./attachments/published.mjs");
      await discardPublishedFiles(client, zoneID, previous.root.fields.currentSnapshotRecordName.value, priorSnapshot.publishedFiles, checkCurrent).catch(() => {});
    }
    return confirmed;
  }

  async function listRoots() {
    const roots = new Set();
    let cursor;
    for (let index = 0; index < 100; index++) {
      checkCurrent();
      let response;
      try {
        response = await client.request("changes/zone", {
          zones: [{ zoneID, ...(cursor ? { syncToken: cursor } : {}) }],
          desiredRecordTypes: [noteType], desiredKeys: checkpointKeys, resultsLimit: 100,
        });
      } catch (error) {
        if ((error?.code || error?.serverErrorCode) === "ZONE_NOT_FOUND") return roots;
        throw error;
      }
      checkCurrent();
      const zone = response.zones?.find(row => row.zoneID?.zoneName === zoneID.zoneName
        && (!row.zoneID.ownerRecordName || row.zoneID.ownerRecordName === accountID));
      if (!zone || zone.serverErrorCode) return roots;
      for (const record of zone.records || []) {
        if (!uuidPattern.test(record.recordName)) continue;
        if (record.deleted) {
          roots.delete(record.recordName);
          verifiedRoots.delete(record.recordName);
        } else if (record.recordType === noteType && !record.serverErrorCode) {
          roots.add(record.recordName);
          rememberVerifiedRoot(ownerAccess(record.recordName), record);
        }
      }
      if (!zone.moreComing || !zone.syncToken || zone.syncToken === cursor) break;
      cursor = zone.syncToken;
    }
    return roots;
  }

  return {
    findRoot, open, prepare, listRoots, members,
    showInvitations(prepared, parentElement) {
      checkCurrent();
      if (prepared?.root?.recordType !== noteType || prepared.root.recordName !== prepared.noteID
          || prepared.zoneID !== zoneID) throw new Error("iCloud has not prepared this note for sharing.");
      return privateDatabase.shareWithUI({
        record: prepared.root,
        zoneID,
        parentElement,
        shareTitle: "Arbor note",
        shareType: publishedView ? "com.noahveenstra.arbor.note-view" : "com.noahveenstra.arbor.note",
        supportedAccess: [publishedView ? "PUBLIC" : "PRIVATE"],
        supportedPermissions: publishedView ? ["READ_ONLY"] : ["READ_WRITE", "READ_ONLY"],
      });
    },
  };
}
