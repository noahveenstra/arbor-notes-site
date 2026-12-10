import { withCloudKitReason } from "./cloudkit-encrypted-web-services.mjs";
import { versionOriginals } from "./attachments/references.mjs";

export const NOTE_VERSION_DATABASE = "arbor-web-note-versions";
const MAX_VERSIONS = 40;
const ZONE = { zoneName: "ArborNoteVersionsV1" };
const RECORD_TYPE = "ArborMetadataState";
const FIELD = "payloadJSON";
const PART_LENGTH = 96 * 1024;
const MAX_PARTS = 8;
const MAX_DECODED_BYTES = 32 * 1024 * 1024;
const SIZE_ERROR = "This note’s history is too large to sync. Its versions are available here.";
const encoder = new TextEncoder();

export function sameVersionDocument(left, right) {
  return left?.title === right?.title && left?.body === right?.body && left?.format === right?.format;
}

function normalizeVersion(row) {
  if (!row || typeof row.id !== "string" || !row.id || row.id.length > 80 ||
      (row.format !== undefined && row.format !== "arbor.rich-text") || typeof row.title !== "string" || typeof row.body !== "string" ||
      !Number.isFinite(row.editedAt) || Math.abs(row.editedAt) > 8.64e15 || !["original", "edit", "restore"].includes(row.kind)) {
    throw new TypeError("The note version format is invalid.");
  }
  return {
    id: row.id, title: row.title, body: row.body, ...(row.format && { format: row.format }), editedAt: row.editedAt,
    kind: row.kind, author: String(row.author || "").slice(0, 80)
  };
}

export function mergeNoteVersions(...lists) {
  const rows = new Map();
  for (const entry of lists.flat()) {
    const row = normalizeVersion(entry);
    const known = rows.get(row.id);
    if (known && JSON.stringify(known) !== JSON.stringify(row)) throw new Error("Two versions share the same identity.");
    rows.set(row.id, row);
  }
  const sorted = [...rows.values()].sort((a, b) => b.editedAt - a.editedAt || b.id.localeCompare(a.id));
  const originals = [];
  return sorted.filter(row => {
    if (row.kind !== "original") return true;
    if (sorted.some(other => other.kind === "edit" && other.editedAt <= row.editedAt && sameVersionDocument(other, row)) ||
        originals.some(other => sameVersionDocument(other, row))) return false;
    originals.push(row);
    return true;
  }).slice(0, MAX_VERSIONS);
}

export function captureNoteVersion(rows, version, original) {
  if (sameVersionDocument(rows[0] || original, version)) return rows;
  return mergeNoteVersions(rows, rows.length || !original ? [version] : [original, version]);
}

function openDatabase(indexedDB) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NOTE_VERSION_DATABASE, 1);
    request.onupgradeneeded = () => {
      const notes = request.result.createObjectStore("notes", { keyPath: ["scope", "noteId"] });
      notes.createIndex("pending", "pendingScope");
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      request.onsuccess = () => request.result.close();
      reject(new Error("The browser is clearing note versions."));
    };
  });
}

