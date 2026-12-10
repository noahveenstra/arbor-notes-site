import { withCloudKitReason } from "./cloudkit-encrypted-web-services.mjs";

const type = "ArborCollaborativePresence";
const keys = ["selection", "displayName", "lastSeenAt", "expiresAt"];
const ttl = 45_000;
const base64 = /^[A-Za-z0-9+/=]+$/u;

function validSelection(selection) {
  return selection && [selection.anchor, selection.head].every(value =>
    typeof value === "string" && value.length > 0 && value.length <= 512 && base64.test(value));
}

function decodeSelection(value) {
  if (typeof value !== "string" || value.length > 2000 || !base64.test(value)) return null;
  try {
    const bytes = Uint8Array.from(atob(value), char => char.charCodeAt(0));
    const selection = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return validSelection(selection) ? { anchor: selection.anchor, head: selection.head } : null;
  } catch (_) {
    return null;
  }
}

export function createSharedNotePresence({ client, share, displayName, currentSession, deviceID = crypto.randomUUID() }) {
  if (share.permission !== "READ_WRITE" || client.databaseScope !== (share.databaseScope || "shared") || client.environment !== "production") {
    throw new TypeError("A production editor session is required for shared presence.");
  }
  const { noteID, zoneID } = share;
  const prefix = `presence-${noteID}-`;
  const recordName = prefix + deviceID;
  const name = Array.from(displayName?.trim() || "Collaborator").slice(0, 80).join("");
  let lastPublished = 0;
  let lastSelection = "";

  function checkCurrent() {
    if (!currentSession()) throw new Error("The shared-note session changed.");
  }

  function belongsToNote(record) {
    return record?.recordType === type && typeof record.recordName === "string"
      && record.recordName.startsWith(prefix) && record.parent?.recordName === noteID && !record.deleted;
  }

  return {
    async publish(selection, now = Date.now()) {
      checkCurrent();
      if (!validSelection(selection) || now - lastPublished < 1500) return;
      const json = JSON.stringify({ anchor: selection.anchor, head: selection.head });
      if (json === lastSelection && now - lastPublished < 12_000) return;
      const response = await client.lookupRecords([recordName], zoneID, []);
      checkCurrent();
      const previous = response.records?.[0];
      const newRecord = previous?.recordName === recordName && ["NOT_FOUND", "UNKNOWN_ITEM"].includes(previous.serverErrorCode);
      if (!newRecord && (!belongsToNote(previous) || !previous.recordChangeTag)) {
        throw new Error("iCloud did not confirm the collaborator’s presence record.");
      }
      const { records } = await client.modifyRecords([{
        operationType: newRecord ? "create" : "update",
        record: {
          recordName,
          recordType: type,
          parent: { recordName: noteID },
          ...(newRecord ? {} : { recordChangeTag: previous.recordChangeTag }),
          fields: {
            selection: { type: "BYTES", value: btoa(json), isEncrypted: true },
            displayName: { type: "STRING", value: name, isEncrypted: true },
            lastSeenAt: { type: "TIMESTAMP", value: now },
            expiresAt: { type: "TIMESTAMP", value: now + ttl },
          },
        },
      }], zoneID, true);
      checkCurrent();
      const saved = records?.[0];
      if (saved?.recordName !== recordName || saved?.serverErrorCode) {
        throw Object.assign(new Error(withCloudKitReason("iCloud did not confirm the collaborator’s selection (" + (saved?.serverErrorCode || "BAD_REQUEST") + ").", saved)), {
          code: saved?.serverErrorCode, reason: saved?.reason,
        });
      }
      lastPublished = now;
      lastSelection = json;
    },

    async read(now = Date.now()) {
      checkCurrent();
      const names = new Set();
      let cursor;
      for (let page = 0; page < 10; page++) {
        const response = await client.request("records/query", {
          zoneID,
          query: { recordType: type },
          desiredKeys: [],
          resultsLimit: 100,
          ...(cursor ? { continuationMarker: cursor } : {}),
        });
        checkCurrent();
        for (const record of response.records || []) {
          if (belongsToNote(record) && record.recordName !== recordName) names.add(record.recordName);
        }
        const next = response.continuationMarker;
        if (!next || next === cursor) break;
        cursor = next;
      }
      const presence = [];
      const batch = Array.from(names);
      for (let index = 0; index < batch.length; index += 100) {
        const response = await client.lookupRecords(batch.slice(index, index + 100), zoneID, keys);
        checkCurrent();
        for (const record of response.records || []) {
          if (!belongsToNote(record) || !names.has(record.recordName)) continue;
          const { expiresAt, selection, displayName } = record.fields || {};
          if (!Number.isFinite(expiresAt?.value) || expiresAt.value <= now) continue;
          const anchor = decodeSelection(selection?.value);
          if (!anchor) continue;
          presence.push({
            id: record.recordName,
            name: typeof displayName?.value === "string" ? displayName.value.slice(0, 80) : "Collaborator",
            selection: anchor,
          });
        }
      }
      return presence;
    },
  };
}
