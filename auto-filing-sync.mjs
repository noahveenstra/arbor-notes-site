export const filingPreferenceZone = Object.freeze({ zoneName: "ArborFilingPreferencesV1" });
export const filingPreferenceRecord = "auto-file-notes-v1";
const type = "ArborMetadataState";
const field = "payloadJSON";
const missing = new Set(["UNKNOWN_ITEM", "RECORD_NOT_FOUND", "NOT_FOUND", "ZONE_NOT_FOUND"]);
const conflict = new Set(["SERVER_RECORD_CHANGED", "RECORD_ALREADY_EXISTS", "ALREADY_EXISTS"]);

function encode(enabled) {
  return JSON.stringify({ version: 1, enabled });
}

function readValue(record, accountID) {
  const zone = record?.zoneID;
  if (record?.recordName !== filingPreferenceRecord || record.recordType !== type || !record.recordChangeTag ||
      record.parent || record.share || record.shareInfo || (zone && (zone.zoneName !== filingPreferenceZone.zoneName ||
        [zone.ownerName, zone.ownerRecordName].some(owner => owner && owner !== accountID && owner !== "_defaultOwner")))) {
    throw new Error("The automatic filing preference could not be verified.");
  }
  const value = record.fields?.[field]?.value;
  if (typeof value !== "string" || value.length > 256) throw new Error("The automatic filing preference is invalid.");
  const decoded = JSON.parse(value);
  if (!decoded || Object.keys(decoded).sort().join(",") !== "enabled,version" || decoded.version !== 1 ||
      typeof decoded.enabled !== "boolean") throw new Error("The automatic filing preference is invalid.");
  return { tag: record.recordChangeTag, enabled: decoded.enabled };
}

export function createAutoFilingSync({ client, accountID, legacy, storage, available, changed, makeID = () => crypto.randomUUID() }) {
  const prefix = "arbor.web.auto-filing-sync.v1." + encodeURIComponent(accountID) + ".";
  const pendingKey = prefix + "pending";
  const migratedKey = prefix + "legacy-migrated";
  let confirmed, flight, queuedInMemory, verifiedBrowserDefault = false;
  const current = () => available();
  const stored = key => storage?.getItem(key) ?? null;

  function pending() {
    if (queuedInMemory) return queuedInMemory;
    const raw = stored(pendingKey);
    if (raw === null) return null;
    const data = JSON.parse(raw);
    if (typeof data?.id !== "string" || typeof data?.enabled !== "boolean") throw new Error("The pending preference is invalid.");
    return data;
  }

  function status() {
    try {
      const request = pending();
      if (request) return { available: true, enabled: false, checked: request.enabled, source: "pending" };
      if (current() && confirmed) return { available: true, enabled: confirmed.enabled, source: "synced" };
      if (current() && verifiedBrowserDefault) return { available: true, enabled: true, source: "browser-default" };
    } catch { /* Invalid local data cannot authorize an automatic move. */ }
    return { available: true, enabled: false, source: "unverified" };
  }

  function publish() { if (current()) changed(); }

  async function readRemote() {
    try {
      return readValue(await client.lookupRecord(filingPreferenceRecord, [field], filingPreferenceZone), accountID);
    } catch (error) {
      if (missing.has(error.code)) return null;
      throw error;
    }
  }

  async function sync() {
    if (!current()) return false;
    if (flight) return flight;
    flight = (async () => {
      try {
        for (let attempt = 0; attempt < 4 && current(); attempt++) {
          const request = pending();
          const local = legacy();
          if (!request && (!local.available || local.source === "invalid")) break;
          const migrateOptOut = !request && stored(migratedKey) === null && local.source === "saved" && !local.enabled;
          let remote = await readRemote();
          if (!current()) return false;
          if (pending()?.id !== request?.id) continue;
          if (!request && !remote && local.source === "default") {
            // Another browser can still have an explicit legacy opt-out.
            // A missing local key never turns on the account-wide setting.
            confirmed = null;
            verifiedBrowserDefault = true;
            return true;
          }
          const desired = request?.enabled ?? (migrateOptOut ? false : remote?.enabled ?? local.enabled);
          if (remote?.enabled !== desired) {
            if (!remote) await client.ensureRecordZone(filingPreferenceZone);
            if (!current()) return false;
            if (pending()?.id !== request?.id) continue;
            try {
              if (remote) {
                await client.updateEncryptedStringRecord(type, filingPreferenceRecord, field, encode(desired), remote.tag, filingPreferenceZone);
              } else {
                await client.createEncryptedStringRecord(type, filingPreferenceRecord, field, encode(desired), filingPreferenceZone);
              }
            } catch (error) {
              if (conflict.has(error.code)) continue;
              throw error;
            }
            remote = await readRemote();
            if (!current()) return false;
            if (pending()?.id !== request?.id) continue;
            if (remote?.enabled !== desired) continue;
          }
          // Only clear this exact pending choice. A later choice in another tab
          // may have arrived while the server update was in flight.
          if (request && pending()?.id === request.id) {
            if (queuedInMemory?.id === request.id) queuedInMemory = null;
            if (pending()?.id === request.id) storage?.removeItem(pendingKey);
          }
          if (request || migrateOptOut || local.source !== "invalid") storage?.setItem(migratedKey, "1");
          if (pending()) continue;
          confirmed = remote;
          verifiedBrowserDefault = false;
          return Boolean(confirmed);
        }
      } catch { /* Leave the explicit choice pending and automatic filing paused. */ }
      confirmed = null;
      verifiedBrowserDefault = false;
      return false;
    })().finally(() => { flight = null; publish(); });
    return flight;
  }

  function save(enabled) {
    if (typeof enabled !== "boolean") return false;
    const request = { id: makeID(), enabled };
    try {
      if (!storage) throw new Error("Storage is unavailable.");
      storage.setItem(pendingKey, JSON.stringify(request));
      queuedInMemory = null;
    } catch {
      queuedInMemory = request;
    }
    publish();
    if (current()) {
      // If a read finished just before the new local choice, make sure the
      // choice still gets a turn after that flight's finalizer.
      void sync().then(() => { if (current() && pending()?.id === request.id) return sync(); }).catch(() => {});
    }
    return !queuedInMemory;
  }

  return { status, sync, save, pendingKey };
}
