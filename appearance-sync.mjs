export const ARBOR_APPEARANCE_ZONE = Object.freeze({ zoneName: "ArborNoteVersionsV1" });
export const ARBOR_APPEARANCE_RECORD_TYPE = "ArborMetadataState";
export const ARBOR_APPEARANCE_RECORD_NAME = "note-appearance-v1";
export const ARBOR_APPEARANCE_FIELD = "payloadJSON";
export const ARBOR_APPEARANCE_VERSION = 1;
export const ARBOR_APPEARANCE_PENDING_PREFIX = "arbor.web.appearance-sync-pending.v1.";
const APPEARANCE_CACHE_PREFIX = "arbor.web.appearance-sync-cache.v1.";
export const ARBOR_APPEARANCE_MAX_ATTEMPTS = 4;

const DEFAULT_FONTS = Object.freeze([
  "sans", "serif", "mono", "pixel",
  "averia-light", "averia", "averia-bold",
  "averia-light-italic", "averia-italic", "averia-bold-italic"
]);
const DEFAULT_TEXT_SIZES = Object.freeze(["xsmall", "small", "medium", "large", "xlarge"]);
const DEFAULT_MARGINS = Object.freeze(["condensed", "compact", "normal", "roomy", "spacious"]);

function accountValue(accountId) {
  const value = String(accountId == null ? "" : accountId).trim();
  if (!value || value.length > 256) throw new TypeError("A valid account ID is required for appearance sync.");
  return value;
}

function pendingKey(accountId) {
  return ARBOR_APPEARANCE_PENDING_PREFIX + encodeURIComponent(accountValue(accountId));
}

function cacheKey(accountId) {
  return APPEARANCE_CACHE_PREFIX + encodeURIComponent(accountValue(accountId));
}

function validOptions(options, key, fallback) {
  const values = options && options[key];
  return new Set(Array.isArray(values) && values.length ? values : fallback);
}

function normalizedValue(value, allowed, name) {
  if (typeof value !== "string" || !allowed.has(value)) throw new TypeError(`The CloudKit appearance ${name} is invalid.`);
  return value;
}

/** Return the small, platform-shared appearance contract without browser-only settings. */
export function normalizeAppearance(input, options) {
  const source = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const fonts = validOptions(options, "fonts", DEFAULT_FONTS);
  const textSizes = validOptions(options, "textSizes", DEFAULT_TEXT_SIZES);
  const margins = validOptions(options, "margins", DEFAULT_MARGINS);
  const normalized = {
    version: ARBOR_APPEARANCE_VERSION,
    headerFont: normalizedValue(source.headerFont, fonts, "header font"),
    bodyFont: normalizedValue(source.bodyFont, fonts, "body font"),
    textSize: normalizedValue(source.textSize, textSizes, "text size"),
    margins: normalizedValue(source.margins, margins, "margins")
  };
  if (source.version !== undefined && source.version !== ARBOR_APPEARANCE_VERSION) {
    throw new TypeError("The CloudKit appearance version is unsupported.");
  }
  return normalized;
}

export function encodeAppearancePayload(input, options) {
  return JSON.stringify(normalizeAppearance(input, options));
}