export function createNoteVersionStore({ scope, isCurrent, indexedDB, memoryOnly = false }) {
  const memory = new Map();
  function transact(write, run) {
    if (!isCurrent()) return Promise.reject(new Error("The note history account changed."));
    return openDatabase(indexedDB).then(database => {
      return new Promise((resolve, reject) => {
        if (!isCurrent()) { reject(new Error("The note history account changed.")); return; }
        const transaction = database.transaction("notes", write ? "readwrite" : "readonly");
        const store = transaction.objectStore("notes");
        let result;
        transaction.oncomplete = () => resolve(result);
        transaction.onabort = () => reject(transaction.error || new Error("Note history could not be saved here."));
        run(store, value => { result = value; }, () => transaction.abort());
      }).finally(() => database.close());
    });
  }

  function note(noteId, change) {
    const empty = { scope, noteId, rows: [] };
    if (memoryOnly) {
      const previous = memory.get(noteId) || empty;
      const next = change && !previous.deleted ? change(previous) : previous;
      if (change) memory.set(noteId, next);
      return Promise.resolve(next);
    }
    return transact(Boolean(change), (store, result, abort) => {
      const request = store.get([scope, noteId]);
      request.onsuccess = () => {
        if (!isCurrent()) { abort(); return; }
        try {
          const previous = request.result || empty;
          const next = change && !previous.deleted ? change(previous) : previous;
          if (next !== previous) store.put(next);
          result(next);
        } catch (_) { abort(); }
      };
    });
  }

  return {
    read: noteId => note(noteId),
    readMany: noteIds => {
      const ids = [...new Set(noteIds)];
      if (ids.some(id => typeof id !== "string" || !id)) return Promise.reject(new TypeError("Note identities are required."));
      if (memoryOnly) return Promise.resolve(new Map(ids.map(id => [id, memory.get(id) || { scope, noteId: id, rows: [] }])));
      return transact(false, (store, result, abort) => {
        const entries = new Map();
        let remaining = ids.length;
        if (!remaining) { result(entries); return; }
        for (const id of ids) {
          const request = store.get([scope, id]);
          request.onsuccess = () => {
            if (!isCurrent()) { abort(); return; }
            entries.set(id, request.result || { scope, noteId: id, rows: [] });
            remaining -= 1;
            if (!remaining) result(entries);
          };
          request.onerror = abort;
        }
      });
    },
    forgetDeleted: noteId => note(noteId, () => ({ scope, noteId, rows: [], deleted: true })),
    acknowledged: entry => acknowledgedRows(entry.rows, entry.draftRevisions),
    stageOriginal: (noteId, original) => note(noteId, entry => entry.rows.length || entry.baseline ? entry :
      { ...entry, baseline: normalizeVersion(original) }),
    capture: (noteId, version, original, draftRevision) => note(noteId, entry => {
      const { baseline, ...history } = entry;
      const rows = captureNoteVersion(entry.rows, version, original || baseline);
      if (rows === entry.rows) return entry;
      const draftRevisions = { ...entry.draftRevisions };
      if (draftRevision) draftRevisions[version.id] = draftRevision;
      return { ...history, rows, draftRevisions: retainDraftRevisions(draftRevisions, rows), pendingScope: scope };
    }),
    discard: (noteId, revision) => note(noteId, entry => {
      if (!revision) return entry;
      const rows = entry.rows.filter(row => !isDiscardedRevision(entry.draftRevisions?.[row.id], revision));
      if (rows.length === entry.rows.length) return entry;
      return { ...entry, rows, draftRevisions: retainDraftRevisions(entry.draftRevisions, rows),
        pendingScope: rows.length ? entry.pendingScope : undefined };
    }),
    keep: (noteId, revision, through = false) => note(noteId, entry => {
      const draftRevisions = { ...entry.draftRevisions };
      let changed = false;
      for (const id of Object.keys(draftRevisions)) {
        if (draftRevisions[id] === revision || (through && isDiscardedRevision(draftRevisions[id], revision))) {
          delete draftRevisions[id];
          changed = true;
        }
      }
      return changed ? { ...entry, draftRevisions, pendingScope: scope } : entry;
    }),
    confirm: (noteId, cloudRows) => note(noteId, entry => {
      const rows = mergeNoteVersions(entry.rows, cloudRows);
      const confirmed = new Set(cloudRows.map(row => row.id));
      const draftRevisions = retainDraftRevisions(entry.draftRevisions, rows.filter(row => !confirmed.has(row.id)));
      const pending = JSON.stringify(acknowledgedRows(rows, draftRevisions)) !== JSON.stringify(cloudRows);
      return { ...entry, rows, draftRevisions, pendingScope: pending ? scope : undefined };
    }),
    pending: () => memoryOnly ? Promise.resolve([]) : transact(false, (store, result) => {
      const request = store.index("pending").getAllKeys(scope);
      request.onsuccess = () => result(request.result.map(key => key[1]));
    })
  };
}

function acknowledgedRows(rows, revisions) {
  return rows.filter(row => typeof revisions?.[row.id] !== "string");
}

function retainDraftRevisions(revisions, rows) {
  return Object.fromEntries(rows.filter(row => typeof revisions?.[row.id] === "string").map(row => [row.id, revisions[row.id]]));
}

function isDiscardedRevision(candidate, rejected) {
  if (!candidate) return false;
  if (candidate === rejected) return true;
  // A single writer replaces its pending journal entry on every edit. Older
  // unacknowledged snapshots from that writer belong to the same losing draft.
  const left = /^(.+):(\d+)$/.exec(candidate);
  const right = /^(.+):(\d+)$/.exec(rejected);
  return Boolean(left && right && left[1] === right[1] && Number(left[2]) < Number(right[2]));
}

