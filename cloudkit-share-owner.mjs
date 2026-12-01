import {
  cloudKitAssetURL, collaborationZoneName, containerIdentifier, readCollaborationCheckpoint, viewingZoneName,
} from "./cloudkit-share-reader.mjs";
import { openSharedNoteReplica } from "./shared-note-engine.mjs";

const noteType = "ArborCollaborativeNote";
const snapshotType = "ArborCollaborativeSnapshot";
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u;
const absent = new Set(["NOT_FOUND", "UNKNOWN_ITEM", "ZONE_NOT_FOUND"]);
const existing = new Set(["ALREADY_EXISTS", "EXISTS", "CONFLICT"]);
const checkpointKeys = ["currentSnapshotRecordName"];
const maxOwnerSnapshotSize = 15 * 1024 * 1024;

function encrypted(type, value) { return { type, value, isEncrypted: true }; }

async function encodeSnapshot(noteID, source) {
  const replica = await openSharedNoteReplica({ noteID, initial: source });
  try {
    const initial = await replica.snapshot();
    return {
      ...initial,
      bodyMarkdown: source.bodyMarkdown,
      stateUpdate: await replica.exportState(),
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
  function checkCurrent() {
    if (!currentSession()) throw new Error("The sharing account changed.");
  }
  function ownerAccess(noteID) {
    if (typeof noteID !== "string" || !uuidPattern.test(noteID)) throw new Error("The note does not have a shared document identity.");
    return { noteID, zoneID, permission: publishedView ? "READ_ONLY" : "READ_WRITE", databaseScope: "private" };
  }

  async function findRoot(noteID) {
    const route = ownerAccess(noteID);
    checkCurrent();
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
    const pointer = root.fields?.currentSnapshotRecordName?.value;
    if (root.serverErrorCode || root.deleted || root.recordType !== noteType
        || typeof pointer !== "string" || !pointer.startsWith(`snapshot-${noteID}-`)
        || !pointer.endsWith("-v1") || !uuidPattern.test(pointer.slice(noteID.length + 10, -3))) {
      throw new Error("iCloud returned a shared note with an invalid checkpoint.");
    }
    return { ...route, root };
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
    const names = [];
    let ownerLabel = ownerName || "Owner";
    for (const member of participants) {
      const identity = member.userIdentity || member;
      const components = identity.nameComponents || {};
      const name = components.givenName || components.familyName || "";
      const role = member.type || member.role;
      if (role === "OWNER" || identity.userRecordName === accountID) ownerLabel = name || ownerLabel;
      else if (["PRIVATE_USER", "USER"].includes(role) && member.acceptanceStatus === "ACCEPTED") names.push(name || "Collaborator");
    }
    return names.length ? [ownerLabel, ...names] : [];
  }

  async function open(noteID) {
    const prepared = await findRoot(noteID);
    if (!prepared) return null;
    const snapshot = await readCollaborationCheckpoint(privateDatabase, prepared);
    checkCurrent();
    return { ...prepared, snapshot };
  }

  async function prepare(noteID, source) {
    ownerAccess(noteID);
    const previous = await findRoot(noteID);
    if (previous && !publishedView) return previous;
    if (previous && !previous.root.recordChangeTag) throw new Error("iCloud could not confirm the published version.");
    const snapshot = await makeSnapshot(noteID, source);
    checkCurrent();
    const data = new Blob([JSON.stringify(snapshot)]);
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
    const response = await client.modifyRecords([
      rootOperation,
      { operationType: "create", record: { recordType: snapshotType, recordName: snapID,
        parent: { recordName: noteID, action: "NONE" },
        fields: {
          payloadAsset: { type: "ASSET", value: asset },
          revision: encrypted("BYTES", snapshot.stateVector),
          createdAt: encrypted("TIMESTAMP", now),
        },
      } },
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
    if (response.records?.length !== (previous ? 3 : 2) || !root || root.serverErrorCode || !child || child.serverErrorCode) {
      throw new Error("iCloud could not prepare the collaborative note.");
    }
    const confirmed = await findRoot(noteID);
    if (!confirmed || confirmed.root.fields.currentSnapshotRecordName.value !== snapID) {
      throw new Error("iCloud did not confirm the shared checkpoint for this note.");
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
          desiredRecordTypes: [noteType], desiredKeys: [], resultsLimit: 100,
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
        if (!record.deleted && record.recordType === noteType && uuidPattern.test(record.recordName)) {
          roots.add(record.recordName);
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
