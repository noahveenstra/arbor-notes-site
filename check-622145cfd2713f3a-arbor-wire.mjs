import {ARBOR_STATE_MAX_BYTES,ARBOR_STATE_VERSION,normalizeArborState} from "./check-622145cfd2713f3a-arbor-state.js";
export const ARBOR_SYNC_ENVELOPE_FORMAT = "arbor-knowledge-state";
export const ARBOR_SYNC_ENVELOPE_VERSION = 1;
const encoder = new TextEncoder();
const stableJSON = value => JSON.stringify(value);
function noteIds(state) {
  return Array.from(new Set(state.redactedNoteIds || []));
}

function canonicalWithRedactions(state, redactedNoteIds) {
  return normalizeArborState({
    ...state,
    redactedNoteIds
  });
}

function mergeIdentified(left, right, label) {
  const merged = new Map(left.map(item => [item.id, item]));
  right.forEach(item => {
    const existing = merged.get(item.id);
    if (existing && stableJSON(existing) !== stableJSON(item)) {
      throw new Error(`Arbor sync found conflicting ${label} content for the same ID.`);
    }
    if (!existing) merged.set(item.id, item);
  });
  return Array.from(merged.values()).sort((a, b) => a.id.localeCompare(b.id));
}

function mergeCorrections(left, right) {
  const merged = new Map(left.map(item => [item.id, item]));
  right.forEach(item => {
    const existing = merged.get(item.id);
    if (!existing) {
      merged.set(item.id, item);
      return;
    }
    const existingBase = { ...existing };
    const incomingBase = { ...item };
    delete existingBase.undo;
    delete incomingBase.undo;
    if (stableJSON(existingBase) !== stableJSON(incomingBase)) {
      throw new Error("Arbor sync found conflicting correction content for the same ID.");
    }
    if (existing.undo.status === "undone" && item.undo.status === "undone" &&
        stableJSON(existing.undo.restore) !== stableJSON(item.undo.restore)) {
      throw new Error("Arbor sync found incompatible undo records for the same correction.");
    }
    if (existing.undo.status !== "undone" && item.undo.status === "undone") merged.set(item.id, item);
    else if (existing.undo.status === "undone" && item.undo.status === "undone" && item.undo.at < existing.undo.at) merged.set(item.id, item);
  });
  return Array.from(merged.values()).sort((a, b) => a.id.localeCompare(b.id));
}

/** Union stable user state while preserving conflicts instead of choosing a winner. */
export function mergeArborStates(leftInput, rightInput) {
  const left = normalizeArborState(leftInput);
  const right = normalizeArborState(rightInput);
  const redactedNoteIds = Array.from(new Set([...noteIds(left), ...noteIds(right)])).sort();
  const leftSafe = canonicalWithRedactions(left, redactedNoteIds);
  const rightSafe = canonicalWithRedactions(right, redactedNoteIds);
  const snapshots = mergeIdentified(leftSafe.snapshots, rightSafe.snapshots, "snapshot");
  return normalizeArborState({
    version: ARBOR_STATE_VERSION,
    definitions: {
      arbors: mergeIdentified(leftSafe.definitions.arbors, rightSafe.definitions.arbors, "Arbor definition"),
      themes: mergeIdentified(leftSafe.definitions.themes, rightSafe.definitions.themes, "theme definition")
    },
    corrections: mergeCorrections(leftSafe.corrections, rightSafe.corrections),
    snapshots,
    redactedNoteIds
  });
}

export function getSnapshotBranches(stateOrSnapshots) {
  const snapshots = Array.isArray(stateOrSnapshots) ? stateOrSnapshots : stateOrSnapshots && stateOrSnapshots.snapshots || [];
  const parentIds = new Set(snapshots.flatMap(snapshot => snapshot.parentSnapshotIds || []));
  return snapshots.filter(snapshot => !parentIds.has(snapshot.id))
    .slice()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export function encodeArborSyncPayload(stateInput, maxBytes = ARBOR_STATE_MAX_BYTES) {
  const state = normalizeArborState(stateInput);
  const serialized = stableJSON({ format: ARBOR_SYNC_ENVELOPE_FORMAT, version: ARBOR_SYNC_ENVELOPE_VERSION, state });
  if (encoder.encode(serialized).byteLength > maxBytes) throw new RangeError("The merged Arbor state is too large to sync. Keep the local copy and reduce its size before retrying.");
  return serialized;
}

export function decodeArborSyncPayload(serialized) {
  if (typeof serialized !== "string" || encoder.encode(serialized).byteLength > ARBOR_STATE_MAX_BYTES) {
    throw new TypeError("The CloudKit Arbor payload is missing or exceeds its recovery limit.");
  }
  let payload;
  try { payload = JSON.parse(serialized); }
  catch (_) { throw new TypeError("The CloudKit Arbor payload is corrupt; the local copy was preserved."); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
      Object.keys(payload).sort().join(",") !== "format,state,version" ||
      payload.format !== ARBOR_SYNC_ENVELOPE_FORMAT || payload.version !== ARBOR_SYNC_ENVELOPE_VERSION) {
    throw new TypeError("The CloudKit Arbor payload uses an unsupported format; the local copy was preserved.");
  }
  return normalizeArborState(payload.state);
}

