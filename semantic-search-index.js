import { enrich, RECIPE } from "./intelligence-wire.mjs";
import { LOCAL_MODEL_ID, MODEL_REVISION, loadWordPieceVocab, countWordPieces } from "./recall-tokenizer.mjs";
import {encodeRecallViews,recallWorkerRequest,releaseRecallWorker} from "./recall-views.mjs";
import { organizationFingerprint } from "./organization-features.mjs";
import { knownFilingImport } from "./filing-eligibility.mjs";
import { describeNote, descriptorText, passageInput, PROJECTION_VERSION } from "./note-intelligence.mjs";
import { SEMANTIC_VECTOR_DATABASE } from "./account-cache.js?v=arb-178-beta";
import { createPassageAnchor } from "./passage-anchor.js?v=arb-161-verify-1";
import { RECALL_RANKING, rankRecallPassages, rankSourcePassages, recallQueryCues } from "./recall-ranking.mjs?v=arb-158-hybrid-ranking";

export const MODEL_ID = "Xenova/gte-small";
export { LOCAL_MODEL_ID, MODEL_REVISION, recallTokenizer } from "./recall-tokenizer.mjs";
export const CHUNKER_VERSION = "sentence-list-32w-stride26-max32-even-editor-body-v3";
export const QUERY_PREFIX = "";
export const EMBEDDING_DIMENSION = 384;
export const TOKENIZER_REVISION = MODEL_REVISION;
export const PREPROCESSING_VERSION = "gte-passage-no-prefix-mean-l2-v1";
// GTE Small truncates a sequence at 512 tokens, including [CLS] and [SEP].
export const WHOLE_NOTE_TOKEN_LIMIT = 512;
export const WHOLE_NOTE_CONTENT_TOKENS = WHOLE_NOTE_TOKEN_LIMIT - 2;
export const MODEL_CACHE_KEY = MODEL_ID + "@" + MODEL_REVISION + "#tokenizer-" + TOKENIZER_REVISION + "#" + CHUNKER_VERSION + "#" + PREPROCESSING_VERSION + "#dim" + EMBEDDING_DIMENSION + "#whole-note-" + WHOLE_NOTE_TOKEN_LIMIT + "#index-v3";
export const MAX_INDEX_BATCH_NOTES = 4;
export const MAX_INDEX_BATCH_PASSAGES = 64;
// Same name that account-cache.js deletes on sign-out and Apple ID change.
const DATABASE_NAME = SEMANTIC_VECTOR_DATABASE;
const STORE_NAME = "note-vectors";
const BODY_CHARACTER_LIMIT = 30000;
const memoryVectors = new Map();
let evidenceEpoch = 0, evidenceSnapshot = new Map(), evidenceReady;

let databasePromise;
const activePrefixes = new Map();
const activePreparations = new Map();
let generation = 0;
let prunedCorpusSignature = "";
let lastCacheStats = { vector_cache_hits: 0, note_vectors_embedded: 0, vector_cache_writes: 0 };
const accountInvalidationChannel = typeof document !== "undefined" && typeof BroadcastChannel === "function"
  ? new BroadcastChannel("arbor-semantic-index-invalidation-v1")
  : null;
if (accountInvalidationChannel) accountInvalidationChannel.addEventListener("message", function (event) {
  if (!event.data || event.data.type !== "account-cache-reset") return;
  generation += 1;
  releaseSemanticMemory();
  globalThis.dispatchEvent(new Event("arbor:semantic-index-reset"));
});

// Called before the vector database is deleted (sign-out, Apple ID change).
// Drops in-memory vectors, closes the connection, and makes any search that
// was prepared earlier skip its cache write so it cannot recreate the data.
export async function resetSemanticIndex(options) {
  generation += 1;
  if (options && options.broadcast && accountInvalidationChannel) {
    accountInvalidationChannel.postMessage({ type: "account-cache-reset" });
  }
  await releaseSemanticMemory();
}

// Keep the IndexedDB vectors for warm future searches, but drop the in-memory
// copy and connection after the worker has been idle. This releases the
// per-note float arrays without requiring the user to download or re-embed.
export async function releaseSemanticMemory() {
  releaseRecallWorker();
  evidenceSnapshot.clear();
  evidenceReady = null;
  evidenceEpoch++;
  memoryVectors.clear();
  activePrefixes.clear();
  activePreparations.clear();
  prunedCorpusSignature = "";
  lastCacheStats = { vector_cache_hits: 0, note_vectors_embedded: 0, vector_cache_writes: 0 };
  const opening = databasePromise;
  databasePromise = undefined;
  if (!opening) return;
  try {
    const database = await opening;
    if (database) database.close();
  } catch (_) {}
}

export function getCacheStats() {
  return Object.assign({}, lastCacheStats);
}

function openDatabase() {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise(function (resolve) {
    if (!globalThis.indexedDB) { resolve(null); return; }
    const request = globalThis.indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = function () {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME, { keyPath: "key" });
    };
    request.onsuccess = function () {
      const database = request.result;
      database.onversionchange = function () { database.close(); };
      resolve(database);
    };
    request.onerror = function () { resolve(null); };
    request.onblocked = function () { resolve(null); };
  });
  return databasePromise;
}

function transactionResult(transaction) {
  return new Promise(function (resolve, reject) {
    transaction.oncomplete = function () { resolve(); };
    transaction.onerror = function () { reject(transaction.error || new Error("IndexedDB transaction failed")); };
    transaction.onabort = function () { reject(transaction.error || new Error("IndexedDB transaction was aborted")); };
  });
}

async function fingerprint(text) {
  const bytes = new TextEncoder().encode(text);
  if (globalThis.crypto && globalThis.crypto.subtle) {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest)).map(function (value) { return value.toString(16).padStart(2, "0"); }).join("");
  }
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return text.length + "-" + (hash >>> 0).toString(16);
}

