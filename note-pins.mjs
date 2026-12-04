const zone = Object.freeze({ zoneName: "ArborWebNotePinsV1" });
const type = "ArborMetadataState";
const missing = new Set(["UNKNOWN_ITEM", "NOT_FOUND", "RECORD_NOT_FOUND", "ZONE_NOT_FOUND"]);
const conflicts = new Set(["SERVER_RECORD_CHANGED", "RECORD_CHANGED", "DUPLICATE_RECORD_NAME"]);
const encoder = new TextEncoder();
const batchSize = 200;
const maxNotes = 10_000;
const maxFolderPathLength = 1024;

function validNoteName(name) {
  return typeof name === "string" && name.length > 0 && name.length <= 255;
}

function check(current) {
  if (!current()) throw new Error("The pin account changed.");
}

async function pinRecordName(account, noteName) {
  const bytes = encoder.encode(JSON.stringify([account, noteName]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return "NotePin-" + Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

function normalizePin(value) {
  if (value === null) return { pinned: false, scope: null, folderId: null, folderPath: null, noteFolderId: null, noteFolderPath: null };
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("A valid note pin is required.");
  if (value.scope === "all") {
    return { pinned: true, scope: "all", folderId: null, folderPath: null, noteFolderId: null, noteFolderPath: null };
  }
  if (value.scope !== "folder" || typeof value.folderPath !== "string" || !value.folderPath ||
      value.folderPath.length > maxFolderPathLength || typeof value.noteFolderPath !== "string" ||
      value.noteFolderPath.length > maxFolderPathLength ||
      value.folderId !== null && value.folderId !== undefined && (typeof value.folderId !== "string" || !value.folderId || value.folderId.length > 255) ||
      value.noteFolderId !== null && value.noteFolderId !== undefined && (typeof value.noteFolderId !== "string" || !value.noteFolderId || value.noteFolderId.length > 255)) {
    throw new TypeError("A folder-scoped note pin requires stable folder details.");
  }
  return {
    pinned: true, scope: "folder", folderId: value.folderId || null, folderPath: value.folderPath,
    noteFolderId: value.noteFolderId || null, noteFolderPath: value.noteFolderPath
  };
}

function samePin(left, right) {
  return Boolean(left && left.pinned === right.pinned && left.scope === right.scope &&
    left.folderId === right.folderId && left.folderPath === right.folderPath &&
    left.noteFolderId === right.noteFolderId && left.noteFolderPath === right.noteFolderPath);
}

export function notePins(client, account, appleId, current) {
  if (!client || !account || !appleId || typeof current !== "function") {
    throw new TypeError("A private web Notes CloudKit session is required.");
  }
  let ready;

  function verifyZone(row) {
    if (row.zoneID && (row.zoneID.zoneName !== zone.zoneName ||
        [row.zoneID.ownerName, row.zoneID.ownerRecordName].some(owner => owner && owner !== appleId && owner !== "_defaultOwner"))) {
      throw new Error("A note pin came from another private library.");
    }
  }

  function decode(row, expectedNoteName) {
    verifyZone(row);
    if (missing.has(row.serverErrorCode)) return null;
    if (row.serverErrorCode || row.recordType !== type || !row.recordChangeTag ||
        row.share || row.parent || row.shareInfo) {
      throw new Error("A note pin could not be verified.");
    }
    let payload;
    try { payload = JSON.parse(row.fields?.payloadJSON?.value); }
    catch { throw new Error("A note pin could not be read."); }
    const raw = payload && {
      pinned: payload.pinned, scope: payload.scope, folderId: payload.folderId ?? null,
      folderPath: payload.folderPath ?? null, noteFolderId: payload.noteFolderId ?? null,
      noteFolderPath: payload.noteFolderPath ?? null
    };
    const value = raw?.pinned === false ? null : raw;
    let normalized;
    try { normalized = normalizePin(value); }
    catch { throw new Error("A note pin has an invalid scope."); }
    if (payload?.format !== "arbor-web-note-pin-v1" || payload.account !== account ||
        payload.noteName !== expectedNoteName || typeof payload.pinned !== "boolean" ||
        !samePin(normalized, raw) ||
        typeof payload.modifiedAt !== "number" || !Number.isSafeInteger(payload.modifiedAt)) {
      throw new Error("A note pin has an invalid identity.");
    }
    return { ...normalized, modifiedAt: payload.modifiedAt, tag: row.recordChangeTag };
  }

  async function read(noteNames) {
    check(current);
    if (!Array.isArray(noteNames) || noteNames.length > maxNotes ||
        noteNames.some(name => !validNoteName(name)) || new Set(noteNames).size !== noteNames.length) {
      throw new TypeError("A valid set of note identities is required.");
    }
    const pins = new Map(noteNames.map(name => [name, null]));
    if (!noteNames.length) return pins;
    for (let offset = 0; offset < noteNames.length; offset += batchSize) {
      check(current);
      const slice = noteNames.slice(offset, offset + batchSize);
      const recordNames = await Promise.all(slice.map(name => pinRecordName(account, name)));
      const requested = new Map(recordNames.map((recordName, index) => [recordName, slice[index]]));
      let reply;
      try { reply = await client.lookupRecords(recordNames, zone, ["payloadJSON"]); }
      catch (error) {
        check(current);
        if (missing.has(error?.serverErrorCode) || missing.has(error?.code)) continue;
        throw error;
      }
      check(current);
      if (!Array.isArray(reply?.records)) throw new Error("Private note pins could not be read.");
      for (const row of reply.records) {
        const noteName = requested.get(row.recordName);
        if (noteName === undefined) throw new Error("CloudKit returned an unexpected note pin.");
        requested.delete(row.recordName);
        const pin = decode(row, noteName);
        if (pin) pins.set(noteName, pin);
      }
      if (requested.size) throw new Error("CloudKit returned an incomplete note pin response.");
    }
    check(current);
    return pins;
  }

  async function write(noteName, pin) {
    check(current);
    if (!validNoteName(noteName)) {
      throw new TypeError("A valid note pin change is required.");
    }
    const next = normalizePin(pin);
    ready ||= client.ensureRecordZone(zone).catch(error => { ready = null; throw error; });
    await ready;
    check(current);
    const recordName = await pinRecordName(account, noteName);
    let before = (await read([noteName])).get(noteName);
    for (let attempt = 0; attempt < 3; attempt++) {
      check(current);
      if (samePin(before, next)) return before;
      const modifiedAt = Date.now();
      const payload = JSON.stringify({ format: "arbor-web-note-pin-v1", account, noteName, ...next, modifiedAt });
      try {
        if (before) await client.updateEncryptedStringRecord(type, recordName, "payloadJSON", payload, before.tag, zone);
        else await client.createEncryptedStringRecord(type, recordName, "payloadJSON", payload, zone);
      } catch (error) {
        check(current);
        const code = error?.serverErrorCode || error?.code || error?.errorCode;
        if (!conflicts.has(code)) throw error;
        before = (await read([noteName])).get(noteName);
        if (samePin(before, next)) return before;
        continue;
      }
      check(current);
      const saved = (await read([noteName])).get(noteName);
      if (samePin(saved, next) &&
          (!before || saved.tag !== before.tag)) return saved;
      before = saved;
    }
    throw new Error("The note pin changed on another device. Reload the library and try again.");
  }

  return { read, write };
}