async function digest(value) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function encodeRows(rows) {
  const json = JSON.stringify(rows);
  const source = new Blob([json]);
  if (source.size > MAX_DECODED_BYTES) throw new RangeError(SIZE_ERROR);
  if (typeof CompressionStream !== "function") return { encoding: "json", data: json };
  const gzip = source.stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(gzip).arrayBuffer());
  let binary = "";
  for (let start = 0; start < bytes.length; start += 8192) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 8192));
  }
  return { encoding: "gzip", data: btoa(binary) };
}

async function decodeRows(encoding, data) {
  if (encoding === "json") return mergeNoteVersions(JSON.parse(data));
  if (encoding !== "gzip" || typeof DecompressionStream !== "function") throw new Error("This browser could not read the note version format.");
  const bytes = Uint8Array.from(atob(data), byte => byte.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader();
  const textDecoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let json = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_DECODED_BYTES) throw new RangeError(SIZE_ERROR);
      json += textDecoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return mergeNoteVersions(JSON.parse(json + textDecoder.decode()));
}

function recordValue(record, name) {
  const value = record?.fields?.[FIELD]?.value;
  if (record?.recordName !== name || record.recordType !== RECORD_TYPE || !record.recordChangeTag || typeof value !== "string") {
    throw new Error("iCloud returned an incomplete note version.");
  }
  return value;
}

function writeOperation(name, value, existing) {
  return {
    operationType: existing ? "update" : "create",
    record: {
      recordName: name, recordType: RECORD_TYPE,
      ...(existing ? { recordChangeTag: existing.recordChangeTag } : {}),
      fields: { [FIELD]: { type: "STRING", value, isEncrypted: true } }
    }
  };
}

function conflicting(error) {
  return ["SERVER_RECORD_CHANGED", "RECORD_CHANGED", "CONFLICT", "EXISTS", "RECORD_ALREADY_EXISTS", "DUPLICATE_RECORD"].includes(error?.code);
}