function readRequest(request) {
  return new Promise(function (resolve) {
    request.onsuccess = function () { resolve(request.result || null); };
    request.onerror = function () { resolve(null); };
  });
}

function validVector(vector) {
  return Array.isArray(vector) && vector.length === EMBEDDING_DIMENSION;
}

function usableVectorRecord(record) {
  return Boolean(record && record.status === "indexed" && record.modelCacheKey === MODEL_CACHE_KEY &&
    Array.isArray(record.vectors) && Array.isArray(record.passages) && validVector(record.wholeNoteVector) &&
    record.vectors.length === record.passages.length && (record.vectors.length || record.artifacts) &&
    record.vectors.every(validVector));
}

// Only exact model-input hashes in the current account's active recipe.
export function currentFilingVectors(accountScope, hashes) {
  const prefix = activePrefixes.get(accountScope), found = new Map();
  if (!prefix) return found;
  const wanted = new Set(hashes);
  for (const [key,record] of memoryVectors) {
    if (!key.startsWith(prefix) || !usableVectorRecord(record)) continue;
    record.inputHashes?.forEach((hash,i)=>{
      if (wanted.has(hash)) found.set(hash,i===0 ? record.wholeNoteVector : record.vectors[i-1]);
    });
  }
  return found;
}

export function currentNoteArtifacts(accountScope, noteId, revision) {
  const prefix = activePrefixes.get(accountScope);
  const record = prefix && memoryVectors.get(prefix + noteId);
  return record && revision && record.sourceRevision === revision ? record.artifacts : null;
}

function validVectorRecord(record, document) {
  if (!usableVectorRecord(record) || (record.recipe || "") !== (document.recipe || "")) return false;
  if (document.requireViews && !record.recallViews && !(record.recallRetryAfter > Date.now())) return false;
  if (document.sourceRevision) return record.sourceRevision === document.sourceRevision;
  return Boolean(document.signature && record.signature === document.signature);
}

function rememberReusableInputs(document, record) {
  if (usableVectorRecord(record) && record.key === document.key &&
      Array.isArray(record.inputHashes) && record.inputHashes.length === record.vectors.length + 1) {
    document.previousVectors = record;
    document.previousViews = record.recallViews;
  }
}

function validSkipRecord(record, document) {
  if (!record || record.status !== "skipped" || record.modelCacheKey !== MODEL_CACHE_KEY) return false;
  if (document.sourceRevision) return record.sourceRevision === document.sourceRevision;
  return Boolean(document.signature && record.signature === document.signature);
}

async function readVectors(documents, database, current) {
  const vectors = new Map();
  const ranges = new Map();
  const artifacts = new Map();
  const wholeNoteVectors = new Map();
  const missing = [];
  const skipped = [];
  const result = { vectors, ranges, artifacts, wholeNoteVectors, missing, skipped };
  const unread = [];
  documents.forEach(function (document) {
    const memory = memoryVectors.get(document.key);
    if (validVectorRecord(memory, document)) {
      vectors.set(document.note.id, memory.vectors);
      ranges.set(document.note.id, memory.passages);
      artifacts.set(document.note.id, memory.artifacts);
      wholeNoteVectors.set(document.note.id, memory.wholeNoteVector);
    } else if (validSkipRecord(memory, document)) skipped.push(memory);
    else {
      rememberReusableInputs(document, memory);
      unread.push(document);
    }
  });

  if (database && unread.length) {
    try {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const completed = transactionResult(transaction);
      const store = transaction.objectStore(STORE_NAME);
      const reads = unread.map(function (entry) { return readRequest(store.get(entry.key)); });
      const records = await Promise.all(reads);
      await completed;
      // A completed read can outlive sign-out and the old database connection.
      if (!current()) return result;
      unread.forEach(function (entry, index) {
        const cached = records[index];
        if (validVectorRecord(cached, entry)) {
          memoryVectors.set(entry.key, cached);
          vectors.set(entry.note.id, cached.vectors);
          ranges.set(entry.note.id, cached.passages);
          artifacts.set(entry.note.id, cached.artifacts);
          wholeNoteVectors.set(entry.note.id, cached.wholeNoteVector);
        } else if (validSkipRecord(cached, entry)) {
          memoryVectors.set(entry.key, cached);
          skipped.push(cached);
        } else {
          if (!entry.previousVectors) rememberReusableInputs(entry, cached);
          missing.push(entry);
        }
      });
    } catch (_) {
      missing.push.apply(missing, unread);
    }
  } else missing.push.apply(missing, unread);

  return result;
}

async function pruneVectors(database, liveKeys, accountPrefix) {
  for (const key of memoryVectors.keys()) {
    if (key.startsWith(accountPrefix) && !liveKeys.has(key)) memoryVectors.delete(key);
  }
  for (const record of evidenceSnapshot.values()) {
    if (!record.key.startsWith(accountPrefix) || !liveKeys.has(record.key)) {
      releaseRecallWorker();
      evidenceSnapshot.clear();
      evidenceReady = null;
      evidenceEpoch++;
      break;
    }
  }
  if (!database) return;
  const signature = accountPrefix + "\u0001" + Array.from(liveKeys).sort().join("\u0000");
  if (signature === prunedCorpusSignature) return;
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const completed = transactionResult(transaction);
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAllKeys();
    request.onsuccess = function () {
      request.result.forEach(function (key) {
        if (typeof key !== "string") return;
        const currentModelKey = key.startsWith(MODEL_CACHE_KEY + ":");
        const currentAccountKey = key.startsWith(accountPrefix);
        // The prior cache used an unscoped key. It is derived data, so safely
        // discard it and rebuild rather than carrying vectors across accounts.
        // A cache-key bump (whole-note vectors) drops older derived records too.
        const legacyPrefix = MODEL_ID + "@" + MODEL_REVISION + "#" + CHUNKER_VERSION + ":";
        const legacyKey = key.startsWith(legacyPrefix) && key.split(":").length === 2;
        if (!currentModelKey || (currentAccountKey && !liveKeys.has(key)) || legacyKey) store.delete(key);
      });
    };
    await completed;
    prunedCorpusSignature = signature;
  } catch (_) {}
}

