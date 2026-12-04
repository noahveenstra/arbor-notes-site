const zone = Object.freeze({ zoneName: "ArborSharedPlacementsV1" });
const type = "ArborMetadataState";
const missing = new Set(["UNKNOWN_ITEM", "NOT_FOUND", "RECORD_NOT_FOUND", "ZONE_NOT_FOUND"]);
const encoder = new TextEncoder();

function validFolderId(id) { return typeof id === "string" && id.length <= 255; }

function check(current) {
  if (!current()) throw new Error("The filing account changed.");
}

async function recordName(account, noteId) {
  const bytes = encoder.encode(JSON.stringify([account, noteId]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return "SharedPlacement-" + Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

export function sharedNotePlacements(client, account, appleId, current) {
  if (!client || !account || !appleId || typeof current !== "function") throw new TypeError("A private CloudKit session is required.");
  let ready;

  function verifyZone(row) {
    if (row.zoneID && (row.zoneID.zoneName !== zone.zoneName ||
        [row.zoneID.ownerName, row.zoneID.ownerRecordName].some(owner => owner && owner !== appleId && owner !== "_defaultOwner"))) {
      throw new Error("A shared note placement came from another private library.");
    }
  }

  function decode(row, expected) {
    verifyZone(row);
    if (missing.has(row.serverErrorCode)) return null;
    if (row.serverErrorCode || row.recordType !== type || !row.recordChangeTag || row.share || row.parent || row.shareInfo) {
      throw new Error("A shared note placement could not be verified.");
    }
    let payload;
    try { payload = JSON.parse(row.fields?.payloadJSON?.value); }
    catch { throw new Error("A shared note placement could not be read."); }
    if (payload?.format !== "arbor-shared-note-placement-v1" || payload.account !== account ||
        payload.noteId !== expected.noteId || !validFolderId(payload.folderId) || typeof payload.sourceRevision !== "string" ||
        !payload.sourceRevision || typeof payload.moveId !== "string" || !payload.moveId ||
        payload.undone !== undefined && typeof payload.undone !== "boolean" ||
        typeof payload.modifiedAt !== "number" || !Number.isSafeInteger(payload.modifiedAt)) {
      throw new Error("A shared note placement has an invalid identity.");
    }
    return { noteId: payload.noteId, folderId: payload.folderId, sourceRevision: payload.sourceRevision,
      moveId: payload.undone === true ? null : payload.moveId, modifiedAt: payload.modifiedAt, recordChangeTag: row.recordChangeTag };
  }

  async function read(noteIds) {
    check(current);
    const ids = [...new Set(noteIds)];
    const placements = new Map(ids.map(id => [id, null]));
    if (ids.some(id => typeof id !== "string" || !id || id.length > 255)) throw new TypeError("A stable shared note identity is required.");
    if (!ids.length) return placements;
    const names = await Promise.all(ids.map(id => recordName(account, id)));
    let reply;
    try { reply = await client.lookupRecords(names, zone, ["payloadJSON"]); }
    catch (error) {
      check(current);
      if (missing.has(error.code)) return placements;
      throw error;
    }
    check(current);
    if (!Array.isArray(reply?.records)) throw new Error("The private shared note placements could not be read.");
    const requested = new Map(names.map((name, index) => [name, ids[index]]));
    for (const row of reply.records) {
      const id = requested.get(row.recordName);
      if (!id) throw new Error("CloudKit returned an unexpected shared note placement.");
      requested.delete(row.recordName);
      const placement = decode(row, { noteId: id });
      if (placement) placements.set(id, placement);
    }
    if (requested.size) throw new Error("CloudKit returned an incomplete shared note placement response.");
    return placements;
  }

  async function relocate({ noteId, sourceRevision, fromFolderId, toFolderId, moveId, undo = false, allowed = () => true, validate = async () => true }) {
    check(current);
    if (typeof noteId !== "string" || !noteId || !sourceRevision || !moveId || !validFolderId(fromFolderId) ||
        !validFolderId(toFolderId) || fromFolderId === toFolderId) {
      throw new TypeError("A complete shared note move is required.");
    }
    ready ||= client.ensureRecordZone(zone).catch(error => { ready = null; throw error; });
    await ready;
    check(current);
    const before = (await read([noteId])).get(noteId);
    if (undo && (!before || before.moveId !== moveId || before.folderId !== fromFolderId)) {
      throw new Error("The note changed. Review its current folder.");
    }
    if (!undo && (before?.folderId ?? "") !== fromFolderId) throw new Error("The note changed. Review its current folder.");
    if (!allowed() || !await validate() || !current() || !allowed()) throw new Error("The note changed. Review its current folder.");

    const name = await recordName(account, noteId);
    const payload = JSON.stringify({ format: "arbor-shared-note-placement-v1", account, noteId,
      sourceRevision, folderId: toFolderId, moveId, undone: Boolean(undo), modifiedAt: Date.now() });
    if (before) await client.updateEncryptedStringRecord(type, name, "payloadJSON", payload, before.recordChangeTag, zone);
    else await client.createEncryptedStringRecord(type, name, "payloadJSON", payload, zone);
    check(current);
    const saved = (await read([noteId])).get(noteId);
    if (!saved || saved.folderId !== toFolderId || saved.sourceRevision !== sourceRevision || saved.moveId !== (undo ? null : moveId) ||
        before && saved.recordChangeTag === before.recordChangeTag) throw new Error("The note location could not be confirmed in your library.");
    return saved;
  }

  return { read, relocate };
}
