import { attachmentAssetField, attachmentAssetValue, metadataField } from "./attachments/cloud.mjs";
import { cloudKitReason, withCloudKitReason } from "./cloudkit-encrypted-web-services.mjs";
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
const staleTag = new Set(["SERVER_RECORD_CHANGED", "CONFLICT", "RECORD_CHANGED"]);
export const ownerAccessInterval = 12_000;
const checkpointKeys = ["currentSnapshotRecordName"];
const maxOwnerSnapshotSize = 15 * 1024 * 1024;

function encrypted(type, value) { return { type, value, isEncrypted: true }; }

// The checkpoint asset uses the same records/modify token and dictionary as an
// attachment. The schema field type is ASSET; the write token is ASSETID.
export function collaborativeCheckpointFields({ asset, byteCount, stateVector, createdAt }) {
  return {
    payloadAsset: attachmentAssetField(attachmentAssetValue(asset, byteCount)),
    revision: encrypted("BYTES", stateVector),
    createdAt: encrypted("TIMESTAMP", createdAt),
  };
}

// First share of a private note, including the attachment children ARB-344
// copies into the same zone. Parent is the share parent and carries only
// recordName; CloudKit rejects action and zoneID on that key.
const shareType = "cloudkit.share";
const shareGUIDPattern = /^[A-Za-z0-9_-]{8,128}$/u;

function shareGUID(record) {
  const guid = record?.shortGUID;
  if (typeof guid === "string") return guid;
  if (typeof guid?.value === "string") return guid.value;
  return "";
}

// iCloud share links use the short GUID on a cloudkit.share record.
export function viewOnlyShareURL(record) {
  const guid = shareGUID(record);
  if (!shareGUIDPattern.test(guid)) {
    const error = new Error("iCloud did not return a view-only link.");
    error.code = "INVALID_RESPONSE";
    error.serverErrorCode = "INVALID_RESPONSE";
    throw error;
  }
  return "https://www.icloud.com/share/" + guid;
}

// A new share points at the root. An existing share only changes its public permission.
export function shareRecordOperation({ root, publicPermission, existing }) {
  if (existing) {
    const recordChangeTag = typeof existing.recordChangeTag === "string" && existing.recordChangeTag ? existing.recordChangeTag : "";
    return { operationType: recordChangeTag ? "update" : "forceUpdate", record: {
      recordType: shareType, recordName: existing.recordName,
      ...(recordChangeTag ? { recordChangeTag } : {}),
      publicPermission,
    } };
  }
  return { operationType: "create", record: {
    recordType: shareType, fields: {}, publicPermission,
    forRecord: { recordName: root.recordName, recordChangeTag: root.recordChangeTag },
  } };
}

export function sharingFailureMessage(prefix, error) {
  const code = [error?.serverErrorCode, error?.ckErrorCode, error?.code].find(value =>
    typeof value === "string" && /^[A-Z0-9_]{2,80}$/u.test(value)) || "";
  const sentence = code ? `${prefix} (${code}).` : `${prefix}.`;
  const reason = cloudKitReason(error?.reason) || cloudKitReason(error?.message);
  return withCloudKitReason(sentence, { reason });
}