async function saveVectors(database, entries) {
  if (!database || !entries.length) return;
  const transaction = database.transaction(STORE_NAME, "readwrite");
  const completed = transactionResult(transaction);
  const store = transaction.objectStore(STORE_NAME);
  entries.forEach(function (entry) { store.put(entry); });
  await completed;
}

export function contentFor(note) {
  return passagesFor(note).map(function (passage) { return passage.text; });
}

export function wholeNoteSource(note) {
  const title = String(note && note.title || "").trim();
  const sourceBody = String(note && (note.indexedBody == null ? note.body || "" : note.indexedBody) || "").slice(0, BODY_CHARACTER_LIMIT);
  const body = sourceBody.trim();
  if (title && body) return title + "\n" + body;
  return title || body || "Untitled note";
}

export async function countContentTokens(text) {
  const vocab = await loadWordPieceVocab();
  return countWordPieces(String(text || ""), vocab);
}

export async function wholeNoteTextFor(note) {
  const source = wholeNoteSource(note);
  if ([...source].length <= WHOLE_NOTE_CONTENT_TOKENS) return source;
  const vocab = await loadWordPieceVocab();
  if (countWordPieces(source, vocab) <= WHOLE_NOTE_CONTENT_TOKENS) return source;
  let low = 0;
  let high = [...source].length;
  const chars = [...source];
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (countWordPieces(chars.slice(0, mid).join(""), vocab) <= WHOLE_NOTE_CONTENT_TOKENS) low = mid;
    else high = mid - 1;
  }
  return chars.slice(0, low).join("");
}

function embedTextsFor(document) {
  return [document.wholeNoteText].concat(document.chunks);
}

async function fillDocument(document) {
  const mode = document.representation;
  const note = document.note;
  const imported = mode && (note.filingKind === "native" || note.filingKind === "markdown") && knownFilingImport(document.filingAccount, note.id);
  const record = mode ? describeNote(note, {includeFilingSource:true, imported}) : null;
  document.artifacts = record;
  if (record) {
    const raw = document.note.body;
    const revision = await fingerprint(raw);
    record.sourceHash = revision;
    record.encoder = LOCAL_MODEL_ID;
    record.organization.fingerprint = await organizationFingerprint(record.organizationTitle,record.organizationSource);
    delete record.organizationTitle;
    delete record.organizationSource;
    for (const p of record.passages) p.passageId = revision.slice(0,20) + ":" + p.start + ":" + p.end;
  }
  if (record && mode !== "descriptor") {
    // Every passage keeps its source record. Bound per-note model work using
    // the deployed vector budget; exact lookup covers the full authored body.
    const rows = record.passages;
    const selected = rows.length <= 31 ? rows : Array.from({length:31}, (_, i) => rows[Math.round(i*(rows.length-1)/30)]);
    document.passages = selected.map(p => ({start:p.start, end:p.end}));
    document.chunks = selected.map(p => passageInput(record,p));
  } else {
    document.passages = passagesFor(document.note);
    document.chunks = document.passages.map(p => p.text);
  }
  document.wholeNoteText = record && mode !== "passage" ? descriptorText(record) : await wholeNoteTextFor(document.note);
  const payload = { cacheKey: MODEL_CACHE_KEY, chunks: document.chunks, wholeNote: document.wholeNoteText };
  if (document.sourceRevision) payload.sourceRevision = document.sourceRevision;
  document.signature = await fingerprint(JSON.stringify(payload));
}

async function prepareEmbeddingInputs(document) {
  const texts = embedTextsFor(document);
  const canFingerprint = Boolean(globalThis.crypto?.subtle);
  const hashes = canFingerprint ? await Promise.all(texts.map(fingerprint)) : null;
  const previous = document.previousVectors;
  const saved = new Map();
  if (hashes && previous) {
    const vectors = [previous.wholeNoteVector].concat(previous.vectors);
    previous.inputHashes.forEach(function (hash, index) { saved.set(hash, vectors[index]); });
  }
  document.inputHashes = hashes;
  document.reusedVectors = texts.map(function (_, index) { return hashes && saved.get(hashes[index]); });
  document.pendingInputs = texts.filter(function (_, index) { return !document.reusedVectors[index]; });
  document.previousVectors = null;
}

function vectorSimilarity(left, right) {
  let similarity = 0;
  const length = Math.min(left.length, right.length);
  for (let offset = 0; offset < length; offset += 1) similarity += left[offset] * right[offset];
  return similarity;
}

function bodySegments(body) {
  const segments = [];
  const delimiter = /(?:[.!?;,:])\s+|\n+/g;
  let start = 0;
  let match;
  while ((match = delimiter.exec(body))) {
    if (match.index > start) segments.push({ text: body.slice(start, match.index), start: start });
    start = match.index + match[0].length;
  }
  if (start < body.length) segments.push({ text: body.slice(start), start: start });
  return segments;
}

