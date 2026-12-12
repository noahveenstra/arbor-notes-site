export const containerIdentifier = "iCloud.com.noahveenstra.arbor";

export class ArborShareAccessError extends Error {}
export class ArborShareInvitationPending extends ArborShareAccessError {}

export const collaborationZoneName = "ArborCollaborativeNotes-v1";
export const viewingZoneName = "ArborNoteViews-v1";
const invitedTypes = new Set(["USER", "PRIVATE_USER", "ADMINISTRATOR"]);
const maxAssetBytes = 32 * 1024 * 1024;
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u;

export function privateShareMembers(share, ownerID, ownerName = "Owner") {
  const participants = share?.participants ?? share?.users;
  if (!Array.isArray(participants)) return [];
  const owner = { accountID: ownerID, name: ownerName };
  const members = [];
  const seen = new Set([ownerID]);
  for (const member of participants) {
    if (!member) continue;
    const identity = member.userIdentity || member;
    const identityID = typeof identity.userRecordName === "string" ? identity.userRecordName : "";
    const name = identity.nameComponents?.givenName || identity.nameComponents?.familyName || "";
    const role = member.type || member.role;
    if (role === "OWNER" || (identityID && identityID === ownerID)) {
      if (typeof name === "string" && name) owner.name = name;
    } else if (invitedTypes.has(role) && member.acceptanceStatus === "ACCEPTED" && !seen.has(identityID)) {
      if (identityID) seen.add(identityID);
      members.push({ accountID: identityID, name: typeof name === "string" && name ? name : "Collaborator" });
    }
  }
  return [owner, ...members];
}

function shortGUID(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error("Enter the iCloud invitation link for the shared note.");
  }
  const match = url.pathname.match(/^\/share\/([A-Za-z0-9_-]{8,128})\/?$/u);
  if (url.origin !== "https://www.icloud.com" || url.username || url.password || !match) {
    throw new Error("Enter the iCloud invitation link for the shared note.");
  }
  return match[1];
}

function shareInfo(response) {
  const info = response?.results?.[0];
  if (!info || info.serverErrorCode || response.results.length !== 1) {
    throw new ArborShareAccessError("CloudKit did not confirm access to this invitation.");
  }
  const { rootRecordName, environment, databaseScope, zoneID, share } = info;
  const privateShare = zoneID?.zoneName === collaborationZoneName && share?.publicPermission === "NONE";
  const viewerLink = zoneID?.zoneName === viewingZoneName && share?.publicPermission === "READ_ONLY";
  if (info.containerIdentifier !== containerIdentifier || environment !== "production"
      || databaseScope !== "SHARED" || (!privateShare && !viewerLink)
      || typeof zoneID?.ownerRecordName !== "string" || !zoneID.ownerRecordName
      || typeof rootRecordName !== "string" || !uuidPattern.test(rootRecordName)
      || share?.recordType !== "cloudkit.share") {
    throw new ArborShareAccessError("This invitation must be for an Arbor production note.");
  }
  return info;
}

async function fetchRecord(database, name, type, zoneID, desiredKeys) {
  const response = await database.fetchRecords(name, { zoneID, desiredKeys });
  const record = response?.records?.[0];
  if (response?.hasErrors || response?.records?.length !== 1
      || record?.recordName !== name || record?.recordType !== type || record.deleted) {
    throw new Error("CloudKit did not return the expected shared note record.");
  }
  return record;
}

export function cloudKitAssetURL(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error("The snapshot asset could not be read.");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port
      || !url.hostname.endsWith(".icloud-content.com")) {
    throw new Error("The snapshot asset has an unexpected download host.");
  }
  return url;
}

async function readSnapshot(response) {
  if (!response.ok || !response.body) throw new Error("The snapshot asset download failed.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytesRead = 0;
  let source = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytesRead += value.byteLength;
      if (bytesRead > maxAssetBytes) throw new Error("The snapshot asset exceeded the native size limit.");
      source += decoder.decode(value, { stream: true });
    }
    source += decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
  }
  try {
    return JSON.parse(source);
  } catch {
    throw new Error("CloudKit returned an invalid snapshot asset.");
  }
}

