// Opt-in, in-memory CloudKit request trace. Nothing here is stored as a
// product record or sent anywhere. Callers must pass only operation metadata:
// never note text, record names, account ids, tokens, or URLs.

const families = Object.freeze([
  "legacy-delta",
  "rich-delta",
  "open-note",
  "storage-private",
  "storage-shared",
  "settings-identity",
  "history-repair",
  "attachments",
  "save-filing",
  "other",
]);

const knownZones = new Set([
  "ArborNotes",
  "ArborRichDocuments-v1",
  "ArborAttachmentOriginals-v1",
  "ArborCollaborativeNotes-v1",
  "ArborSharedPlacementsV1",
  "ArborManualNoteOrderV1",
  "ArborFilingPreferencesV1",
  "ArborFilingProvenanceV1",
  "ArborNoteVersionsV1",
  "ArborMetadataV1",
  "ArborNoteViews-v1",
  "com.apple.coredata.cloudkit.zone",
]);

const settingsZones = new Set([
  "ArborSharedPlacementsV1",
  "ArborManualNoteOrderV1",
  "ArborFilingPreferencesV1",
  "ArborMetadataV1",
]);

const attachmentZones = new Set([
  "ArborAttachmentOriginals-v1",
  "ArborNoteViews-v1",
]);

function familyName(value) {
  return families.includes(value) ? value : "other";
}

function operationOf(pathname) {
  const parts = String(pathname || "").split("/").filter(Boolean);
  const database = parts.indexOf("database");
  if (database < 0 || parts.length < database + 5) return { scope: "", operation: "" };
  const scope = parts[database + 4] || "";
  const operation = parts.slice(database + 5).join("/");
  return {
    scope: scope === "private" || scope === "shared" || scope === "public" ? scope : "",
    operation,
  };
}

function zoneName(body) {
  const name = body?.zoneID?.zoneName
    || body?.zones?.[0]?.zoneID?.zoneName
    || body?.operations?.[0]?.record?.zoneID?.zoneName
    || body?.operations?.[0]?.zone?.zoneID?.zoneName
    || "";
  return knownZones.has(name) ? name : "";
}

function storageScan(body) {
  const keys = Array.isArray(body?.desiredKeys) ? body.desiredKeys : [];
  return Array.isArray(body?.desiredRecordTypes) && keys.some(key => key === "asset" || key === "body" || key === "bodyAsset");
}

function lookupCount(body) {
  if (Array.isArray(body?.records)) return body.records.length;
  if (Array.isArray(body?.names)) return body.names.length;
  return 0;
}

export function classifyCloudKitRequest({ pathname = "", body = null } = {}) {
  const { scope, operation } = operationOf(pathname);
  const zone = zoneName(body);
  const storage = storageScan(body);
  let family = "other";
  if (operation === "changes/zone" && storage) family = scope === "shared" ? "storage-shared" : "storage-private";
  else if (operation === "zones/list") family = scope === "shared" ? "storage-shared" : "storage-private";
  else if (operation === "changes/zone" && (zone === "ArborNotes" || zone === "com.apple.coredata.cloudkit.zone")) family = "legacy-delta";
  else if (operation === "changes/zone" && zone === "ArborRichDocuments-v1") family = "rich-delta";
  else if (operation === "changes/zone" && zone === "ArborCollaborativeNotes-v1" && !storage) family = "attachments";
  else if (operation === "changes/zone" && attachmentZones.has(zone)) family = "attachments";
  else if (operation === "records/lookup" && zone === "ArborNoteVersionsV1") family = "history-repair";
  else if (operation === "records/lookup" && (settingsZones.has(zone) || zone === "ArborFilingProvenanceV1")) family = "settings-identity";
  else if (operation === "records/lookup" && attachmentZones.has(zone)) family = "attachments";
  else if (operation === "records/lookup" && (zone === "ArborNotes" || zone === "ArborRichDocuments-v1" || zone === "com.apple.coredata.cloudkit.zone") && lookupCount(body) <= 1) family = "open-note";
  else if (operation === "records/lookup") family = "settings-identity";
  else if ((operation === "records/modify" || operation === "records/save") && zone === "ArborNoteVersionsV1") family = "history-repair";
  else if ((operation === "records/modify" || operation === "records/save") && attachmentZones.has(zone)) family = "attachments";
  else if (operation === "records/modify" || operation === "records/save" || operation === "assets/upload") {
    family = attachmentZones.has(zone) || operation === "assets/upload" ? "attachments" : "save-filing";
  } else if (operation.startsWith("users/") || operation === "zones/modify") family = "settings-identity";
  return {
    family: familyName(family),
    scope: scope === "shared" ? "shared" : scope === "private" ? "private" : "other",
    operation: operation || "unknown",
  };
}

export function httpCategory(status) {
  if (!Number.isInteger(status)) return "network";
  if (status === 429) return "429";
  if (status === 503) return "503";
  if (status >= 200 && status < 300) return "2xx";
  if (status >= 500) return "5xx";
  if (status >= 400) return "4xx";
  return "other";
}

const throttleCodes = new Set(["THROTTLED", "REQUEST_RATE_LIMITED", "TRY_AGAIN_LATER", "ZONE_BUSY", "QUOTA_EXCEEDED"]);