function sourceWords(segment) {
  let text = segment.text;
  let start = segment.start;
  const leadingPatterns = [/^#{1,6}\s*/, /^\s*[-*+]\s+/, /^\s*\d+[.)]\s+/];
  leadingPatterns.forEach(function (pattern) {
    const prefix = text.match(pattern);
    if (prefix) { start += prefix[0].length; text = text.slice(prefix[0].length); }
  });
  const words = [];
  const expression = /\S+/g;
  let match;
  while ((match = expression.exec(text))) {
    words.push({ text: match[0], start: start + match.index, end: start + match.index + match[0].length });
  }
  return words;
}

export function passagesFor(note) {
  const title = String(note.title || "").trim();
  const sourceBody = String(note.indexedBody == null ? note.body || "" : note.indexedBody).slice(0, BODY_CHARACTER_LIMIT);
  const body = sourceBody.trim();
  const sourceOffset = body ? sourceBody.indexOf(body) : 0;
  const firstLine = body.split(/\r?\n/, 1)[0].trim().replace(/^#{1,6}\s*/, "");
  const titleChunk = title || firstLine.slice(0, 120) || "Untitled note";
  const segments = bodySegments(body).map(function (segment) { return sourceWords(segment); }).filter(function (words) { return words.length > 0; });
  const bodyChunks = [];
  let shortWindow = [];
  function flushShortWindow() {
    if (shortWindow.length) bodyChunks.push({
      text: shortWindow.map(function (word) { return word.text; }).join(" "),
      start: sourceOffset + shortWindow[0].start,
      end: sourceOffset + shortWindow[shortWindow.length - 1].end
    });
    shortWindow = [];
  }
  segments.forEach(function (segment) {
    const words = segment;
    if (words.length <= 32) {
      if (shortWindow.length && shortWindow.length + words.length > 32) flushShortWindow();
      shortWindow.push.apply(shortWindow, words);
      return;
    }
    flushShortWindow();
    for (let offset = 0; offset < words.length; offset += 26) {
      const window = words.slice(offset, offset + 32);
      bodyChunks.push({
        text: window.map(function (word) { return word.text; }).join(" "),
        start: sourceOffset + window[0].start,
        end: sourceOffset + window[window.length - 1].end
      });
    }
  });
  flushShortWindow();
  const seen = new Set([titleChunk.toLocaleLowerCase()]);
  const unique = bodyChunks.filter(function (chunk) {
    const normalized = chunk.text.toLocaleLowerCase();
    if (!normalized || seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
  const bodyLimit = 31;
  const selected = unique.length <= bodyLimit ? unique : Array.from({ length: bodyLimit }, function (_, index) {
    return unique[Math.round(index * (unique.length - 1) / (bodyLimit - 1))];
  });
  return [{ text: titleChunk, start: null, end: null }].concat(selected);
}

function verifyDimension(rows) {
  rows.forEach(function (row) {
    if (!Array.isArray(row) || row.length !== EMBEDDING_DIMENSION) throw new Error("GTE Small returned an embedding dimension other than 384");
  });
  return rows;
}

function limitedNotes(notes) {
  return (Array.isArray(notes) ? notes : []).map(function (note) {
    const body = String(note.body || "");
    return {
      id: note.id,
      portable:note.portable, filingKind:note.filingKind, filingRaw:note.filingRaw, filingPath:note.filingPath,
      sourceBlocks: note.sourceBlocks, filingText:note.filingText, authoredTitle: note.authoredTitle, complete: note.complete,
      title: note.title,
      body: body,
      createdAt: Number(note.createdAt || 0), updatedAt: Number(note.updatedAt || 0),
      sourceRevision: String(note.sourceRevision || "")
    };
  });
}

export async function prepareSemanticQuery(query, notes) {
  const options = arguments.length > 2 && arguments[2] || {};
  const startedIn = generation;
  const documents = limitedNotes(notes).map(function (note) {
    return { representation: options.representation, filingAccount:options.filingAccount, note: note, sourceRevision: note.sourceRevision, passages: null, chunks: null, signature: "" };
  });
  const accountScope = String(options.accountScope || "local-preview");
  const ticket = {};
  activePreparations.set(accountScope,ticket);
  const current = () => startedIn === generation && activePreparations.get(accountScope) === ticket;
  const accountDigest = await fingerprint(accountScope);
  const supportsViews = typeof window !== "undefined" && typeof Worker === "function" && options.representation === "combined";
  // The corpus-relative confidence gate compares the first, third and tenth
  // nearest sources. For a smaller library use the existing absolute GTE gate.
  const useViews = supportsViews && documents.filter(d=>d.note.complete !== false).length >= 10;
  const recipe = options.representation ? RECIPE + "-" + PROJECTION_VERSION + "-" + options.representation + (supportsViews ? "-local-recall-views-v1" : "") : "";
  const accountPrefix = MODEL_CACHE_KEY + ":" + accountDigest + ":";
  if (startedIn === generation && options.representation === "combined") activePrefixes.set(accountScope,accountPrefix);
  documents.forEach(function (document) { document.key = accountPrefix + String(document.note.id || ""); document.recipe = recipe; // The ranker still needs ten notes, but every portable private record
    // must carry the complete input set used by iPhone, even on first capture.
    document.requireViews = useViews || Boolean(supportsViews && options.portable && document.note.portable); });

  // Older callers without a source revision still get content-keyed reuse.
  // The web app supplies modifiedAt plus its local edit generation so stable
  // notes can skip both chunking and hashing on warm searches.
  for (const document of documents) {
    if (document.sourceRevision || document.note.complete === false) continue;
    await fillDocument(document);
  }
  const database = options.verification ? null : await openDatabase();
  if (!current()) {
    // The account changed while this search was being prepared. Use nothing from it.
    return { stale: true, generation: startedIn, queryText: "", documents: [], missing: [], vectors: new Map(), passages: [], indexedCount: 0, totalCount: 0, remainingCount: 0 };
  }
  const liveKeys = new Set(documents.filter(document => document.note.complete !== false).map(document => document.key));
  await pruneVectors(database, liveKeys, accountPrefix);
  const eligibleDocuments = documents.filter(function (document) {
    if (document.note.complete === false) return false;
    return !options.indexOnly || document.note.complete === true || Boolean(document.note.body.trim());
  });
  const cached = await readVectors(eligibleDocuments, database, current);
  documents.forEach(function (document) {
    if (cached.vectors.has(document.note.id)) {
      document.passages = cached.ranges.get(document.note.id);
      document.artifacts = cached.artifacts.get(document.note.id);
    }
  });
  if (options.portable && options.indexOnly && current() && !options.verification) {
    options.portable.backfill(documents, memoryVectors);
  }
  const priorityIds = new Map((Array.isArray(options.priorityNoteIds) ? options.priorityNoteIds : []).map(function (id, index) { return [String(id), index]; }));
  const pending = cached.missing.filter(d=>!options.portable?.waiting?.(d)).sort(function (left, right) {
    const leftPriority = priorityIds.has(String(left.note.id)) ? priorityIds.get(String(left.note.id)) : Infinity;
    const rightPriority = priorityIds.has(String(right.note.id)) ? priorityIds.get(String(right.note.id)) : Infinity;
    if (leftPriority !== rightPriority) return leftPriority - rightPriority;
    const leftUpdated = Number(left.note.updatedAt || 0);
    const rightUpdated = Number(right.note.updatedAt || 0);
    return rightUpdated - leftUpdated || String(left.note.id || "").localeCompare(String(right.note.id || ""));
  });
  const batch = [];
  const newSkipped = [];
  let passageCount = 0;
  const initialNoteLimit = Math.min(MAX_INDEX_BATCH_NOTES, Math.max(1, Number(options.batchNotes) || MAX_INDEX_BATCH_NOTES));
  const initialPassageLimit = Math.min(MAX_INDEX_BATCH_PASSAGES, Math.max(1, Number(options.batchPassages) || MAX_INDEX_BATCH_PASSAGES));
  const preferred = pending.filter(function (document) { return priorityIds.has(String(document.note.id)); });
  const background = pending.filter(function (document) { return !priorityIds.has(String(document.note.id)); });
  const preferredLimit = Math.min(preferred.length, Math.max(initialNoteLimit - background.length, Math.floor(initialNoteLimit / 2)));
  const candidates = preferred.slice(0, preferredLimit);
  const spreadSlots = Math.min(initialNoteLimit - candidates.length, background.length);
  for (let index = 0; index < spreadSlots; index += 1) {
    const spreadIndex = spreadSlots <= 1 ? 0 : Math.round(index * (background.length - 1) / (spreadSlots - 1));
    const candidate = background[spreadIndex];
    if (candidate && !candidates.includes(candidate)) candidates.push(candidate);
  }
  for (const document of candidates) {
    // Serve a partially indexed library before spending time on another
    // background batch. remainingCount schedules that work after the answer.
    if (options.deferIndexing && useViews && cached.vectors.size) break;
    if (batch.length >= initialNoteLimit) break;
    if (!document.passages) await fillDocument(document);
    const embedLength = embedTextsFor(document).length;
    if (embedLength > MAX_INDEX_BATCH_PASSAGES) {
      newSkipped.push({
        key: document.key,
        signature: document.signature,
        sourceRevision: document.sourceRevision,
        modelCacheKey: MODEL_CACHE_KEY,
        status: "skipped",
        passageCount: document.chunks.length
      });
      continue;
    }
    await prepareEmbeddingInputs(document);
    if (passageCount + document.pendingInputs.length > initialPassageLimit && batch.length) break;
    batch.push(document);
    passageCount += document.pendingInputs.length;
  }

  if (options.portable && batch.length && current()) {
    const entries = batch.filter(entry=>entry.note.portable && entry.artifacts);
    for (const entry of entries) {
      entry.viewHashes = await Promise.all(viewInputs(entry).map(fingerprint));
    }
    let timer, waiting = true;
    try {
      // A stalled transport must not block a foreground query. A late
      // response cannot change input counts once handed to the worker.
      await Promise.race([
        options.portable.restore(entries,()=>waiting && current()),
        new Promise(resolve=>{timer=setTimeout(()=>{
          for(const entry of entries) if(!entry.portableReceipt) entry.waitForPeer=true;
          resolve();
        },options.indexOnly ? 10000 : 2000);})
      ]);
    } catch { /* Use the local model when iCloud is unavailable. */ }
    finally { waiting=false; clearTimeout(timer); }
  }
  let deferredCount=0;
  for(let i=batch.length-1;i>=0;i--) {
    if(!batch[i].waitForPeer) continue;
    options.portable.postpone(batch[i]);
    batch.splice(i,1);
    deferredCount++;
  }
  for (const entry of batch) {
    if (entry.artifacts && !entry.artifacts.topics) Object.assign(entry.artifacts,enrich(entry.artifacts));
  }
  if (!current()) return { stale: true, generation: startedIn, queryText: "", documents: [], missing: [], vectors: new Map(), passages: [], indexedCount: 0, totalCount: 0, remainingCount: 0, skippedCount: 0 };
  try {
    await saveVectors(database, newSkipped);
    if (!current()) return { stale: true, documents: [], missing: [], passages: [] };
    newSkipped.forEach(function (entry) { memoryVectors.set(entry.key, entry); });
  } catch (error) { console.warn("Local semantic-index skip status could not be saved.", error); }

  const skippedCount = cached.skipped.length + newSkipped.length;
  lastCacheStats = {
    vector_cache_hits: eligibleDocuments.length - cached.missing.length - cached.skipped.length,
    note_vectors_embedded: batch.filter(function (entry) { return entry.pendingInputs.length > 0; }).length,
    vector_cache_writes: 0
  };
  const cues = options.rankPassages ? recallQueryCues(query,options.rankVersion) : null;
  return {
    generation: startedIn, current, portable:options.portable, verification:options.verification, useViews, explicitQuery:Boolean(options.deferIndexing),
    queryText: QUERY_PREFIX + String(query || ""),
    cues: cues, rankVersion:options.rankVersion, trace:options.trace,
    queryTexts: cues?.map(function (cue) { return QUERY_PREFIX + cue; }),
    exactIDs: priorityIds,
    documents: documents,
    missing: batch,
    vectors: cached.vectors,
    wholeNoteVectors: cached.wholeNoteVectors,
    passages: batch.flatMap(function (entry) { return entry.pendingInputs; }),
    indexedCount: eligibleDocuments.length - cached.missing.length - cached.skipped.length,
    totalCount: eligibleDocuments.length,
    remainingCount: Math.max(0, pending.length - deferredCount - batch.length - newSkipped.length),
    skippedCount: skippedCount
  };
}

export function prepareSemanticIndex(notes, options = {}) {
  return prepareSemanticQuery("", notes, { ...options, indexOnly: true });
}

const emptyCoverage = () => ({ indexed: 0, total: 0, remaining: 0, skipped: 0 });

// Hash the actual encoder inputs. Formatting-only edits and untouched passages
// reuse their existing vectors even when surrounding source offsets move.
function sameViewInputs(entry) {
  return entry.viewHashes?.length === entry.previousViews.hashes.length &&
    entry.viewHashes.every((hash,i)=>hash===entry.previousViews.hashes[i]);
}

function viewInputs(entry) {
    const title=entry.artifacts.title;
    const visible = new Map(entry.artifacts.passages.map(p=>[p.start+":"+p.end,p.text]));
    const body=entry.passages.map(p=>visible.get(p.start+":"+p.end) ?? entry.note.body.slice(p.start,p.end));
    const texts=[title,title+"\n"+body.join("\n\n"),...entry.chunks,...body];
    return texts;
}

async function supplementalViews(entries, prepared) {
  const work=[], pending=new Map();
  for(const entry of entries) {
    const texts = viewInputs(entry);
    const hashes=entry.viewHashes || await Promise.all(texts.map(fingerprint));
    const previous=entry.previousViews;
    const saved=new Map(previous?.hashes.map((key,i)=>[key,previous.vectors[i]]) || []);
    for(let i=0;i<texts.length;i++)if(!saved.has(hashes[i]))pending.set(hashes[i],texts[i]);
    work.push({hashes,saved});
  }
  prepared.supplementalInputs = pending.size;
  const newlyEncoded=await encodeRecallViews([...pending.values()]);
  let i=0;
  for(const key of pending.keys())pending.set(key,newlyEncoded[i++]);
  return work.map(({hashes,saved})=>({hashes,vectors:hashes.map(key=>saved.get(key)||pending.get(key))}));
}

function evidenceRecord(document, record) {
  const ranges = record.passages, vectors = record.recallViews.vectors;
  const sourceHeadings = new Map(record.artifacts.passages.map(source => [source.start + ":" + source.end, source.heading]));
  const passages = ranges.map((range, index) => ({
    range,
    text: document.note.body.slice(range.start, range.end),
    heading: sourceHeadings.get(range.start + ":" + range.end),
    views: { p: vectors[2 + index], bare: vectors[2 + ranges.length + index] }
  }));
  return {
    id: document.note.id, title: record.artifacts.title, createdAt: document.note.createdAt,
    editedAt: document.note.updatedAt, body: passages.map(p => p.text).join("\n\n"),
    sourceRevision: document.sourceRevision, views: { title: vectors[0], whole: vectors[1] }, passages
  };
}

function ensureEvidenceCorpus(prepared) {
  const next=new Map(),changed=[];
  for(const document of prepared.documents) {
    if(document.note.complete === false) continue;
    const record=memoryVectors.get(document.key);
    if(!record?.recallViews||!record.passages.length||!validVectorRecord(record,document)) continue;
    next.set(document.note.id,record);
    if(evidenceSnapshot.get(document.note.id)!==record)changed.push(evidenceRecord(document,record));
  }
  if(!next.size) return null;
  // During idle indexing, publish a growing set in batches. An explicit new
  // query, a changed source, or the final batch always uses the latest snapshot.
  const added = next.size-evidenceSnapshot.size;
  const batchGrowing = !prepared.explicitQuery && prepared.remainingCount>0 && evidenceReady &&
    added>0 && added===changed.length && changed.every(note=>!evidenceSnapshot.has(note.id)) &&
    added<Math.min(64,Math.max(4,Math.ceil(evidenceSnapshot.size/3)));
  if(!batchGrowing && (changed.length||next.size!==evidenceSnapshot.size||!evidenceReady)){
    const epoch=++evidenceEpoch;
    evidenceSnapshot=next;
    evidenceReady=recallWorkerRequest({type:"sync",epoch,ids:[...next.keys()],changed}).catch(error=>{
      if(evidenceEpoch===epoch){evidenceReady=null;evidenceSnapshot.clear();}
      throw error;
    });
  }
  return {ready:evidenceReady,epoch:evidenceEpoch,count:evidenceSnapshot.size};
}

async function persistSemanticVectors(prepared, rows) {
  if (prepared.stale || prepared.current?.() === false || prepared.generation !== generation) return null;
  if (!Array.isArray(rows) || rows.length !== prepared.passages.length) {
    throw new Error("Semantic embedding count did not match the chunks sent to the worker");
  }
  verifyDimension(rows);
  const writes = [];
  let views=[];
  const needingViews = prepared.missing.filter(entry=>entry.requireViews);
  if (needingViews.length) {
    try { views=await supplementalViews(needingViews, prepared); }
    catch(error){ console.warn("Supplemental local Recall model unavailable.",error); }
    if(prepared.current?.()===false || prepared.generation!==generation) return null;
  }
  const writeEntries = [];
  let vectorOffset = 0;
  if (!prepared.wholeNoteVectors) prepared.wholeNoteVectors = new Map();
  prepared.missing.forEach(function (entry) {
    const index = needingViews.indexOf(entry);
    const embedded = entry.reusedVectors.map(function (vector) { return vector || rows[vectorOffset++]; });
    const wholeNoteVector = embedded[0];
    const passageVectors = embedded.slice(1);
    const record = {
      key: entry.key,
      signature: entry.signature,
      sourceRevision: entry.sourceRevision,
      modelCacheKey: MODEL_CACHE_KEY,
      status: "indexed",
      recipe: entry.recipe, artifacts: entry.artifacts, recallViews:views[index] || (entry.portableReceipt && !prepared.useViews && entry.previousViews && sameViewInputs(entry) ? entry.previousViews : undefined),
      recallRetryAfter: entry.requireViews && !views[index] ? Date.now()+60_000 : undefined,
      vectors: passageVectors,
      wholeNoteVector: wholeNoteVector,
      inputHashes: entry.inputHashes,
      passages: entry.passages.map(function (passage) { return { start: passage.start, end: passage.end }; })
    };
    writeEntries.push({ entry: entry, record: record, vectors: passageVectors, wholeNoteVector: wholeNoteVector });
    writes.push(record);
  });
  if (prepared.current?.() === false || prepared.generation !== generation) return null;
  try {
    const database = prepared.verification ? null : await openDatabase();
    if (prepared.current?.() === false || prepared.generation !== generation) return null;
    await saveVectors(database, writes);
    lastCacheStats.vector_cache_writes = writes.length;
  } catch (error) { console.warn("Local semantic-vector cache could not be saved.", error); }
  // A sign-out/account reset may happen while IndexedDB commits. Never restore
  // old-account vectors into memory or expose scores after that generation ends.
  if (prepared.current?.() === false || prepared.generation !== generation) return null;
  writeEntries.forEach(function (written) {
    prepared.vectors.set(written.entry.note.id, written.vectors);
    prepared.wholeNoteVectors.set(written.entry.note.id, written.wholeNoteVector);
    memoryVectors.set(written.entry.key, written.record);
    written.entry.passages = written.record.passages;
    if (prepared.portable && written.entry.note.portable && (!written.entry.requireViews || written.record.recallViews)) {
      void prepared.portable.publish(written.entry, written.record).catch(()=>{});
    }
  });

  return {
    indexed: Math.min(prepared.totalCount, prepared.indexedCount + prepared.missing.length),
    total: prepared.totalCount,
    remaining: prepared.remainingCount,
    skipped: prepared.skippedCount
  };
}

export async function completeSemanticIndex(prepared, rows) {
  if (!prepared) throw new Error("Missing semantic index preparation");
  const coverage = await persistSemanticVectors(prepared, rows);
  if(coverage && prepared.useViews && coverage.remaining===0) {
    const snapshot=ensureEvidenceCorpus(prepared);
    if(snapshot)await snapshot.ready.catch(error=>console.warn("Recall evidence unavailable.",error));
  }
  return coverage ? { coverage } : { stale: true, coverage: emptyCoverage() };
}

function bestBodyCandidates(prepared, queryVector, all = false) {
  return prepared.documents.flatMap(function (document) {
    const vectors = prepared.vectors.get(document.note.id);
    if (!vectors || !document.passages) return [];
    const options = [];
    const noteScore = all ? vectorSimilarity(queryVector, prepared.wholeNoteVectors.get(document.note.id)) : 0;
    let score = -Infinity;
    let range = null;
    vectors.forEach(function (vector, index) {
      const passage = document.passages[index];
      if (!Number.isInteger(passage?.start) || !Number.isInteger(passage?.end) ||
          passage.start < 0 || passage.end <= passage.start || passage.end > document.note.body.length) return;
      const similarity = vectorSimilarity(queryVector, vector);
      if (all) options.push({id:document.note.id, title:document.note.authoredTitle ?? document.note.title, sourceRevision:document.sourceRevision, createdAt:document.note.createdAt, editedAt:document.note.updatedAt,
        range:passage, text:document.note.body.slice(passage.start,passage.end), score:similarity, noteScore});
      if (!all && prepared.rankVersion === 2 && similarity >= RECALL_RANKING.floor) {
        options.push({range:passage,score:similarity});
      }
      if (similarity > score) { score = similarity; range = passage; }
    });
    if (all) return options;
    if (!range) return [];
    const additionalRanges = options.filter(row => row.range.end <= range.start || row.range.start >= range.end)
      .sort((a,b) => b.score-a.score).slice(0,2).map(row => row.range);
    return [{id: document.note.id, title: document.note.title, additionalRanges,
      sourceRevision: document.sourceRevision, score: score, range: range,
      text: document.note.body.slice(range.start, range.end)}];
  });
}

// Once all usable source views are cached, the evidence ranker uses its own
// query encoders. Run the GTE control only if those views cannot answer.
async function evidenceResult(prepared,coverage) {
  if(prepared.rankVersion!==2 || !prepared.cues || !prepared.useViews) return null;
  const snapshot=ensureEvidenceCorpus(prepared);
  if(!snapshot) return null;
  const hasAllSources = snapshot.count >= prepared.documents.filter(d=>d.passages?.length && d.note.complete!==false).length;
  if(!coverage.remaining && !hasAllSources) return null;
  const current=()=>prepared.current?.()!==false && prepared.generation===generation && snapshot.epoch===evidenceEpoch;
  const stale=()=>({stale:true,results:[],queryVectors:null,coverage:emptyCoverage()});
  try {
    await snapshot.ready;
    if(!current()) return stale();
    const response=await recallWorkerRequest({type:"rank",epoch:snapshot.epoch,query:true,texts:prepared.cues,
      fullQuery:prepared.queryText,exactIDs:[...prepared.exactIDs.keys()],trace:Boolean(prepared.trace)});
    if(!current()) return stale();
    for(const stage of response.stages) prepared.trace?.(stage);
    const results=response.rows.map(r=>({id:r.id,score:r.score,sourceRevision:r.sourceRevision,winningChunkRange:r.range, additionalRanges:r.additionalRanges}));
    return {results,queryVectors:null,coverage:{...coverage,evidenceIndexed:snapshot.count}};
  } catch(error) {
    console.warn("Local Recall evidence unavailable.",error);
    return null;
  }
}

export function queryIndexedEvidence(prepared) {
  if(prepared.stale || prepared.missing.length || prepared.remainingCount || prepared.current?.()===false) return null;
  return evidenceResult(prepared,{indexed:prepared.indexedCount,total:prepared.totalCount,remaining:0,skipped:prepared.skippedCount});
}

export async function completeSemanticQuery(prepared, rows, { deferPassageAnchors = false } = {}) {
  if (!prepared) throw new Error("Missing semantic search preparation");
  const stale = () => ({ stale: true, results: [], queryVector: null, coverage: emptyCoverage() });
  if (prepared.stale || prepared.current?.() === false || prepared.generation !== generation) return stale();
  const queryCount = prepared.queryTexts?.length || 1;
  if (!Array.isArray(rows) || rows.length !== queryCount + prepared.passages.length) {
    throw new Error("Semantic embedding count did not match the chunks sent to the worker");
  }
  const queryVectors = verifyDimension(rows.slice(0, queryCount));
  const queryVector = queryVectors[0];
  const coverage = await persistSemanticVectors(prepared, rows.slice(queryCount));
  if (!coverage || prepared.generation !== generation) return stale();

  if (prepared.cues) {
    const evidence=await evidenceResult(prepared,coverage);
    if(evidence) return {...evidence,queryVectors};
    if(prepared.current?.()===false || prepared.generation!==generation) return stale();
    const relativeRanking=prepared.rankVersion===2 && (prepared.useViews || prepared.totalCount>=10);
    const candidates=queryVectors.map(vector=>bestBodyCandidates(prepared,vector,prepared.rankVersion===2));
    const ranked=relativeRanking ? rankSourcePassages(prepared.cues,candidates,prepared.exactIDs,prepared.trace,prepared.queryText)
      : rankRecallPassages(prepared.cues,candidates,prepared.exactIDs,undefined,prepared.rankVersion===2 ? prepared.queryText : "");
    const results = ranked.map(function (row) {
      return {id: row.id, score: row.score, sourceRevision: row.sourceRevision, winningChunkRange: row.range, additionalRanges:row.additionalRanges};
    });
    return {results: results, queryVectors: queryVectors, coverage: coverage};
  }

  const results = await Promise.all(prepared.documents.map(async function (document) {
    const noteVectors = prepared.vectors.get(document.note.id);
    const wholeNoteVector = prepared.wholeNoteVectors.get(document.note.id);
    if (!noteVectors || !noteVectors.length || !validVector(wholeNoteVector)) return null;
    let bestPassageScore = -Infinity;
    let bestPassageIndex = -1;
    noteVectors.forEach(function (vector, index) {
      const similarity = vectorSimilarity(queryVector, vector);
      if (similarity > bestPassageScore) { bestPassageScore = similarity; bestPassageIndex = index; }
    });
    const wholeScore = vectorSimilarity(queryVector, wholeNoteVector);
    const wholeNoteWon = wholeScore > bestPassageScore;
    const score = wholeNoteWon ? wholeScore : bestPassageScore;
    const passage = document.passages || document.note._semanticPassages;
    let bestIndex = bestPassageIndex;
    if (wholeNoteWon && passage) {
      let bestBodyScore = -Infinity;
      let bestBodyIndex = -1;
      noteVectors.forEach(function (vector, index) {
        const candidate = passage[index];
        if (!candidate || !Number.isInteger(candidate.start) || !Number.isInteger(candidate.end)) return;
        const similarity = vectorSimilarity(queryVector, vector);
        if (similarity > bestBodyScore) { bestBodyScore = similarity; bestBodyIndex = index; }
      });
      if (bestBodyIndex >= 0) bestIndex = bestBodyIndex;
    }
    const winningPassage = passage && passage[bestIndex];
    const winningChunkRange = winningPassage && Number.isInteger(winningPassage.start) && Number.isInteger(winningPassage.end)
      ? { start: winningPassage.start, end: winningPassage.end }
      : null;
    let source = null;
    if (winningChunkRange && !deferPassageAnchors) {
      try {
        source = await createPassageAnchor({
          noteId: document.note.id,
          body: document.note.body,
          start: winningChunkRange.start,
          end: winningChunkRange.end,
          chunkerVersion: CHUNKER_VERSION,
          matchProvenance: "semantic"
        });
      } catch (_) {}
    }
    if (prepared.current?.() === false || prepared.generation !== generation) return null;
    return {
      id: document.note.id,
      score: score,
      wholeNoteWon: wholeNoteWon,
      sourceRevision: document.sourceRevision,
      passage: source,
      winningChunkKind: winningChunkRange ? "body" : "title",
      winningChunkRange: winningChunkRange,
      sourceAnchorResolved: Boolean(source)
    };
  }));
  if (prepared.generation !== generation) return { stale: true, results: [], queryVector: null, topNoteScore: null, sixthBestNoteScore: null, coverage: { indexed: 0, total: 0, remaining: 0, skipped: 0 } };
  const rankedScores = results.filter(Boolean).map(function (result) { return result.score; }).filter(Number.isFinite).sort(function (left, right) { return right - left; });
  return {
    results: results.filter(Boolean),
    queryVector: queryVector,
    topNoteScore: rankedScores.length ? rankedScores[0] : null,
    sixthBestNoteScore: rankedScores.length >= 6 ? rankedScores[5] : null,
    coverage
  };
}
