import { cloudKitAssetURL } from "./check-0465f1cb0036707d-cloudkit-share-reader.mjs";
import { classifyCloudKitRequest, httpCategory, traceNetwork } from "./check-0465f1cb0036707d-request-counter.mjs";

const CLOUDKIT_WEB_SERVICES = "https://api.apple-cloudkit.com/database/1";
const CLOUDKIT_API_HOST = "api.apple-cloudkit.com";
export const CLOUDKIT_ASSET_UPLOAD_RELAY_URL = "https://arbor-icloud-asset-relay.noahveenstra.workers.dev/upload";
const ARBOR_NOTES_ORIGIN = "https://notes.usearbor.app";
const ASSET_GRANT_LIFETIME = 120_000;
const CLOUDKIT_SESSION_MAX_AGE_SECONDS = 14 * 24 * 60 * 60;
const CLOUDKIT_SESSION_STORAGE_PREFIX = "arbor.cloudkit.session.v1.";

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function cloudKitURL(input) {
  try {
    if (typeof Request !== "undefined" && input instanceof Request) return new URL(input.url);
    return new URL(String(input), globalThis.location && globalThis.location.href || "https://arbor.invalid/");
  } catch {
    return null;
  }
}

function rotatedWebAuthToken(response) {
  const headers = response && response.headers;
  if (!headers || typeof headers.get !== "function") return null;
  return headers.get("x-apple-cloudkit-web-auth-token")
    || headers.get("x-apple-cloudkit-session")
    || null;
}

const rateLimitCodes = new Set(["THROTTLED", "REQUEST_RATE_LIMITED", "TRY_AGAIN_LATER", "ZONE_BUSY"]);
export function cloudKitRetryDelay(error, fallback = 2000) {
  const statuses = [error?.httpStatus, error?.status, error?.statusCode];
  if (!statuses.includes(429) && !(statuses.includes(503) && Number.isFinite(error?.retryAfter)) &&
      ![error?.code, error?.serverErrorCode, error?.errorCode].some(code => rateLimitCodes.has(code))) return null;
  return Number.isFinite(error.retryAfter) && error.retryAfter >= 0 ? Math.max(250, error.retryAfter * 1000) : fallback;
}

function retryAfterHeader(response) {
  const value = response?.headers?.get?.("Retry-After");
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  const when = Date.parse(value);
  if (Number.isFinite(when)) return Math.max(0, (when - Date.now()) / 1000);
}

function responseRetryDelay(response, payload, fallback = 2000) {
  const header = retryAfterHeader(response);
  const delays = [
    cloudKitRetryDelay({ serverErrorCode: payload?.serverErrorCode, httpStatus: response?.status,
      retryAfter: payload?.retryAfter ?? header }, fallback),
    ...(Array.isArray(payload?.records) ? payload.records.map(record => cloudKitRetryDelay(record, fallback)) : []),
    ...(Array.isArray(payload?.zones) ? payload.zones.map(zone => cloudKitRetryDelay(zone, fallback)) : []),
  ].filter(delay => delay !== null);
  return delays.length ? Math.max(...delays, (header ?? 0) * 1000) : null;
}

/**
 * Creates one in-memory CloudKit JS auth-token store and a fetch adapter shared
 * by CloudKit JS and the encrypted-field Web Services client. Authenticated
 * CloudKit requests are serialized until the response yields its rotated
 * one-use token, whether Apple returns it in a header or JSON body.
 */