export function cloudKitCategory(code) {
  if (!code) return "none";
  if (throttleCodes.has(code)) return code === "QUOTA_EXCEEDED" ? "quota" : "throttled";
  if (code === "SERVER_RECORD_CHANGED" || code === "CONFLICT") return "conflict";
  if (code === "AUTHENTICATION_REQUIRED" || code === "NOT_AUTHENTICATED" || code === "ACCESS_DENIED") return "auth";
  return "other";
}

function emptyCounts() {
  return { start: 0, success: 0, throttle: 0, retry: 0, error: 0, timer: 0, cycle: 0 };
}

function bump(target, family, field) {
  const row = target[family] || (target[family] = emptyCounts());
  row[field] += 1;
}

export function createRequestCounter({ build = "unknown", now = Date.now, steadyAfterMs = 60_000 } = {}) {
  if (typeof build !== "string" || !build) throw new TypeError("A build version is required.");
  let enabled = false;
  let enabledAt = 0;
  let steadyAt = 0;
  let previousThrottleAt = new Map();
  const events = [];

  function phaseAt(time) {
    const steady = steadyAt || (enabledAt && time >= enabledAt + steadyAfterMs ? enabledAt + steadyAfterMs : Infinity);
    return time >= steady ? "steady" : "startup";
  }

  function record(entry) {
    if (!enabled) return;
    const time = now();
    const family = familyName(entry.family);
    const kind = entry.kind === "timer" || entry.kind === "cycle" ? entry.kind : "network";
    const outcome = ["start", "success", "throttle", "retry", "error"].includes(entry.outcome) ? entry.outcome : "error";
    let retryMs = null;
    if (kind === "network" && (outcome === "retry" || outcome === "start") && previousThrottleAt.has(family)) {
      retryMs = Math.max(0, time - previousThrottleAt.get(family));
    }
    if (kind === "network" && outcome === "throttle") previousThrottleAt.set(family, time);
    if (kind === "network" && outcome === "success") previousThrottleAt.delete(family);
    events.push({
      at: time,
      kind,
      family,
      outcome: kind === "network" ? outcome : kind,
      phase: phaseAt(time),
      http: kind === "network" ? (entry.http || "none") : "none",
      ck: kind === "network" ? (entry.ck || "none") : "none",
      retryMs,
      operation: typeof entry.operation === "string" ? entry.operation.slice(0, 80) : "",
    });
    if (events.length > 5000) events.splice(0, events.length - 5000);
  }

  function summarize(rows) {
    const counts = {};
    const http = {};
    const ck = {};
    const retries = [];
    let timers = 0;
    let cycles = 0;
    let network = 0;
    for (const row of rows) {
      if (row.kind === "timer") { timers += 1; bump(counts, row.family, "timer"); continue; }
      if (row.kind === "cycle") { cycles += 1; bump(counts, row.family, "cycle"); continue; }
      network += 1;
      bump(counts, row.family, row.outcome === "start" ? "start" : row.outcome);
      const httpKey = row.family + " " + row.http;
      http[httpKey] = (http[httpKey] || 0) + (row.outcome === "start" ? 0 : 1);
      if (row.outcome !== "start") {
        const ckKey = row.family + " " + row.ck;
        ck[ckKey] = (ck[ckKey] || 0) + 1;
      }
      if (row.retryMs != null && row.outcome === "start") retries.push({ family: row.family, retryMs: row.retryMs });
    }
    return { network, timers, cycles, counts, http, ck, retries };
  }

  return {
    get enabled() { return enabled; },
    enable() {
      if (enabled) return;
      enabled = true;
      enabledAt = now();
      steadyAt = 0;
      previousThrottleAt = new Map();
      events.length = 0;
    },
    disable() { enabled = false; },
    markSteady() { if (enabled && !steadyAt) steadyAt = now(); },
    record,
    noteTimer(family) { record({ kind: "timer", family, outcome: "start" }); },
    noteCycle(family) { record({ kind: "cycle", family, outcome: "start" }); },
    summary(windowMs = 600_000) {
      const time = now();
      const span = Number.isFinite(windowMs) && windowMs > 0 ? windowMs : 600_000;
      const start = time - span;
      const windowRows = events.filter(row => row.at >= start && row.at <= time);
      const startup = windowRows.filter(row => row.phase === "startup");
      const steady = windowRows.filter(row => row.phase === "steady");
      return {
        build,
        localOnly: true,
        persisted: false,
        transmitted: false,
        omitted: ["note contents", "record names", "account ids", "tokens", "urls"],
        enabledAt: enabled ? enabledAt : null,
        steadyAt: steadyAt || null,
        generatedAt: time,
        windowMs: span,
        windowStart: start,
        startup: summarize(startup),
        steady: summarize(steady),
        all: summarize(windowRows),
      };
    },
  };
}

export function installRequestCounter(counter, target = globalThis) {
  const sink = {
    record(event) { counter.record(event); },
    noteTimer(family) { counter.noteTimer(family); },
    noteCycle(family) { counter.noteCycle(family); },
  };
  Object.defineProperty(target, "__arborRequestTrace", { configurable: true, writable: true, value: sink });
  return sink;
}

export function traceNetwork(event, target = globalThis) {
  target.__arborRequestTrace?.record?.(event);
}

export function traceTimer(family, target = globalThis) {
  target.__arborRequestTrace?.noteTimer?.(family);
}

export function traceCycle(family, target = globalThis) {
  target.__arborRequestTrace?.noteCycle?.(family);
}

export { families as requestFamilies };
