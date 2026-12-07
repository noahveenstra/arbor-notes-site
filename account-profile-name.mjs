const zone = { zoneName: "ArborNoteVersionsV1" };
const recordType = "ArborMetadataState";
const recordName = "account-profile-name-v1";
const field = "payloadJSON";
const missing = new Set(["UNKNOWN_ITEM", "RECORD_NOT_FOUND", "NOT_FOUND", "ZONE_NOT_FOUND"]);
const conflicts = new Set(["SERVER_RECORD_CHANGED", "RECORD_CHANGED", "CONFLICT", "RECORD_ALREADY_EXISTS", "ALREADY_EXISTS", "EXISTS"]);
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const maxPayloadBytes = 4096;

export function encodeProfileName(name) {
  if (typeof name !== "string" || /[\r\n\v\f\u0085\u2028\u2029\p{Surrogate}]/u.test(name)) {
    throw new TypeError("Enter a name on one line.");
  }
  const normalized = name.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "");
  const payload = JSON.stringify({ version: 1, name: normalized });
  if (new TextEncoder().encode(payload).length > maxPayloadBytes ||
      Array.from(graphemes.segment(normalized)).length > 80) {
    throw new TypeError("Enter a name up to 80 characters.");
  }
  return payload;
}

export function decodeProfileName(payload) {
  if (typeof payload !== "string" || payload.length > maxPayloadBytes ||
      new TextEncoder().encode(payload).length > maxPayloadBytes) {
    throw new TypeError("Invalid profile name.");
  }
  const value = JSON.parse(payload);
  if (!value || Object.keys(value).sort().join(",") !== "name,version" || value.version !== 1 ||
      JSON.parse(encodeProfileName(value.name)).name !== value.name) {
    throw new TypeError("Invalid profile name.");
  }
  return value.name;
}

export function createAccountProfileName(client, current, accountID) {
  if (client.databaseScope !== "private" || typeof accountID !== "string" || !accountID) {
    throw new TypeError("A signed-in private account is required.");
  }

  function checkCurrent() {
    if (!current()) throw new Error("The Apple Account changed.");
  }

  async function lookup() {
    checkCurrent();
    let record;
    try {
      record = await client.lookupRecord(recordName, [field], zone);
    } catch (error) {
      checkCurrent();
      if (missing.has(error.code)) return null;
      throw error;
    }
    checkCurrent();
    const actualZone = record?.zoneID;
    if (record?.recordName !== recordName || record.recordType !== recordType ||
        typeof record.recordChangeTag !== "string" || !record.recordChangeTag ||
        record.parent || record.share || record.shareInfo ||
        (actualZone && (actualZone.zoneName !== zone.zoneName || [actualZone.ownerName, actualZone.ownerRecordName]
          .some(owner => owner && owner !== accountID && owner !== "_defaultOwner")))) {
      throw new Error("iCloud couldn’t verify the profile name.");
    }
    return { tag: record.recordChangeTag, name: decodeProfileName(record.fields?.[field]?.value) };
  }

  return {
    async read() { return (await lookup())?.name ?? null; },
    async save(name) {
      const payload = encodeProfileName(name);
      const desired = decodeProfileName(payload);
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const remote = await lookup();
        checkCurrent();
        if (remote?.name === desired) return desired;
        if (!remote) await client.ensureRecordZone(zone);
        checkCurrent();
        try {
          if (remote) await client.updateEncryptedStringRecord(recordType, recordName, field, payload, remote.tag, zone);
          else await client.createEncryptedStringRecord(recordType, recordName, field, payload, zone);
        } catch (error) {
          checkCurrent();
          if (conflicts.has(error.code)) continue;
          throw error;
        }
        const verified = await lookup();
        checkCurrent();
        if (verified?.name === desired) return desired;
        throw new Error("iCloud couldn’t confirm the profile name change.");
      }
      throw new Error("The profile name changed in iCloud. Try again.");
    }
  };
}