export function createCloudKitAuthTransport({
  containerIdentifier,
  fetchImpl = globalThis.fetch,
  tokenStore: suppliedTokenStore,
  documentRef = globalThis.document,
  locationRef = globalThis.location,
  storageRef
} = {}) {
  if (typeof containerIdentifier !== "string" || !containerIdentifier) throw new TypeError("A CloudKit container identifier is required.");
  if (typeof fetchImpl !== "function") throw new TypeError("Fetch is unavailable.");

  const tokenStore = suppliedTokenStore || createCloudKitCookieAuthTokenStore(containerIdentifier, { documentRef, locationRef, storageRef });
  if (!tokenStore || typeof tokenStore.getToken !== "function" || typeof tokenStore.putToken !== "function") {
    throw new TypeError("A CloudKit auth token store is required.");
  }
  const authTokenStore = Object.freeze({
    getToken(requestedContainer) {
      return requestedContainer === containerIdentifier ? tokenStore.getToken(containerIdentifier) : null;
    },
    putToken(requestedContainer, value) {
      if (requestedContainer === containerIdentifier) tokenStore.putToken(containerIdentifier, value);
    }
  });
  let lastConsumedToken = null;
  let queue = Promise.resolve();
  let rateLimitedUntil = 0;
  let sharedRemaining = () => 0;
  let onLimited = () => {};
  const setToken = value => authTokenStore.putToken(containerIdentifier, typeof value === "string" && value ? value : null);

  function rememberLimit(delay, hinted) {
    if (!(delay > 0)) return;
    rateLimitedUntil = Math.max(rateLimitedUntil, Date.now() + delay);
    try { onLimited({ delay, hinted: Boolean(hinted) }); }
    catch { /* A retry observer must not change the CloudKit response. */ }
  }

  function classifyInit(url, init) {
    let body = null;
    if (typeof init?.body === "string") {
      try { body = JSON.parse(init.body); } catch { body = null; }
    }
    return classifyCloudKitRequest({ pathname: url?.pathname || "", body });
  }

  function fetchSerialized(input, init, isCurrent) {
    const checkSession = () => {
      if (isCurrent && !isCurrent()) throw new Error("The Apple Account changed during the request.");
    };
    checkSession();
    const originalURL = cloudKitURL(input);
    if (!originalURL || originalURL.hostname !== CLOUDKIT_API_HOST || !originalURL.searchParams.has("ckWebAuthToken")) {
      return fetchImpl(input, init);
    }

    const previous = queue.catch(() => undefined);
    const release = deferred();
    queue = release.promise;
    return previous.then(async () => {
      checkSession();
      const cooldown = Math.max(rateLimitedUntil - Date.now(), sharedRemaining());
      if (cooldown > 0) throw Object.assign(new Error("iCloud is temporarily limiting requests."), {
        code: "THROTTLED", httpStatus: 429, retryAfter: cooldown / 1000,
      });
      const requestURL = cloudKitURL(input);
      const urlToken = requestURL.searchParams.get("ckWebAuthToken");
      const storedToken = authTokenStore.getToken(containerIdentifier);
      const currentToken = storedToken || (urlToken !== lastConsumedToken ? urlToken : null);
      if (!currentToken) {
        release.resolve();
        throw new Error("Sign in to CloudKit before running this request.");
      }
      setToken(currentToken);
      lastConsumedToken = currentToken;
      requestURL.searchParams.set("ckWebAuthToken", currentToken);

      const traced = classifyInit(requestURL, init);
      traceNetwork({ kind: "network", family: traced.family, outcome: "start", operation: traced.operation, http: "none", ck: "none" });
      let response;
      try {
        const requestInput = typeof Request !== "undefined" && input instanceof Request
          ? new Request(requestURL.toString(), input, init)
          : requestURL.toString();
        if (init?.arborAssetAuthorization && requestURL.pathname.endsWith("/assets/upload")) {
          const relayURL = new URL("/v2/authorize", CLOUDKIT_ASSET_UPLOAD_RELAY_URL);
          const scope = requestURL.pathname.split("/").at(-3);
          response = await fetchImpl(relayURL.href, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: "CloudKit " + currentToken },
            body: JSON.stringify({ ...JSON.parse(init.body), scope }),
            credentials: "omit",
            redirect: "error",
            referrerPolicy: "no-referrer",
          });
        } else {
          response = await fetchImpl(requestInput, init);
        }
      } catch {
        // A network failure does not tell us whether Apple consumed the token.
        // Keep the last token so a request that never reached Apple does not
        // force a new sign-in on the next page load. If Apple did consume it,
        // its explicit authentication error will clear the stale value below.
        traceNetwork({ kind: "network", family: traced.family, outcome: "error", operation: traced.operation, http: "network", ck: "none" });
        release.resolve();
        throw new Error("CloudKit did not return a usable response.");
      }

      checkSession();
      const headerDelay = responseRetryDelay(response);
      const headerToken = rotatedWebAuthToken(response);
      const hasHeaderToken = typeof headerToken === "string" && Boolean(headerToken);
      if (hasHeaderToken) setToken(headerToken);
      if (!response || !response.body || typeof ReadableStream === "undefined" || typeof Response === "undefined") {
        if (headerDelay !== null) rememberLimit(headerDelay, true);
        traceNetwork({ kind: "network", family: traced.family, outcome: response && (response.status === 429 || response.status === 503) ? "throttle" : response && response.ok ? "success" : "error",
          operation: traced.operation, http: httpCategory(response?.status), ck: headerDelay !== null ? "throttled" : "none" });
        release.resolve();
        return response;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const tokenPattern = /"ckWebAuthToken"\s*:\s*("(?:\\.|[^"\\])*")/;
      let scanBuffer = "";
      let responseSample = "";
      let foundReplacement = hasHeaderToken;
      let released = false;
      const finish = (clearUnrotatedToken = true, retryDelay = headerDelay, hinted = Number.isFinite(retryAfterHeader(response))) => {
        if (released) return;
        released = true;
        if (retryDelay !== null) rememberLimit(retryDelay, hinted);
        const throttled = retryDelay !== null || response.status === 429 || response.status === 503;
        traceNetwork({ kind: "network", family: traced.family, outcome: throttled ? "throttle" : response.ok ? "success" : "error",
          operation: traced.operation, http: httpCategory(response.status), ck: throttled ? "throttled" : "none" });
        if (clearUnrotatedToken && !foundReplacement && retryDelay === null) setToken(null);
        release.resolve();
      };
      const inspect = (chunk, final) => {
        if (responseSample === null && foundReplacement) return;
        const decoded = decoder.decode(chunk || new Uint8Array(), { stream: !final });
        // Rate limit responses are small. Keep a bounded sample, even if
        // Apple has already returned a replacement token in the headers.
        if (responseSample !== null) {
          responseSample = responseSample.length + decoded.length <= 8192 ? responseSample + decoded : null;
        }
        if (foundReplacement) return;
        scanBuffer += decoded;
        const match = tokenPattern.exec(scanBuffer);
        if (match) {
          try {
            const replacement = JSON.parse(match[1]);
            foundReplacement = typeof replacement === "string" && Boolean(replacement);
            setToken(foundReplacement ? replacement : null);
          } catch {
            setToken(null);
          }
        }
        if (!foundReplacement && scanBuffer.length > 1024) scanBuffer = scanBuffer.slice(-1024);
      };
      const rotatedBody = new ReadableStream({
        async pull(controller) {
          try {
            const { value, done } = await reader.read();
            checkSession();
            if (done) {
              inspect(null, true);
              let retryDelay = headerDelay;
              if (responseSample) {
                try { retryDelay = responseRetryDelay(response, JSON.parse(responseSample)); }
                catch { /* An HTTP 429 can also arrive without a JSON body. */ }
              }
              controller.close();
              let hinted = Number.isFinite(retryAfterHeader(response));
              if (responseSample) {
                try {
                  const parsed = JSON.parse(responseSample);
                  hinted = hinted || [parsed, ...(Array.isArray(parsed?.zones) ? parsed.zones : []), ...(Array.isArray(parsed?.records) ? parsed.records : [])]
                    .some(entry => Number.isFinite(entry?.retryAfter));
                } catch { /* The header remains the hint when the body is not JSON. */ }
              }
              finish(true, retryDelay, hinted);
              return;
            }
            inspect(value, false);
            controller.enqueue(value);
          } catch (error) {
            controller.error(error);
            finish(false);
          }
        },
        cancel(reason) {
          return reader.cancel(reason).finally(function () {
            // The response may have carried its replacement token after the
            // unread portion. Leave validation to the next authenticated call.
            if (!released) {
              released = true;
              release.resolve();
            }
          });
        }
      });
      return new Response(rotatedBody, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers
      });
    }).catch((error) => {
      release.resolve();
      throw error;
    });
  }

  return Object.freeze({
    authTokenStore,
    retryDelay: () => Math.max(0, rateLimitedUntil - Date.now(), sharedRemaining()),
    holdUntil(until) { rateLimitedUntil = Math.max(rateLimitedUntil, Number(until) || 0); },
    bindSharedRetry({ remaining, limited } = {}) {
      if (typeof remaining === "function") sharedRemaining = remaining;
      if (typeof limited === "function") onLimited = limited;
    },
    fetch: (input, init) => fetchSerialized(input, init),
    fetchForSession(input, init, isCurrent) {
      if (typeof isCurrent !== "function") throw new TypeError("A current Apple Account session is required.");
      return fetchSerialized(input, init, isCurrent);
    },
    clearToken() { rateLimitedUntil = 0; setToken(null); },
    hasToken() {
      const current = authTokenStore.getToken(containerIdentifier);
      return typeof current === "string" && current.length > 0;
    }
  });
}