export function settleWithin(promise, milliseconds, onTimeout) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try { reject(onTimeout()); } catch (error) { reject(error); }
    }, milliseconds);
    Promise.resolve(promise).then(value => {
      clearTimeout(timer);
      resolve(value);
    }, error => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

export function collaborativeShareOperations({ noteID, snapID, createdAt, stateVector, asset, byteCount, sharedAttachmentRecords = [] }) {
  return [
    { operationType: "create", record: { recordType: noteType, recordName: noteID, createShortGUID: true, fields: {
      documentID: encrypted("STRING", noteID.toUpperCase()),
      createdAt: encrypted("TIMESTAMP", createdAt),
      schemaVersion: encrypted("INT64", 1),
      currentSnapshotRecordName: encrypted("STRING", snapID),
    } } },
    { operationType: "create", record: {
      recordType: snapshotType, recordName: snapID, parent: { recordName: noteID },
      fields: collaborativeCheckpointFields({ asset, byteCount, stateVector, createdAt }),
    } },
    ...sharedAttachmentRecords.map(record => ({ operationType: "create", record })),
  ];
}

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
    if (response?.hasErrors || share?.recordName !== shareID || share.recordType !== "cloudkit.share" || share.deleted) {
      throw new Error("Sharing details are unavailable.");
    }
    // A new share can exist before iCloud lists anyone else. That note stays private.
    const participants = share.participants ?? share.users;
    if (!Array.isArray(participants)) return [];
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
    const createRoot = { operationType: "create", record: { recordType: noteType, recordName: noteID, createShortGUID: true, fields: {
      documentID: encrypted("STRING", noteID.toUpperCase()),
      createdAt: encrypted("TIMESTAMP", now),
      schemaVersion: encrypted("INT64", 1),
      currentSnapshotRecordName: encrypted("STRING", snapID),
    } } };
    const checkpoint = { recordType: snapshotType, recordName: snapID, fields: collaborativeCheckpointFields({
      asset, byteCount: data.size, stateVector: snapshot.stateVector, createdAt: now,
    }) };
    // CloudKit Web Services accepts only recordName in the special parent field.
    // Parent is set when the snapshot is created, in the same atomic batch as the root.
    const attachCheckpoint = { operationType: "create", record: { ...checkpoint, parent: { recordName: noteID } } };
    let sharedAttachmentRecords = [];
    let publishedFileRecords = [];
    if (!publishedView && source.attachments?.length) {
      const { stageSharedAttachmentRecords } = await import("./attachments/shared-copy.mjs");
      sharedAttachmentRecords = await stageSharedAttachmentRecords({ client, zoneID, noteID,
        attachments: source.attachments, anchored: attachmentAnchors, check: checkCurrent,
        maximumFiles: 200 - (previous ? 3 : 2) });
      checkCurrent();
    }
    if (publishedView && publication?.files.length) {
      const { stagePublishedFiles } = await import("./attachments/published.mjs");
      publishedFileRecords = await stagePublishedFiles({ client, zoneID, snapshot: snapID, publication, check: checkCurrent });
      checkCurrent();
    }
    const priorSnapshot = previous && publishedView
      ? await readCollaborationCheckpoint(privateDatabase, previous).catch(() => null) : null;
    checkCurrent();
    async function discardPrior() {
      if (!priorSnapshot?.publishedFiles?.length) return;
      const { discardPublishedFiles } = await import("./attachments/published.mjs");
      await discardPublishedFiles(client, zoneID, previous.root.fields.currentSnapshotRecordName.value, priorSnapshot.publishedFiles, checkCurrent).catch(() => {});
    }
    const fileRecords = publishedView ? publishedFileRecords : sharedAttachmentRecords;
    let response;
    let operationCount = 2 + fileRecords.length;
    if (!publishedView) {
      response = await client.modifyRecords(collaborativeShareOperations({
        noteID, snapID, createdAt: now, stateVector: snapshot.stateVector,
        asset, byteCount: data.size, sharedAttachmentRecords,
      }), zoneID, true);
    } else {
      const fileOperations = publishedFileRecords.map(record => ({ operationType: "create", record }));
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const fresh = previous ? await savedRecord(noteID) : null;
        if (previous && (!fresh || fresh.recordType !== noteType || !tagOf(fresh))) {
          throw new Error("iCloud could not confirm the published version.");
        }
        if (attempt > 0 && fresh?.fields?.currentSnapshotRecordName?.value === snapID) {
          const confirmedEarly = await findRoot(noteID);
          if (confirmedEarly?.root.fields.currentSnapshotRecordName.value === snapID) {
            await discardPrior();
            return confirmedEarly;
          }
        }
        const replacedName = fresh?.fields?.currentSnapshotRecordName?.value;
        const replaced = replacedName && replacedName !== snapID ? await savedRecord(replacedName) : null;
        const replacedTag = tagOf(replaced);
        const operations = [
          fresh ? { operationType: "update", record: { recordType: noteType, recordName: noteID, recordChangeTag: tagOf(fresh),
            fields: { currentSnapshotRecordName: encrypted("STRING", snapID) } } } : createRoot,
          attachCheckpoint,
          ...fileOperations,
          ...(replaced ? [{ operationType: replacedTag ? "delete" : "forceDelete", record: {
            recordName: replaced.recordName, ...(replacedTag ? { recordChangeTag: replacedTag } : {}),
          } }] : []),
        ];
        operationCount = operations.length;
        try {
          response = await client.modifyRecords(operations, zoneID, true);
        } catch (error) {
          if (!staleFailure(error) || attempt === 1) throw error;
          continue;
        }
        checkCurrent();
        const failed = staleFailure(response) ? response : (response?.records || []).find(record => staleFailure(record));
        if (!failed) break;
        if (attempt === 1) {
          throw Object.assign(new Error(withCloudKitReason("iCloud could not prepare the collaborative note (" + (failed.serverErrorCode || "SERVER_RECORD_CHANGED") + ").", failed)), {
            code: failed.serverErrorCode || "SERVER_RECORD_CHANGED", reason: failed.reason,
          });
        }
      }
    }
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
      const saved = byName.get(failedFile.recordName);
      throw Object.assign(new Error(withCloudKitReason("iCloud couldn’t add “" + name + "” to the shared note (" + (saved?.serverErrorCode || "BAD_REQUEST") + "). No shared note was created.", saved)), {
        code: saved?.serverErrorCode, reason: saved?.reason,
      });
    }
    const failedPublished = publishedFileRecords.find(record => {
      const saved = byName.get(record.recordName);
      return !saved || saved.serverErrorCode;
    });
    if (failedPublished) {
      const saved = byName.get(failedPublished.recordName);
      throw Object.assign(new Error(withCloudKitReason("Couldn’t prepare a published file (" + (saved?.serverErrorCode || "BAD_REQUEST") + ").", saved)), {
        code: saved?.serverErrorCode, reason: saved?.reason,
      });
    }
    const failedOperation = (response?.records || []).find(record => record?.serverErrorCode);
    if (response.records?.length !== operationCount || !root || !child || failedOperation) {
      const failed = failedOperation;
      throw Object.assign(new Error(withCloudKitReason("iCloud could not prepare the collaborative note (" + (failed?.serverErrorCode || "BAD_REQUEST") + ").", failed)), {
        code: failed?.serverErrorCode, reason: failed?.reason,
      });
    }
    const confirmed = await findRoot(noteID);
    if (!confirmed || confirmed.root.fields.currentSnapshotRecordName.value !== snapID) {
      throw new Error("iCloud did not confirm the shared checkpoint for this note.");
    }
    await discardPrior();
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

  function requirePrepared(prepared) {
    checkCurrent();
    if (prepared?.root?.recordType !== noteType || prepared.root.recordName !== prepared.noteID
        || prepared.zoneID !== zoneID) throw new Error("iCloud has not prepared this note for sharing.");
  }

  function tagOf(record) {
    return typeof record?.recordChangeTag === "string" && record.recordChangeTag ? record.recordChangeTag : "";
  }

  function staleFailure(error) {
    return staleTag.has(error?.code || error?.serverErrorCode);
  }

  async function savedRecord(recordName) {
    checkCurrent();
    try {
      const record = await client.lookupRecord(recordName, undefined, zoneID);
      checkCurrent();
      return record?.deleted ? null : record;
    } catch (error) {
      if (absent.has(error?.code || error?.serverErrorCode)) return null;
      throw error;
    }
  }

  async function currentRoot(noteID) {
    checkCurrent();
    let root;
    try {
      root = await client.lookupRecord(noteID, undefined, zoneID);
    } catch (error) {
      if (absent.has(error?.code || error?.serverErrorCode)) return null;
      throw error;
    }
    checkCurrent();
    if (root.recordType !== noteType || root.recordName !== noteID || typeof root.recordChangeTag !== "string" || !root.recordChangeTag) {
      const error = new Error("iCloud could not confirm this note’s sharing state.");
      error.code = "BAD_REQUEST";
      error.reason = "iCloud could not confirm this note’s sharing state.";
      throw error;
    }
    return root;
  }

  async function loadShare(root) {
    const name = root.share?.recordName;
    if (typeof name !== "string" || !name) return null;
    try {
      return await client.lookupRecord(name, undefined, zoneID);
    } catch (error) {
      if (absent.has(error?.code || error?.serverErrorCode)) return null;
      throw error;
    }
  }

  function shareSaveError(record) {
    const error = new Error("iCloud couldn’t save the sharing records.");
    error.code = record?.serverErrorCode || "BAD_REQUEST";
    error.serverErrorCode = error.code;
    if (typeof record?.reason === "string") error.reason = record.reason;
    return error;
  }

  // Private invites keep an existing share so its participants stay. A view-only
  // link requires public read-only permission and the short GUID iCloud returns.
  async function ensureShare(noteID, publicPermission) {
    const root = await currentRoot(noteID);
    if (!root) throw new Error("iCloud has not prepared this note for sharing.");
    let share = await loadShare(root);
    checkCurrent();
    const reusable = share && share.recordType === shareType && !share.deleted
      && (publicPermission !== "READ_ONLY" || share.publicPermission === "READ_ONLY");
    if (!reusable) {
      const response = await client.modifyRecords([shareRecordOperation({
        root, publicPermission, existing: share?.recordType === shareType && !share.deleted ? share : null,
      })], zoneID, true);
      checkCurrent();
      let saved = response?.records?.[0];
      if (existing.has(saved?.serverErrorCode)) {
        const fresh = await currentRoot(noteID);
        share = fresh ? await loadShare(fresh) : null;
        const recovered = share && share.recordType === shareType && !share.deleted
          && (publicPermission !== "READ_ONLY" || share.publicPermission === "READ_ONLY");
        if (!recovered) throw shareSaveError(saved);
      } else if (!saved || saved.serverErrorCode || (saved.recordType && saved.recordType !== shareType)) {
        throw shareSaveError(saved);
      } else {
        if (saved.publicPermission === undefined) saved = { ...saved, publicPermission };
        share = saved;
      }
    }
    checkCurrent();
    if (publicPermission === "READ_ONLY" && share?.recordName && !shareGUID(share)) {
      const loaded = await client.lookupRecord(share.recordName, undefined, zoneID);
      checkCurrent();
      share = loaded?.publicPermission === undefined ? { ...loaded, publicPermission } : loaded;
    }
    if (!share || share.deleted || (share.recordType && share.recordType !== shareType)) throw shareSaveError(share);
    if (publicPermission === "READ_ONLY" && share.publicPermission !== "READ_ONLY") throw shareSaveError(share);
    const fresh = await currentRoot(noteID);
    if (!fresh) throw new Error("iCloud has not prepared this note for sharing.");
    return { root: fresh, share };
  }

  return {
    findRoot, open, prepare, listRoots, members,
    async prepareInvitation(prepared) {
      requirePrepared(prepared);
      const { root } = await ensureShare(prepared.noteID, "NONE");
      return { ...prepared, root };
    },
    async viewOnlyLink(prepared) {
      requirePrepared(prepared);
      const { share } = await ensureShare(prepared.noteID, "READ_ONLY");
      return viewOnlyShareURL(share);
    },
    showInvitations(prepared, parentElement) {
      requirePrepared(prepared);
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
