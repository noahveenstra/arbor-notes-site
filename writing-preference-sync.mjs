import { RULES, validateSettings } from "./trigger-settings.mjs";

export const writingPreferenceCachePrefix = "arbor.web.writing-preferences.v1.";
export const writingFields = Object.freeze(["spelling", "capitalization", "grammar"]);
const markdownKeys = RULES.map(rule => "markdown:" + rule.id);
const preferenceKeys = [...writingFields, ...markdownKeys];
const zone = Object.freeze({ zoneName: "ArborNoteVersionsV1" });
const recordName = "writing-preferences-v1";
const type = "ArborMetadataState";
const field = "payloadJSON";
const missing = new Set(["UNKNOWN_ITEM", "RECORD_NOT_FOUND", "NOT_FOUND", "ZONE_NOT_FOUND"]);
const conflicts = new Set(["SERVER_RECORD_CHANGED", "RECORD_CHANGED", "CONFLICT", "RECORD_ALREADY_EXISTS", "ALREADY_EXISTS", "EXISTS"]);
const maxPayloadBytes = 8192;
const encoder = new TextEncoder();

function exactKeys(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function cleanPreferences(value) {
  if (!exactKeys(value, ["version", ...writingFields, "markdownTyping"]) || value.version !== 1 ||
      writingFields.some(key => typeof value[key] !== "boolean") ||
      !exactKeys(value.markdownTyping, ["version", "overrides"])) {
    throw new Error("Unsupported writing preferences.");
  }
  return {
    version: 1, spelling: value.spelling, capitalization: value.capitalization, grammar: value.grammar,
    markdownTyping: validateSettings(value.markdownTyping)
  };
}

export function decodeWritingPreferences(payload) {
  if (typeof payload !== "string" || payload.length > maxPayloadBytes || encoder.encode(payload).length > maxPayloadBytes) {
    throw new Error("Invalid writing preference payload.");
  }
  return cleanPreferences(JSON.parse(payload));
}

export function encodeWritingPreferences(value) {
  const payload = JSON.stringify(cleanPreferences(value));
  if (encoder.encode(payload).length > maxPayloadBytes) throw new Error("Writing preference payload is too large.");
  return payload;
}

export function markdownPreferenceDelta(before, after) {
  const a = before.overrides, b = after.overrides;
  return Object.fromEntries(RULES.flatMap(({ id }) =>
    a[id]?.trigger === b[id]?.trigger && a[id]?.enabled === b[id]?.enabled ? [] : [["markdown:" + id, b[id] ?? null]]
  ));
}

function validEdit(key, value) {
  if (writingFields.includes(key)) return typeof value === "boolean";
  if (!markdownKeys.includes(key)) return false;
  return value === null || (exactKeys(value, ["trigger", "enabled"]) &&
    typeof value.trigger === "string" && typeof value.enabled === "boolean");
}

function applyEdits(snapshot, edits) {
  const result = { ...snapshot, markdownTyping: { version: 1, overrides: { ...snapshot.markdownTyping.overrides } } };
  for (const [key, edit] of edits) {
    if (writingFields.includes(key)) {
      result[key] = edit.value;
    } else {
      const id = key.slice("markdown:".length);
      if (edit.value === null) delete result.markdownTyping.overrides[id];
      else result.markdownTyping.overrides[id] = edit.value;
    }
  }
  return cleanPreferences(result);
}

function mergeEdits(base, pending) {
  try { return { changes: pending, value: applyEdits(base, pending), hasConflict: false }; }
  catch {
    const changes = new Map([...pending].filter(([key]) => writingFields.includes(key)));
    return { changes, value: applyEdits(base, changes), hasConflict: true };
  }
}

function samePreferences(left, right) {
  return !!left && !!right && writingFields.every(key => left[key] === right[key]) &&
    Object.keys(markdownPreferenceDelta(left.markdownTyping, right.markdownTyping)).length === 0;
}

export function createWritingPreferenceSync({ client, accountID, storage, starter, current, available, changed }) {
  if (client.databaseScope !== "private" || !accountID) throw new Error("A private writing preference account is required.");
  const prefix = writingPreferenceCachePrefix + encodeURIComponent(accountID) + ".";
  const cacheKey = prefix + "confirmed";
  const editKey = key => prefix + "edit." + key;
  const browserSettings = cleanPreferences(starter);
  let confirmed = readCache(), inFlight = null, rerun = false;
  const memory = new Map();

  function readCache() {
    try { return decodeWritingPreferences(storage?.getItem(cacheKey)); }
    catch { return null; }
  }

  function readEdit(key) {
    if (memory.has(key)) return memory.get(key);
    try {
      const value = JSON.parse(storage?.getItem(editKey(key)) ?? "null");
      return typeof value?.id === "string" && validEdit(key, value.value) ? value : null;
    } catch { return null; }
  }

  function edits() {
    const pending = new Map();
    for (const key of preferenceKeys) {
      const edit = readEdit(key);
      if (edit) pending.set(key, edit);
    }
    return pending;
  }

  function publish(status) {
    if (!current()) return;
    const base = confirmed ?? browserSettings;
    const pending = edits();
    const merged = mergeEdits(base, pending);
    changed(merged.value, merged.hasConflict ? "conflict" : memory.size ? "session" : pending.size ? "pending" : status);
  }

  function queue(delta) {
    if (!current()) return false;
    const queued = new Map();
    for (const [key, value] of Object.entries(delta)) {
      if (!validEdit(key, value)) throw new Error("Invalid writing preference change.");
      queued.set(key, { id: crypto.randomUUID(), value });
    }
    if (!queued.size) return true;
    const altersShortcut = [...queued.keys()].some(key => key.startsWith("markdown:"));
    if (altersShortcut && [...queued.values()].some(edit => edit.value !== null)) {
      applyEdits(confirmed ?? browserSettings, new Map([...edits(), ...queued]));
    }
    for (const [key, edit] of queued) {
      try {
        if (!storage) throw new Error("Browser storage is unavailable.");
        storage.setItem(editKey(key), JSON.stringify(edit));
        memory.delete(key);
      } catch { memory.set(key, edit); }
    }
    if (inFlight) rerun = true;
    publish("pending");
    return memory.size === 0;
  }

  function checkAvailable() {
    if (!current() || !available()) throw new Error("The writing preference account is unavailable.");
  }

  async function lookup() {
    checkAvailable();
    let record;
    try { record = await client.lookupRecord(recordName, [field], zone); }
    catch (error) {
      checkAvailable();
      if (missing.has(error.code)) return null;
      throw error;
    }
    checkAvailable();
    const actualZone = record?.zoneID;
    if (record?.recordType !== type || record.recordName !== recordName ||
        typeof record.recordChangeTag !== "string" || !record.recordChangeTag ||
        record.parent || record.share || record.shareInfo ||
        (actualZone && (actualZone.zoneName !== zone.zoneName || [actualZone.ownerName, actualZone.ownerRecordName]
          .some(owner => owner && ![accountID, "_defaultOwner", "__defaultOwner__"].includes(owner))))) {
      throw new Error("Couldn’t verify the private writing preference record.");
    }
    return { tag: record.recordChangeTag, value: decodeWritingPreferences(record.fields?.[field]?.value) };
  }

  function confirm(remote, submitted) {
    checkAvailable();
    confirmed = remote;
    try { storage?.setItem(cacheKey, encodeWritingPreferences(confirmed)); } catch {}
    for (const [key, edit] of submitted) {
      if (readEdit(key)?.id !== edit.id) continue;
      memory.delete(key);
      try { storage?.removeItem(editKey(key)); } catch {}
    }
    publish("synced");
  }

  async function performSync() {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const remote = await lookup();
      if (remote) confirmed = remote.value;
      const { changes: submitted, value: wanted } = mergeEdits(remote?.value ?? browserSettings, edits());
      if (samePreferences(remote?.value, wanted)) {
        confirm(remote.value, submitted);
        return;
      }
      const payload = encodeWritingPreferences(wanted);
      if (!remote) await client.ensureRecordZone(zone);
      checkAvailable();
      try {
        if (remote) await client.updateEncryptedStringRecord(type, recordName, field, payload, remote.tag, zone);
        else await client.createEncryptedStringRecord(type, recordName, field, payload, zone);
      } catch (error) {
        if (conflicts.has(error.code)) continue;
        throw error;
      }
      const verified = await lookup();
      if (!verified) throw new Error("Couldn’t confirm the writing preference update.");
      // Someone may have successfully changed unrelated keys before readback.
      // Keep edits that didn't land, and accept their other confirmed choices.
      const landed = new Map([...submitted].filter(([key]) => {
        if (writingFields.includes(key)) return wanted[key] === verified.value[key];
        const id = key.slice("markdown:".length);
        const a = wanted.markdownTyping.overrides[id], b = verified.value.markdownTyping.overrides[id];
        return a?.enabled === b?.enabled && a?.trigger === b?.trigger;
      }));
      confirm(verified.value, landed);
      return;
    }
    throw new Error("Writing preferences changed repeatedly in iCloud.");
  }

  function sync() {
    if (!current() || !available()) { publish("local"); return Promise.resolve(); }
    if (!inFlight) {
      inFlight = performSync().catch(() => publish("unavailable")).finally(() => {
        inFlight = null;
        if (rerun) {
          rerun = false;
          void sync();
        }
      });
    }
    return inFlight;
  }

  return {
    queue, sync,
    publish: () => publish(confirmed ? "synced" : "local"),
    storageKeyChanged(key) {
      if (key === cacheKey) {
        confirmed = readCache();
        publish(confirmed ? "synced" : "local");
      } else if (key?.startsWith(prefix + "edit.")) publish(confirmed ? "synced" : "local");
    }
  };
}