/**
 * CloudKit JS calls this store for its session token. Keep it in a first-party
 * cookie, with a tab-scoped sessionStorage fallback only when the browser
 * cannot read the script-set cookie. The fallback survives reloads in the same
 * tab without copying the token into note storage, localStorage, IndexedDB, or
 * Cache Storage.
 */
export function createCloudKitCookieAuthTokenStore(containerIdentifier, {
  documentRef = globalThis.document,
  locationRef = globalThis.location,
  storageRef,
  maxAgeSeconds = CLOUDKIT_SESSION_MAX_AGE_SECONDS
} = {}) {
  if (typeof containerIdentifier !== "string" || !containerIdentifier) throw new TypeError("A CloudKit container identifier is required.");
  if (!Number.isInteger(maxAgeSeconds) || maxAgeSeconds < 1) throw new TypeError("A positive CloudKit session lifetime is required.");

  const secure = Boolean(locationRef && locationRef.protocol === "https:");
  const safeContainerSuffix = containerIdentifier.replace(/[^A-Za-z0-9_.-]/g, "_");
  const cookieName = `${secure ? "__Host-" : ""}arbor-cloudkit-${safeContainerSuffix}`;
  const storageKey = CLOUDKIT_SESSION_STORAGE_PREFIX + encodeURIComponent(containerIdentifier);
  let sessionStorageRef = storageRef;
  if (sessionStorageRef === undefined) {
    try { sessionStorageRef = globalThis.sessionStorage || null; }
    catch (_) { sessionStorageRef = null; }
  }
  let memoryToken = null;
  let cookiePersistenceFailed = false;

  function readCookie() {
    if (!documentRef) return memoryToken;
    try {
      const prefix = cookieName + "=";
      const entry = String(documentRef.cookie || "").split(";").map(part => part.trim()).find(part => part.startsWith(prefix));
      if (!entry) return null;
      const value = entry.slice(prefix.length);
      if (!value) return null;
      try { return decodeURIComponent(value); }
      catch (_) { return null; }
    } catch (_) {
      return null;
    }
  }

  function readSessionToken() {
    if (!sessionStorageRef) return null;
    try {
      const value = sessionStorageRef.getItem(storageKey);
      return typeof value === "string" && value ? value : null;
    } catch (_) {
      return null;
    }
  }

  function writeSessionToken(value) {
    if (!sessionStorageRef) return;
    try {
      if (value) sessionStorageRef.setItem(storageKey, value);
      else sessionStorageRef.removeItem(storageKey);
    } catch (_) {}
  }

  function getToken(requestedContainer) {
    if (requestedContainer !== containerIdentifier) return null;
    const stored = readCookie();
    if (typeof stored === "string" && stored) {
      memoryToken = stored;
      cookiePersistenceFailed = false;
      writeSessionToken(null);
      return memoryToken;
    }
    const sessionToken = readSessionToken();
    if (sessionToken) return memoryToken = sessionToken;
    return cookiePersistenceFailed ? memoryToken : memoryToken = null;
  }

  function putToken(requestedContainer, value) {
    if (requestedContainer !== containerIdentifier) return;
    memoryToken = typeof value === "string" && value ? value : null;
    if (documentRef) {
      const encoded = memoryToken ? encodeURIComponent(memoryToken) : "";
      const maxAge = memoryToken ? maxAgeSeconds : 0;
      const secureAttribute = secure ? "; Secure" : "";
      try {
        documentRef.cookie = `${cookieName}=${encoded}; Path=/; SameSite=Lax; Max-Age=${maxAge}${secureAttribute}`;
      } catch (_) {
        // The tab-scoped fallback below can still preserve a reload if this
        // browser blocks script-set cookies.
      }
    }
    cookiePersistenceFailed = Boolean(memoryToken && readCookie() !== memoryToken);
    writeSessionToken(cookiePersistenceFailed ? memoryToken : null);
  }

  return Object.freeze({ getToken, putToken });
}