export function decodeAppearancePayload(serialized, options) {
  if (typeof serialized !== "string" || serialized.length > 4096) throw new TypeError("The CloudKit appearance payload is missing or too large.");
  let payload;
  try { payload = JSON.parse(serialized); }
  catch (_) { throw new TypeError("The CloudKit appearance payload is corrupt."); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new TypeError("The CloudKit appearance payload is unsupported.");
  const keys = Object.keys(payload).sort().join(",");
  if (keys !== "bodyFont,headerFont,margins,textSize,version") throw new TypeError("The CloudKit appearance payload is unsupported.");
  return normalizeAppearance(payload, options);
}

function sameAppearance(left, right) {
  return left && right && left.version === right.version &&
    left.headerFont === right.headerFont && left.bodyFont === right.bodyFont &&
    left.textSize === right.textSize && left.margins === right.margins;
}

function isMissing(error) {
  return ["UNKNOWN_ITEM", "RECORD_NOT_FOUND", "NOT_FOUND"].includes(error && error.code);
}

function isConflict(error) {
  return ["SERVER_RECORD_CHANGED", "RECORD_CHANGED", "CONFLICT", "EXISTS", "RECORD_ALREADY_EXISTS", "DUPLICATE_RECORD"].includes(error && error.code);
}

function readAppearance(storage, key, options) {
  if (!storage || typeof storage.getItem !== "function") return null;
  try {
    const serialized = storage.getItem(key);
    return serialized ? decodeAppearancePayload(serialized, options) : null;
  } catch (_) {
    return null;
  }
}

function writeAppearance(storage, key, appearance) {
  if (!storage || typeof storage.setItem !== "function") return;
  try { storage.setItem(key, encodeAppearancePayload(appearance)); }
  catch (_) {}
}

function clearPending(storage, key) {
  if (!storage || typeof storage.removeItem !== "function") return;
  try { storage.removeItem(key); }
  catch (_) {}
}

export function readLocalAppearance(storage, accountId, options) {
  return readAppearance(storage, pendingKey(accountId), options) || readAppearance(storage, cacheKey(accountId), options);
}

function listen(target, eventName, handler, removers) {
  if (!target || typeof target.addEventListener !== "function") return;
  target.addEventListener(eventName, handler);
  removers.push(() => target.removeEventListener(eventName, handler));
}

/**
 * Syncs the web-authored appearance record. A missing record is seeded once;
 * an existing record is authoritative until the user explicitly changes one
 * of the four shared settings. Pending explicit changes are account-scoped
 * and survive an offline browser restart.
 */
export function createAppearanceSync(options) {
  const settings = options || {};
  const accountId = accountValue(settings.accountId);
  const storage = settings.storage || null;
  const client = settings.client;
  if (!client) throw new TypeError("A CloudKit client is required for appearance sync.");
  const appearanceOptions = settings.appearanceOptions;
  const key = pendingKey(accountId);
  const isCurrent = typeof settings.isCurrent === "function" ? settings.isCurrent : () => true;
  const online = typeof settings.isOnline === "function" ? settings.isOnline : () => !globalThis.navigator || globalThis.navigator.onLine !== false;
  const sleep = typeof settings.sleep === "function" ? settings.sleep : milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
  const maxAttempts = Number.isInteger(settings.maxAttempts) ? Math.max(1, Math.min(settings.maxAttempts, 8)) : ARBOR_APPEARANCE_MAX_ATTEMPTS;
  const getAppearance = typeof settings.getAppearance === "function" ? settings.getAppearance : () => settings.appearance;
  const zoneID = ARBOR_APPEARANCE_ZONE;
  let pendingPayload = readAppearance(storage, key, appearanceOptions);
  let localRevision = 0;
  let syncing = null;
  let started = false;
  let disposed = false;
  let retryTimer = null;
  const removers = [];

  function current() { return !disposed && isCurrent(); }
  function report(status, message) {
    if (typeof settings.onStatus !== "function") return;
    try { settings.onStatus({ accountId, status, message, pending: Boolean(pendingPayload) }); }
    catch (_) {}
  }
  function schedule(delay = 0) {
    if (!started || disposed) return;
    globalThis.clearTimeout(retryTimer);
    retryTimer = globalThis.setTimeout(() => { sync().catch(() => {}); }, delay);
  }
  function setPending(appearance) {
    pendingPayload = normalizeAppearance(appearance, appearanceOptions);
    writeAppearance(storage, key, pendingPayload);
  }
  function clearPendingIfRevision(revision) {
    if (revision !== localRevision) return false;
    // Another tab can queue a newer edit before its storage event is delivered.
    const stored = readAppearance(storage, key, appearanceOptions);
    if (stored && !sameAppearance(stored, pendingPayload)) {
      pendingPayload = stored;
      localRevision += 1;
      return false;
    }
    pendingPayload = null;
    clearPending(storage, key);
    return true;
  }
  async function readRemote() {
    try {
      const record = await client.lookupRecord(ARBOR_APPEARANCE_RECORD_NAME, [ARBOR_APPEARANCE_FIELD], zoneID);
      const field = record && record.fields && record.fields[ARBOR_APPEARANCE_FIELD];
      if (!field || typeof field.value !== "string") throw new TypeError("The CloudKit appearance record has no encrypted payload.");
      if (!record.recordChangeTag) throw new TypeError("The CloudKit appearance record has no change tag.");
      return { record, appearance: decodeAppearancePayload(field.value, appearanceOptions) };
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }
  async function notifyRemote(appearance) {
    if (!current() || typeof settings.onRemote !== "function") return;
    await settings.onRemote(appearance);
  }

  async function sync() {
    if (!current()) return false;
    if (syncing) return syncing;
    syncing = (async () => {
      if (!online()) {
        if (pendingPayload) report("pending", "Appearance changes are saved on this browser and will sync when it is online.");
        return false;
      }
      try {
        if (typeof client.ensureRecordZone === "function") await client.ensureRecordZone(zoneID);
        for (let attempt = 0; attempt < maxAttempts && current(); attempt += 1) {
          const revision = localRevision;
          const explicit = pendingPayload;
          const remote = await readRemote();
          if (!current()) return false;
          if (revision !== localRevision) continue;

          if (!remote) {
            const desired = explicit || normalizeAppearance(getAppearance(), appearanceOptions);
            try {
              await client.createEncryptedStringRecord(
                ARBOR_APPEARANCE_RECORD_TYPE,
                ARBOR_APPEARANCE_RECORD_NAME,
                ARBOR_APPEARANCE_FIELD,
                encodeAppearancePayload(desired, appearanceOptions),
                zoneID
              );
            } catch (error) {
              if (isConflict(error)) {
                if (attempt + 1 < maxAttempts) await sleep(Math.min(250 * (2 ** attempt), 2000));
                continue;
              }
              throw error;
            }
            if (!current()) return false;
            if (!clearPendingIfRevision(revision)) continue;
            writeAppearance(storage, cacheKey(accountId), desired);
            report("synced", "Appearance is synced with iCloud.");
            return true;
          }

          if (!explicit) {
            if (revision !== localRevision) continue;
            writeAppearance(storage, cacheKey(accountId), remote.appearance);
            await notifyRemote(remote.appearance);
            if (!current()) return false;
            report("synced", "Appearance loaded from iCloud.");
            return true;
          }

          if (sameAppearance(explicit, remote.appearance)) {
            if (!clearPendingIfRevision(revision)) continue;
            writeAppearance(storage, cacheKey(accountId), explicit);
            report("synced", "Appearance is synced with iCloud.");
            return true;
          }
          try {
            await client.updateEncryptedStringRecord(
              ARBOR_APPEARANCE_RECORD_TYPE,
              ARBOR_APPEARANCE_RECORD_NAME,
              ARBOR_APPEARANCE_FIELD,
              encodeAppearancePayload(explicit, appearanceOptions),
              remote.record.recordChangeTag,
              zoneID
            );
          } catch (error) {
            if (isConflict(error)) {
              if (attempt + 1 < maxAttempts) await sleep(Math.min(250 * (2 ** attempt), 2000));
              continue;
            }
            throw error;
          }
          if (!current()) return false;
          if (!clearPendingIfRevision(revision)) continue;
          writeAppearance(storage, cacheKey(accountId), explicit);
          report("synced", "Appearance is synced with iCloud.");
          return true;
        }
        if (!current()) return false;
        report("pending", "Another device changed appearance. Your explicit setting is saved and will retry.");
        schedule(1800);
        return false;
      } catch (error) {
        if (!current()) return false;
        if (pendingPayload) report("pending", error && error.message || "Appearance sync failed; your setting is preserved.");
        else report("error", error && error.message || "Appearance sync failed.");
        return false;
      }
    })().finally(() => { syncing = null; });
    return syncing;
  }

  function queue(appearance) {
    if (!current()) return false;
    setPending(appearance);
    localRevision += 1;
    schedule();
    return true;
  }

  function start() {
    if (started) return api;
    started = true;
    listen(settings.lifecycleTarget || globalThis.window, "online", () => schedule(), removers);
    listen(settings.lifecycleTarget || globalThis.window, "focus", () => schedule(), removers);
    listen(settings.lifecycleTarget || globalThis.window, "storage", event => {
      if (event && event.key === key) {
        pendingPayload = readAppearance(storage, key, appearanceOptions);
        localRevision += 1;
        schedule();
      }
    }, removers);
    schedule();
    return api;
  }

  function dispose() {
    disposed = true;
    globalThis.clearTimeout(retryTimer);
    removers.splice(0).forEach(remove => { try { remove(); } catch (_) {} });
  }

  const api = Object.freeze({
    accountId,
    start,
    sync,
    queue,
    dispose,
    getPending() { return pendingPayload && { ...pendingPayload }; },
    hasPending() { return Boolean(pendingPayload); },
    get status() { return pendingPayload ? "pending" : "synced"; }
  });
  return api;
}