export async function inspectArborShare(container, input, { accept } = {}) {
  const guid = shortGUID(input);
  const request = [{ value: guid, shouldFetchRootRecord: false }];
  const before = shareInfo(await container.fetchRecordInfos(request));
  const publishedView = before.zoneID.zoneName === viewingZoneName;
  if (!publishedView && !invitedTypes.has(before.participantType)) {
    throw new ArborShareAccessError("CloudKit did not identify the signed-in account as an invited participant.");
  }
  const canAccept = before.participantStatus === "INVITED"
    || (publishedView && (!before.participantStatus || before.participantStatus === "UNKNOWN"));
  if (canAccept && !accept) throw new ArborShareInvitationPending("Open the invitation to accept it.");
  const info = accept && canAccept ? shareInfo(await container.acceptShares(request)) : before;
  if (info.rootRecordName !== before.rootRecordName || info.zoneID.ownerRecordName !== before.zoneID.ownerRecordName
      || info.zoneID.zoneName !== before.zoneID.zoneName) {
    throw new ArborShareAccessError("CloudKit returned a different note after accepting the invitation.");
  }
  const authorized = publishedView
    ? info.participantType === "PUBLIC_USER" && info.participantPermission === "READ_ONLY"
    : invitedTypes.has(info.participantType) && ["READ_ONLY", "READ_WRITE"].includes(info.participantPermission);
  if (info.participantStatus !== "ACCEPTED" || !authorized) {
    throw new ArborShareAccessError("CloudKit did not confirm the recipient’s view or edit permission.");
  }
  const members = publishedView ? [] : privateShareMembers(info.share, info.zoneID.ownerRecordName);
  return {
    permission: info.participantPermission, noteID: info.rootRecordName, zoneID: info.zoneID,
    ...(publishedView && { publishedView: true }),
    ...(members.length && { members }),
  };
}

export async function openArborShare(container, input, { accept, fetchImpl = fetch, cached, onCheckpoint } = {}) {
  const access = await inspectArborShare(container, input, { accept });
  const database = container.sharedCloudDatabase;
  const root = await fetchRecord(database, access.noteID, "ArborCollaborativeNote", access.zoneID, ["currentSnapshotRecordName"]);
  const pointer = root.fields?.currentSnapshotRecordName?.value;
  const previous = cached?.share;
  const reuse = previous && !access.publishedView && previous.noteID === access.noteID && previous.permission === access.permission &&
    previous.zoneID.ownerRecordName === access.zoneID.ownerRecordName && previous.zoneID.zoneName === access.zoneID.zoneName &&
    pointer && cached.pointer === pointer;
  const snapshot = reuse ? previous.snapshot : await readCollaborationCheckpoint(database, { ...access, root }, { fetchImpl });
  onCheckpoint?.(pointer);
  return { ...access, snapshot, checkpoint: pointer };
}

export async function readCollaborationCheckpoint(database, { noteID: rootRecordName, zoneID, root: verifiedRoot }, { fetchImpl = fetch } = {}) {
  const root = verifiedRoot || await fetchRecord(database, rootRecordName, "ArborCollaborativeNote", zoneID, ["currentSnapshotRecordName"]);
  const prefix = `snapshot-${rootRecordName}-`;
  const name = root.fields?.currentSnapshotRecordName?.value;
  if (typeof name !== "string" || !name.startsWith(prefix)
      || !name.endsWith("-v1") || !uuidPattern.test(name.slice(prefix.length, -3))) {
    throw new Error("CloudKit did not expose the note’s encrypted snapshot pointer.");
  }
  const record = await fetchRecord(database, name, "ArborCollaborativeSnapshot", zoneID, ["payloadAsset"]);
  if (record.parent?.recordName !== rootRecordName) {
    throw new Error("The snapshot does not belong to this shared note.");
  }
  const url = cloudKitAssetURL(record.fields?.payloadAsset?.value?.downloadURL);
  const response = await fetchImpl(url, { cache: "no-store", credentials: "omit", redirect: "error" });
  const snapshot = await readSnapshot(response);
  if (typeof snapshot?.title !== "string" || typeof snapshot.bodyMarkdown !== "string"
      || typeof snapshot.bodyPlainText !== "string" || !Array.isArray(snapshot.bodyDelta)
      || typeof snapshot.stateUpdate !== "string" || !snapshot.stateUpdate
      || typeof snapshot.stateVector !== "string" || !snapshot.stateVector) {
    throw new Error("The shared note does not contain a valid native snapshot.");
  }
  return snapshot;
}