function safeErrorCode(payload) {
  const code = String(payload && payload.serverErrorCode || "REQUEST_FAILED");
  return /^[A-Z_]+$/.test(code) ? code : "REQUEST_FAILED";
}

// CloudKit's reason names the rejected field or record type. Keep it short and
// drop anything that could carry a URL, token, or file body.
export function cloudKitReason(value) {
  if (typeof value !== "string") return "";
  const reason = value.replace(/[\u0000-\u001f\u007f]+/gu, " ").replace(/\s+/gu, " ").trim();
  if (!reason || reason.length > 180 || /ckAPIToken|ckWebAuthToken|https?:\/|Bearer\s/i.test(reason)) return "";
  return reason;
}

// Keep the sentence, then CloudKit's own reason. Drop reasons that could carry
// a token, a URL, or a file body. Attachment rows already use this shape.
export function withCloudKitReason(sentence, error) {
  const reason = cloudKitReason(typeof error === "string" ? error : error?.reason);
  if (!reason || sentence.includes(reason)) return sentence;
  const text = reason.endsWith(".") ? reason : reason + ".";
  return sentence.endsWith(".") ? sentence.replace(/\.$/u, ": " + text) : sentence + ": " + text;
}

function cloudKitFailure(payload) {
  const nested = [].concat(payload?.records || [], payload?.zones || [])
    .find(item => item && typeof item === "object" && (item.serverErrorCode || item.reason));
  const topCode = safeErrorCode(payload);
  const nestedCode = nested ? safeErrorCode(nested) : "";
  const code = topCode === "REQUEST_FAILED" || topCode === "ATOMIC_ERROR"
    ? (nestedCode && nestedCode !== "REQUEST_FAILED" ? nestedCode : topCode)
    : topCode;
  const topReason = cloudKitReason(payload?.reason);
  const nestedReason = cloudKitReason(nested?.reason);
  const reason = !topReason || topReason === "Atomic failure" ? (nestedReason || topReason) : topReason;
  return { code, reason };
}