export function createNoteVersionSync(client, isCurrent, retainOriginals) {
  let ready;
  function requireCurrent() {
    if (!isCurrent()) throw new Error("The note history account changed.");
  }
  async function read(name) {
    requireCurrent();
    let manifest;
    try { manifest = await client.lookupRecord(name, [FIELD], ZONE); }
    catch (error) {
      if (["UNKNOWN_ITEM", "RECORD_NOT_FOUND", "NOT_FOUND"].includes(error?.code)) return { rows: [], parts: [] };
      throw error;
    }
    requireCurrent();
    const payload = JSON.parse(recordValue(manifest, name));
    if (payload?.format === "arbor-note-versions-deleted" && payload.version === 1 && Object.keys(payload).length === 2) {
      return { rows: [], removed: true };
    }
    if (payload.format !== "arbor-note-versions" || payload.version !== 1 ||
        !Number.isInteger(payload.count) || payload.count < 1 || payload.count > MAX_PARTS) {
      throw new Error("iCloud has an unsupported note version format.");
    }
    const names = Array.from({ length: payload.count }, (_, index) => name + "-" + index);
    const response = await client.lookupRecords(names, ZONE, [FIELD]);
    requireCurrent();
    const parts = names.map(part => response.records?.find(row => row.recordName === part));
    const data = parts.map((part, index) => {
      const value = recordValue(part, names[index]);
      if (encoder.encode(value).byteLength > PART_LENGTH) throw new RangeError(SIZE_ERROR);
      return value;
    }).join("");
    if (await digest(data) !== payload.digest) {
      // A second browser can replace the parts between these two reads.
      throw Object.assign(new Error("The iCloud note history changed during this read."), { code: "SERVER_RECORD_CHANGED" });
    }
    const rows = await decodeRows(payload.encoding, data);
    if (payload.retainedOriginals !== undefined && JSON.stringify(payload.retainedOriginals) !== JSON.stringify(versionOriginals(rows))) {
      throw new Error("The attachment inventory does not match the saved versions.");
    }
    return { manifest, parts, rows, retainedOriginals: payload.retainedOriginals };
  }

  const sync = async function sync(scopeId, noteId, rows) {
    requireCurrent();
    ready ||= client.ensureRecordZone(ZONE).catch(error => { ready = null; throw error; });
    await ready;
    const name = "History-" + await digest(JSON.stringify([scopeId, noteId]));
    for (let attempt = 0; attempt < 4; attempt += 1) {
      requireCurrent();
      try {
        const remote = await read(name);
        if (remote.removed) return null;
        const merged = mergeNoteVersions(remote.rows, rows);
        const retainedOriginals = versionOriginals(merged);
        if (JSON.stringify(merged) === JSON.stringify(remote.rows) && (!retainedOriginals.length || remote.retainedOriginals)) return remote.rows;
        if (retainedOriginals.length) {
          const previous = new Set(remote.retainedOriginals || []);
          const added = retainedOriginals.filter(id => !previous.has(id));
          if (added.length) {
            if (!retainOriginals) throw new Error("This browser cannot sync history containing new attachment originals.");
            await retainOriginals(noteId, added);
            requireCurrent();
          }
        }
        const { encoding, data } = await encodeRows(merged);
        const pieces = data.match(new RegExp(encoding === "gzip" ? `.{1,${PART_LENGTH}}` : `[\\s\\S]{1,${PART_LENGTH / 4}}`, "gu"));
        if (pieces.length > MAX_PARTS) throw new RangeError(SIZE_ERROR);
        const envelope = JSON.stringify({ format: "arbor-note-versions", version: 1, encoding, count: pieces.length, digest: await digest(data),
          ...(retainedOriginals.length && { retainedOriginals }) });
        const operations = [writeOperation(name, envelope, remote.manifest)];
        pieces.forEach((piece, index) => operations.push(writeOperation(name + "-" + index, piece, remote.parts[index])));
        for (const part of remote.parts.slice(pieces.length)) {
          operations.push({ operationType: "delete", record: { recordName: part.recordName, recordChangeTag: part.recordChangeTag } });
        }
        requireCurrent();
        const response = await client.modifyRecords(operations, ZONE, true);
        requireCurrent();
        const error = response.records?.find(record => record.serverErrorCode);
        if (error) throw Object.assign(new Error(withCloudKitReason("iCloud could not save this note’s history (" + error.serverErrorCode + ").", error)), {
          code: error.serverErrorCode, reason: error.reason,
        });
        const confirmed = operations.every(({ operationType, record }) => {
          const saved = response.records?.find(item => item.recordName === record.recordName);
          if (operationType === "delete") return saved?.deleted === true;
          try { return recordValue(saved, record.recordName) === record.fields[FIELD].value; }
          catch (_) { return false; }
        });
        if (confirmed) return merged;
        const lookup = await read(name);
        if (lookup.removed) return null;
        if (JSON.stringify(lookup.rows) === JSON.stringify(merged)) return merged;
        throw new Error("iCloud has not confirmed this note’s history.");
      } catch (error) {
        if (!conflicting(error) || attempt === 3) throw error;
      }
    }
  };
  // A Settings preflight can identify notes with existing history using only
  // manifest lookups. It never creates the history zone or changes a record.
  sync.readExistingMany = async function readExistingMany(scopeId, noteIds) {
    requireCurrent();
    const ids = [...new Set(noteIds)];
    if (ids.some(id => typeof id !== "string" || !id)) throw new TypeError("Note identities are required.");
    const names = await Promise.all(ids.map(async noteId => ["History-" + await digest(JSON.stringify([scopeId, noteId])), noteId]));
    const found = new Set();
    for (let offset = 0; offset < names.length; offset += 200) {
      requireCurrent();
      let response;
      try { response = await client.lookupRecords(names.slice(offset, offset + 200).map(([name]) => name), ZONE, [FIELD]); }
      catch (error) {
        requireCurrent();
        if (error?.code === "ZONE_NOT_FOUND") return found;
        throw error;
      }
      requireCurrent();
      const wanted = new Map(names.slice(offset, offset + 200));
      for (const row of response.records || []) {
        if (!row || row.deleted || row.serverErrorCode && ["UNKNOWN_ITEM", "NOT_FOUND", "RECORD_NOT_FOUND"].includes(row.serverErrorCode)) continue;
        const noteId = wanted.get(row.recordName);
        if (!noteId) continue;
        const payload = JSON.parse(recordValue(row, row.recordName));
        if (payload?.format === "arbor-note-versions-deleted" && payload.version === 1 && Object.keys(payload).length === 2) continue;
        if (payload?.format !== "arbor-note-versions" || payload.version !== 1 ||
            !Number.isInteger(payload.count) || payload.count < 1 || payload.count > MAX_PARTS ||
            typeof payload.digest !== "string" || !/^[a-f0-9]{64}$/iu.test(payload.digest)) {
          throw new Error("iCloud has an unsupported note version format.");
        }
        found.add(noteId);
      }
    }
    return found;
  };
  return sync;
}