function cloudKitError(message, payload, { operation = null, httpStatus = null } = {}) {
  const failure = cloudKitFailure(payload);
  const error = new Error(`${message} (${failure.code}).`);
  error.code = failure.code;
  if (failure.reason) error.reason = failure.reason;
  if (Number.isFinite(payload?.retryAfter) && payload.retryAfter >= 0) error.retryAfter = payload.retryAfter;
  if (typeof operation === "string" && /^[a-z]+(?:\/[a-z]+)+$/.test(operation)) error.operation = operation;
  if (Number.isInteger(httpStatus) && httpStatus >= 0) error.httpStatus = httpStatus;
  return error;
}

/**
 * Minimal authenticated CloudKit Web Services client for encrypted fields.
 * CloudKit web-auth tokens are single-use, so requests are serialized and the
 * replacement token is retained only by the supplied in-memory token store.
 */
export class CloudKitEncryptedWebServices {
  constructor({ containerIdentifier, environment, apiToken, authTokenStore, databaseScope = "private", fetchImpl = globalThis.fetch, assetUploadRelayURL = CLOUDKIT_ASSET_UPLOAD_RELAY_URL,
    authorizeAssetRelay = environment === "production" && globalThis.location?.origin === ARBOR_NOTES_ORIGIN }) {
    if (!containerIdentifier || !environment || !apiToken) throw new TypeError("CloudKit configuration is incomplete.");
    if (!authTokenStore || typeof authTokenStore.getToken !== "function" || typeof authTokenStore.putToken !== "function") {
      throw new TypeError("An authentication token store is required.");
    }
    if (typeof fetchImpl !== "function") throw new TypeError("Fetch is unavailable.");
    if (databaseScope !== "private" && databaseScope !== "shared") throw new TypeError("An authenticated database scope is required.");

    this.databaseScope = databaseScope;
    this.containerIdentifier = containerIdentifier;
    this.environment = environment;
    this.apiToken = apiToken;
    this.authTokenStore = authTokenStore;
    this.fetchImpl = fetchImpl;
    this.assetUploadRelayURL = assetUploadRelayURL;
    this.authorizeAssetRelay = authorizeAssetRelay;
    this.assetUploadGrants = new Map();
    this.pending = Promise.resolve();
  }

  createEncryptedStringRecord(recordType, recordName, fieldName, value, zoneID) {
    if (![recordType, recordName, fieldName].every((part) => typeof part === "string" && part.length > 0)) {
      throw new TypeError("Record type, name, and field name are required.");
    }
    if (typeof value !== "string") throw new TypeError("Encrypted string values must be strings.");

    return this.#request("records/modify", {
      operations: [{
        operationType: "create",
        record: {
          recordType,
          recordName,
          fields: { [fieldName]: { value, type: "STRING", isEncrypted: true } },
        },
      }],
      ...(zoneID ? { zoneID } : {})
    }).then((payload) => {
      const result = payload.records && payload.records[0];
      if (!result || result.serverErrorCode) throw cloudKitError("CloudKit record creation failed", result || payload);
      return result;
    });
  }

  updateEncryptedStringRecord(recordType, recordName, fieldName, value, recordChangeTag, zoneID) {
    if (![recordType, recordName, fieldName, recordChangeTag].every((part) => typeof part === "string" && part.length > 0)) {
      throw new TypeError("Record type, name, field, and change tag are required.");
    }
    if (typeof value !== "string") throw new TypeError("Encrypted string values must be strings.");
    return this.#request("records/modify", {
      operations: [{
        operationType: "update",
        record: {
          recordType,
          recordName,
          recordChangeTag,
          fields: { [fieldName]: { value, type: "STRING", isEncrypted: true } }
        }
      }],
      ...(zoneID ? { zoneID } : {})
    }).then((payload) => {
      const result = payload.records && payload.records[0];
      if (!result || result.serverErrorCode) throw cloudKitError("CloudKit record update failed", result || payload);
      return result;
    });
  }

  ensureRecordZone(zoneNameOrID) {
    const zoneID = typeof zoneNameOrID === "string" ? { zoneName: zoneNameOrID } : zoneNameOrID;
    if (!zoneID || typeof zoneID.zoneName !== "string" || !zoneID.zoneName) throw new TypeError("A record zone is required.");
    return this.#request("zones/modify", {
      operations: [{ operationType: "create", zone: { zoneID } }]
    }).then((payload) => {
      const result = payload.zones && payload.zones[0];
      const error = result && result.serverErrorCode ? result : payload.serverErrorCode ? payload : null;
      if (error && !["ZONE_ALREADY_EXISTS", "ALREADY_EXISTS", "EXISTS"].includes(safeErrorCode(error))) {
        throw cloudKitError("CloudKit zone creation failed", error, { operation: "zones/modify" });
      }
      if (!error && (!result || !result.zoneID || result.zoneID.zoneName !== zoneID.zoneName)) throw new TypeError("CloudKit did not confirm creation of the Arbor sync zone.");
      return { zoneID, alreadyExists: Boolean(error || (result && result.serverErrorCode)), record: result || null };
    });
  }

  listRecordZones() {
    return this.#request("zones/list", undefined, "GET");
  }

  fetchRecordZoneChanges(zoneID, syncToken, resultsLimit = 200) {
    if (!zoneID || typeof zoneID.zoneName !== "string" || !zoneID.zoneName || zoneID.zoneName === "_defaultZone") {
      throw new TypeError("A custom record zone is required.");
    }
    const zone = { zoneID };
    if (syncToken) zone.syncToken = syncToken;
    return this.#request("changes/zone", { zones: [zone], resultsLimit });
  }

  lookupRecords(recordNames, zoneID, desiredKeys) {
    if (!Array.isArray(recordNames) || recordNames.some((name) => typeof name !== "string" || !name)) {
      throw new TypeError("Record names are required.");
    }
    if (recordNames.length > 200) throw new RangeError("CloudKit accepts at most 200 record lookups per request.");
    const body = { records: recordNames.map((recordName) => ({ recordName })) };
    if (zoneID) body.zoneID = zoneID;
    if (Array.isArray(desiredKeys)) body.desiredKeys = desiredKeys;
    return this.#request("records/lookup", body);
  }

  modifyRecords(operations, zoneID, atomic = true) {
    if (!Array.isArray(operations) || !operations.length) throw new TypeError("Record operations are required.");
    if (operations.length > 200) throw new RangeError("CloudKit accepts at most 200 record operations per request.");
    return this.#request("records/modify", {
      operations,
      atomic,
      ...(zoneID ? { zoneID } : {})
    });
  }

  updateMetadataRecord(operation, zoneID) {
    if (!operation || operation.operationType !== "update" || !operation.record ||
        typeof operation.record.recordType !== "string" || typeof operation.record.recordName !== "string" ||
        typeof operation.record.recordChangeTag !== "string" || !operation.record.recordChangeTag ||
        !operation.record.fields || typeof operation.record.fields !== "object" ||
        !Object.keys(operation.record.fields).length) {
      throw new TypeError("A revision-checked metadata update is required.");
    }
    return this.modifyRecords([operation], zoneID, true).then((payload) => {
      const result = payload.records && payload.records[0];
      if (!result || result.serverErrorCode) {
        throw cloudKitError("CloudKit note metadata update failed", result || payload, { operation: "records/modify" });
      }
      return result;
    });
  }

  requestAssetUploads(tokens, zoneID) {
    if (!Array.isArray(tokens) || !tokens.length) throw new TypeError("Asset upload fields are required.");
    if (tokens.length > 200) throw new RangeError("CloudKit accepts at most 200 asset upload fields per request.");
    return this.#request("assets/upload", { tokens, ...(zoneID ? { zoneID } : {}) }).then(result => {
      if (this.authorizeAssetRelay) {
        const now = Date.now();
        for (const [url, grant] of this.assetUploadGrants) {
          if (grant.expires <= now) this.assetUploadGrants.delete(url);
        }
        for (const row of result.tokens || []) {
          if (typeof row?.arborUploadGrant !== "string") continue;
          this.assetUploadGrants.set(cloudKitAssetURL(row.url).href, { value: row.arborUploadGrant, expires: now + ASSET_GRANT_LIFETIME });
        }
      }
      return result;
    });
  }

  async uploadAssetData(uploadURL, data) {
    if (typeof uploadURL !== "string" || !uploadURL || !(data instanceof Blob || data instanceof ArrayBuffer || ArrayBuffer.isView(data))) {
      throw new TypeError("An asset upload URL and file data are required.");
    }
    const appleUploadURL = cloudKitAssetURL(uploadURL);
    // CloudKit's signed upload host does not reliably expose its response to
    // Arbor's browser origin. Stream the bytes through the first-party relay,
    // which forwards the short-lived signed URL to Apple without storing data.
    const bytes = data instanceof Blob ? data.slice() : data;
    const uploadHost = appleUploadURL.hostname;
    const relayURL = new URL(this.assetUploadRelayURL);
    let targetHeader = { "X-Arbor-Upload-URL": appleUploadURL.href };
    if (this.authorizeAssetRelay) {
      if (relayURL.origin !== new URL(CLOUDKIT_ASSET_UPLOAD_RELAY_URL).origin) throw new TypeError("Unexpected asset relay origin.");
      const grant = this.assetUploadGrants.get(appleUploadURL.href);
      this.assetUploadGrants.delete(appleUploadURL.href);
      if (!grant || grant.expires <= Date.now()) throw cloudKitError("The upload authorization expired", {
        serverErrorCode: "TRY_AGAIN_LATER"
      }, { operation: "assets/transfer" });
      relayURL.pathname = "/v2/upload";
      targetHeader = { "X-Arbor-Upload-Grant": grant.value };
    }
    if (relayURL.protocol !== "https:") throw new TypeError("The CloudKit asset upload relay must use HTTPS.");
    const request = {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        ...targetHeader,
      },
      body: bytes,
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer"
    };
    let response;
    try {
      response = await this.fetchImpl(relayURL.href, request);
    } catch (error) {
      console.warn("CloudKit asset relay failed before receiving a response.", {
        assetHost: uploadHost,
        relayHost: relayURL.hostname,
        errorName: typeof error?.name === "string" ? error.name : "Error"
      });
      throw cloudKitError("Couldn’t upload the sharing snapshot to iCloud.", { serverErrorCode: "NETWORK_ERROR" }, { operation: "assets/transfer" });
    }
    let payload;
    try { payload = await response.json(); }
    catch {
      const rejected = !response.ok;
      throw cloudKitError(
        rejected ? "iCloud rejected the asset upload with an unreadable response." : "iCloud returned an unreadable upload response.",
        { serverErrorCode: rejected ? "ASSET_UPLOAD_REJECTED" : "INVALID_RESPONSE" },
        { operation: "assets/transfer", httpStatus: response.status },
      );
    }
    if (!response.ok || !payload || payload.serverErrorCode) throw cloudKitError("CloudKit asset upload failed", payload || {}, { operation: "assets/transfer", httpStatus: response.status });
    const asset = payload.singleFile || payload;
    if (!asset || typeof asset !== "object" || typeof asset.fileChecksum !== "string" || !asset.fileChecksum) {
      throw new Error("CloudKit asset upload did not confirm the file.");
    }
    return asset;
  }

  lookupRecord(recordName, desiredKeys, zoneID) {
    if (typeof recordName !== "string" || !recordName) throw new TypeError("Record name is required.");
    const payload = { records: [{ recordName }] };
    if (Array.isArray(desiredKeys)) payload.desiredKeys = desiredKeys;
    if (zoneID) payload.zoneID = zoneID;

    return this.#request("records/lookup", payload).then((response) => {
      const result = response.records && response.records[0];
      if (!result || result.serverErrorCode) throw cloudKitError("CloudKit record lookup failed", result || response);
      return result;
    });
  }

  deleteRecord(recordName, zoneID) {
    if (typeof recordName !== "string" || !recordName) throw new TypeError("Record name is required.");
    const gone = new Set(["NOT_FOUND", "RECORD_NOT_FOUND", "UNKNOWN_ITEM"]);
    const stale = new Set(["SERVER_RECORD_CHANGED", "CONFLICT", "RECORD_CHANGED"]);
    const remove = (recordChangeTag) => this.#request("records/modify", {
      operations: [{ operationType: recordChangeTag ? "delete" : "forceDelete", record: {
        recordName, ...(recordChangeTag ? { recordChangeTag } : {}),
      } }],
      ...(zoneID ? { zoneID } : {})
    }).then((payload) => {
      const result = payload.records && payload.records[0];
      if (result?.serverErrorCode && gone.has(result.serverErrorCode)) return { recordName, deleted: true };
      if (!result || result.serverErrorCode) throw cloudKitError("CloudKit record cleanup failed", result || payload);
      return result;
    });
    const current = () => this.lookupRecord(recordName, undefined, zoneID).then(record =>
      typeof record.recordChangeTag === "string" ? record.recordChangeTag : "");
    const once = () => current().then(remove);
    return once().catch(error => {
      if (gone.has(error?.code)) return { recordName, deleted: true };
      if (!stale.has(error?.code)) throw error;
      return once();
    });
  }

  request(operation, body, method = "POST") {
    if (typeof operation !== "string" || !/^[a-z]+(?:\/[a-z]+)+$/.test(operation)) throw new TypeError("A valid CloudKit operation is required.");
    if (method !== "GET" && method !== "POST") throw new TypeError("A valid CloudKit method is required.");
    return this.#request(operation, body, method);
  }

  #request(operation, body, method = "POST") {
    const request = () => this.#send(operation, body, method);
    const result = this.pending.then(request, request);
    this.pending = result.catch(() => undefined);
    return result;
  }

  async #send(operation, body, method = "POST") {
    const token = this.authTokenStore.getToken(this.containerIdentifier);
    if (typeof token !== "string" || !token) throw new Error("Sign in to CloudKit before running this request.");

    const url = new URL(`${CLOUDKIT_WEB_SERVICES}/${encodeURIComponent(this.containerIdentifier)}/${encodeURIComponent(this.environment)}/${this.databaseScope}/${operation}`);
    url.searchParams.set("ckAPIToken", this.apiToken);
    url.searchParams.set("ckWebAuthToken", token);

    let response;
    try {
      response = await this.fetchImpl(url.toString(), method === "GET" ? { method: "GET" } : {
        method: "POST",
        headers: { "Content-Type": "text/plain; charset=UTF-8" },
        body: JSON.stringify(body),
        ...(this.authorizeAssetRelay && operation === "assets/upload" ? { arborAssetAuthorization: true } : {}),
      });
    } catch (error) {
      // The server may have consumed the one-use token even if the response
      // was lost. Preserve it until Apple explicitly rejects it; the request
      // may have failed before leaving this browser.
      if (cloudKitRetryDelay(error) !== null) throw error;
      throw cloudKitError("CloudKit Web Services did not return a usable response", { serverErrorCode: "NETWORK_ERROR" }, { operation });
    }

    let payload;
    try {
      payload = await response.json();
    } catch {
      if (response?.status === 429) throw cloudKitError("iCloud is temporarily limiting requests.",
        { serverErrorCode: "THROTTLED", retryAfter: retryAfterHeader(response) }, { operation, httpStatus: 429 });
      // Keep the failure actionable without surfacing Apple response content,
      // request URLs, authentication tokens, or note data in the UI.
      throw cloudKitError("CloudKit Web Services returned an unreadable response", { serverErrorCode: "INVALID_RESPONSE" }, {
        operation,
        httpStatus: response && response.status
      });
    }

    const headerToken = rotatedWebAuthToken(response);
    const replacement = (typeof headerToken === "string" && headerToken)
      || (payload && payload.ckWebAuthToken);
    const retryDelay = responseRetryDelay(response, payload, 0);
    if (replacement || retryDelay === null) this.authTokenStore.putToken(this.containerIdentifier, replacement || null);
    const zoneAlreadyExists = operation === "zones/modify" && ["ZONE_ALREADY_EXISTS", "ALREADY_EXISTS", "EXISTS"].includes(safeErrorCode(payload));
    if ((!response.ok && !zoneAlreadyExists) || (payload.serverErrorCode && !zoneAlreadyExists)) {
      throw cloudKitError("CloudKit Web Services request failed", {
        ...payload,
        serverErrorCode: payload?.serverErrorCode ?? (response.status === 429 ? "THROTTLED" : undefined),
        retryAfter: retryDelay > 0 ? retryDelay / 1000 : payload?.retryAfter,
      }, { operation, httpStatus: response.status });
    }
    if (retryDelay !== null && !replacement) return payload;
    if (typeof replacement !== "string" || !replacement) {
      throw cloudKitError("CloudKit did not return a replacement authentication token", { serverErrorCode: "MISSING_AUTH_TOKEN" }, {
        operation,
        httpStatus: response.status
      });
    }
    return payload;
  }
}
