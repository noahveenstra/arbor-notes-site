import { continuesArchivedMigration, flagshipDigest, migrateFlagshipNote, restoreFlagshipLegacy, scanFlagshipMigration } from "./flagship-migration.mjs";

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

function value(record, name) {
  return record?.fields?.[name]?.value;
}

function timestamp(input) {
  if (input instanceof Date) return Number.isFinite(input.getTime()) ? input.getTime() : null;
  if (typeof input === "number") return Number.isSafeInteger(input) && Number.isFinite(new Date(input).getTime()) ? input : null;
  if (typeof input === "string") {
    const parsed = Date.parse(input);
    return Number.isFinite(parsed) && Number.isFinite(new Date(parsed).getTime()) ? parsed : null;
  }
  return null;
}

function noteFolder(path) {
  const normalized = String(path || "").replace(/^Archive\//iu, "");
  const separator = normalized.lastIndexOf("/");
  return separator < 0 ? "" : normalized.slice(0, separator);
}

function isArchived(record) {
  return value(record, "archivedAt") != null || /^Archive(?:\/|$)/iu.test(String(value(record, "relativePath") || ""));
}

function canonicalID(record) {
  const raw = String(value(record, "noteUUID") || "").trim().toLowerCase();
  return uuidPattern.test(raw) ? raw : null;
}

function canonicalMetadata({ title, createdAt, modifiedAt, folder, starred = false }) {
  return JSON.stringify({ title, createdAt, modifiedAt, folder, starred });
}

const richTitle = text => text.split(/\r\n?|\n/u, 1)[0]?.trim() || "Untitled";

// Ignore visual styling and paragraph spacing for duplicate detection. Keep
// authored words, link targets, code, and checklist state in reading order.
// The original rich body checksum is still used for every newly written copy.
function comparableContent(document) {
  const segments = [];
  function add(text, link = "", code = false) {
    if (!text) return;
    const previous = segments.at(-1);
    if (previous?.kind === "text" && previous.link === link && previous.code === code) previous.text += text;
    else segments.push({ kind: "text", text, link, code });
  }
  function walk(blocks) {
    for (const block of blocks) {
      switch (block.type) {
        case "quote":
          walk(block.blocks);
          break;
        case "list":
          for (const item of block.items) {
            if (block.kind === "task") segments.push({ kind: "task", checked: item.checked });
            walk(item.blocks);
            if (block.kind === "task") segments.push({ kind: "task-end" });
          }
          break;
        case "codeBlock":
          segments.push({ kind: "code-block", text: block.text, language: block.language || "" });
          break;
        case "attachment":
          segments.push({ kind: "attachment", id: block.attachmentId, label: block.label });
          break;
        default:
          for (const run of block.runs) add(run.text, run.marks?.link, run.marks?.code === true);
          add("\n");
      }
    }
  }
  walk(document.blocks);
  const normalizeSpacing = text => text.replace(/[ \t\r\n]+/gu, " ").trim();
  const words = normalizeSpacing(segments.map(segment => segment.text ?? "").join(""));
  const details = segments.flatMap(segment => {
    if (segment.kind !== "text" || segment.code) return [segment];
    const text = normalizeSpacing(segment.text);
    return text ? [{ ...segment, text }] : [];
  });
  return JSON.stringify({ words, details });
}

function markdownTitle(markdown, titleFromMarkdown) {
  if (typeof titleFromMarkdown === "function") return titleFromMarkdown(markdown) || "Untitled";
  const first = String(markdown || "").trimStart().split(/\r\n?|\n/u, 1)[0];
  return first.replace(/^#{1,6}\s+/u, "").trim() || "Untitled";
}

export function createFlagshipMigrationWeb({
  accountID, ownerVerified, enabled, compatibilityVerified, demo = false,
  current, isOnline, withLock, listLegacyRecords, readLegacyRecord, readLegacyBody,
  archiveLegacy, restoreLegacy, hasPendingDraft, hasRichDraft, titleFromMarkdown,
  richStore, listRichNotes, receipts
}) {
  if (!accountID || typeof current !== "function" || typeof isOnline !== "function" ||
      typeof withLock !== "function" || typeof listLegacyRecords !== "function" ||
      typeof readLegacyRecord !== "function" || typeof readLegacyBody !== "function" ||
      typeof archiveLegacy !== "function" || typeof restoreLegacy !== "function" ||
      !richStore?.read || !richStore?.create || !richStore?.setArchived || typeof listRichNotes !== "function" ||
      !receipts?.readMany || !receipts?.read || !receipts?.write) {
    throw new TypeError("A complete private Web migration session is required.");
  }

  let codec;
  async function loadCodec() {
    codec ||= Promise.all([
      import("./rich-document/import-markdown.mjs"),
      import("./rich-document/writer.mjs"),
      import("./filing-text.mjs")
    ]).then(([markdown, writer, filing]) => ({
      importLegacyForCutover: markdown.importLegacyForCutover,
      decodeDocument: writer.decodeDocument,
      richSourceText: filing.richSourceText
    }));
    return codec;
  }

  function check() {
    if (!current()) throw Object.assign(new Error("The Apple Account changed."), { code: "ACCOUNT_CHANGED" });
  }

  async function readSource(recordName) {
    check();
    const record = await readLegacyRecord(recordName);
    check();
    if (!record || record.deleted || record.recordName !== recordName || record.recordType !== "ArborNote") {
      return {
        recordName, recordType: "ArborNote", logicalID: null, noteUUID: "", revision: "",
        title: "Unavailable note", bodyBytes: null, bodyDigest: "", convertedBodyDigest: "",
        conversionVerified: false, metadataDigest: "", attachmentsDigest: "", placementDigest: "",
        archived: false, archivedAt: null, shared: null, deleted: true, bodyAvailable: false,
        bodySupported: false, attachmentsVerified: false, hasPendingDraft: false,
        ancestryKnown: false
      };
    }
    const logicalID = canonicalID(record);
    const archived = isArchived(record);
    const path = String(value(record, "relativePath") || "Untitled.md");
    const createdAt = timestamp(value(record, "createdAt"));
    const modifiedAt = timestamp(value(record, "modifiedAt"));
    const archivedAt = timestamp(value(record, "archivedAt"));
    const starred = Number(value(record, "isStarred") || 0) !== 0;
    const attachmentFields = Object.keys(record.fields || {}).filter(name => /attachment|file/iu.test(name) && value(record, name) != null);
    const isShared = Boolean(record.share || record.parent || record.shareInfo);
    let bodyBytes = null;
    let body = null;
    let convertedBody = null;
    try {
      if (!isShared) body = await readLegacyBody(record);
    } catch (error) {
      check();
      if (error?.code) throw error;
    }
    if (typeof body === "string") bodyBytes = new TextEncoder().encode(body);
    const attachmentsVerified = attachmentFields.length === 0 && !/(?:attachment:\/\/|web-asset-v1:)/iu.test(body);
    let title = markdownTitle(body ?? "", titleFromMarkdown);
    let comparableDigest = "";
    if (bodyBytes && !isShared && attachmentsVerified) {
      const { importLegacyForCutover, decodeDocument, richSourceText } = await loadCodec();
      convertedBody = importLegacyForCutover(bodyBytes);
      if (convertedBody) {
        const document = decodeDocument(convertedBody);
        title = richTitle(richSourceText(document).body);
        comparableDigest = await flagshipDigest(comparableContent(document));
      }
    }
    const folder = noteFolder(path);
    const bodyDigest = bodyBytes ? await flagshipDigest(bodyBytes) : "";
    const metadataDigest = createdAt !== null && modifiedAt !== null
      ? await flagshipDigest(canonicalMetadata({ title, createdAt, modifiedAt, folder, starred })) : "";
    const attachmentValues = attachmentFields.map(name => ({ name, present: value(record, name) != null }));
    const attachmentsDigest = await flagshipDigest(JSON.stringify(attachmentValues));
    return {
      recordName, recordType: "ArborNote", noteUUID: logicalID || String(value(record, "noteUUID") || ""), logicalID,
      revision: record.recordChangeTag, title, bodyBytes, bodyDigest, convertedBody,
      convertedBodyDigest: convertedBody ? await flagshipDigest(convertedBody) : "", comparableDigest,
      conversionVerified: Boolean(convertedBody), metadataDigest, attachmentsDigest,
      placementDigest: folder ? await flagshipDigest(folder) : await flagshipDigest(""),
      archived, archivedAt, shared: isShared, deleted: false,
      bodyAvailable: bodyBytes instanceof Uint8Array,
      bodySupported: Boolean(convertedBody),
      attachmentsVerified,
      hasPendingDraft: Boolean(hasPendingDraft?.(recordName)),
      ancestryKnown: Boolean(logicalID),
      createdAt, modifiedAt, starred, folder, path, rawRecord: record
    };
  }

  async function richSnapshot(entry) {
    const noteName = typeof entry === "string" ? entry : entry?.recordName;
    if (typeof noteName !== "string" || !noteName.startsWith("rich-note-")) return null;
    const id = noteName.slice("rich-note-".length).toLowerCase();
    const summary = typeof entry === "object" ? entry : null;
    if (!uuidPattern.test(id)) return { recordName: noteName, recordType: "ArborNote", noteUUID: id, shared: summary?.shared };
    const note = await richStore.read(id);
    check();
    if (!note && !summary) return null;
    if (!note || note.shared === true) {
      return { recordName: noteName, recordType: "ArborNote", logicalID: id, noteUUID: id,
        title: summary?.title || "Untitled", revision: summary?.revision || "", shared: note?.shared ?? summary?.shared,
        archived: note?.archived ?? summary?.archived,
        deleted: false, bodyAvailable: false, bodySupported: false, attachmentsVerified: false,
        hasPendingDraft: summary?.filingEligible === false, ancestryKnown: true };
    }
    let text = "", attachmentRefs = [], comparableDigest = "";
    try {
      const { decodeDocument, richSourceText } = await loadCodec();
      const document = decodeDocument(note.body);
      const view = richSourceText(document);
      text = view.body;
      attachmentRefs = view.attachments || [];
      comparableDigest = await flagshipDigest(comparableContent(document));
    } catch (_) {
      return { recordName: noteName, recordType: "ArborNote", logicalID: id, noteUUID: id,
        title: summary?.title || "Untitled", revision: note.revision, shared: note.shared,
        archived: note.archived,
        deleted: false, bodyAvailable: false, bodySupported: false, attachmentsVerified: false,
        hasPendingDraft: summary?.filingEligible === false, ancestryKnown: true };
    }
    const title = richTitle(text);
    const createdAt = timestamp(note.created);
    const modifiedAt = timestamp(note.modified);
    const folder = String(note.folder || "").replace(/^Archive\//iu, "");
    const bodyDigest = note.bodyFingerprint || await flagshipDigest(note.body);
    const attachmentValues = attachmentRefs.map(item => ({ id: String(item.id || ""), label: String(item.label || "") }));
    const attachmentsDigest = await flagshipDigest(JSON.stringify(attachmentValues));
    const metadataDigest = createdAt !== null && modifiedAt !== null
      ? await flagshipDigest(canonicalMetadata({ title, createdAt, modifiedAt, folder, starred: note.starred === true })) : "";
    return {
      recordName: noteName, recordType: "ArborNote", logicalID: id, noteUUID: id, title,
      revision: note.revision, bodyDigest, comparableDigest, metadataDigest, attachmentsDigest,
      placementDigest: folder ? await flagshipDigest(folder) : await flagshipDigest(""),
      archived: Boolean(note.archived), archivedAt: timestamp(note.archivedAt), shared: note.shared,
      deleted: false, bodyAvailable: true, bodySupported: true, attachmentsVerified: attachmentRefs.length === 0,
      hasPendingDraft: summary?.filingEligible === false, ancestryKnown: true
    };
  }

  async function scan() {
    check();
    const records = (await listLegacyRecords()).filter(record =>
      record?.recordType === "ArborNote" && typeof record.recordName === "string" && !record.deleted);
    check();
    const receiptRows = await receipts.readMany(records.map(record => record.recordName));
    check();
    const interrupted = new Set(receiptRows.filter(continuesArchivedMigration).map(receipt => receipt.source.recordName));
    const inScope = records.filter(record => !isArchived(record) || interrupted.has(record.recordName));
    check();
    const legacy = [];
    for (const record of inScope) {
      check();
      legacy.push(await readSource(record.recordName));
    }
    if (!legacy.length) return { ...scanFlagshipMigration(), archivedIgnored: records.length };
    const richRows = await listRichNotes();
    check();
    const flagship = [];
    for (const entry of richRows) {
      check();
      const note = await richSnapshot(entry);
      if (note) flagship.push(note);
    }
    check();
    const result = scanFlagshipMigration({ legacy, flagship, receipts: receiptRows });
    result.archivedIgnored += records.length - inScope.length;
    return result;
  }

  async function convert(source) {
    check();
    if (!source.convertedBody) return null;
    return {
      supported: true,
      roundTripDigest: source.bodyDigest,
      body: source.convertedBody,
      metadata: { title: source.title, createdAt: source.createdAt, modifiedAt: source.modifiedAt, folder: source.folder },
      metadataDigest: source.metadataDigest,
      attachments: [], attachmentsVerified: source.attachmentsVerified,
      attachmentsDigest: source.attachmentsDigest,
      placementDigest: source.placementDigest,
      // Keep already-archived legacy notes in the archive even when an older
      // record has no archivedAt field. The destination reader recognizes the
      // Archive/ path as archived, while the stripped folder digest still
      // verifies the original location beneath Archive.
      stagedPath: source.archived ? (source.folder ? "Archive/" + source.folder : "Archive") : source.folder
    };
  }

  // Keep the draft state from the live library on the final direct read.
  const deps = {
    accountID, ownerVerified, enabled, compatibilityVerified, demo,
    isCurrent: current, isOnline, withLock,
    sources: {
      read: readSource,
      archive(recordName, revision, marker, archivedAt) { return archiveLegacy(recordName, revision, marker, archivedAt); },
      restore(recordName, revision, marker) { return restoreLegacy(recordName, revision, marker); }
    },
    flagship: {
      async read(id) {
        const note = await richSnapshot("rich-note-" + id);
        return note && { ...note, hasPendingDraft: Boolean(hasRichDraft?.(id)) };
      },
      async create(plan) { return richStore.create(plan.logicalID, plan.body, plan.path, {
        createdAt: plan.createdAt, modifiedAt: plan.modifiedAt,
        starred: plan.starred,
        // Always stage the deterministic copy in Archive until the legacy
        // source has been independently read back as archived.
        archivedAt: plan.archivedAt
      }); },
      async setArchived(id, revision, archived, archivedAt) {
        return richStore.setArchived(id, revision, archived, archivedAt, current, async () => {
          const note = await richStore.read(id);
          return Boolean(current() && note?.shared === false && note.revision === revision);
        });
      }
    },
    convert,
    copyAttachments: async (_source, converted) => ({ verified: converted.attachments.length === 0, digest: converted.attachmentsDigest }),
    checkpoints: receipts
  };
  return {
    scan,
    migrate(candidate) { return migrateFlagshipNote(candidate, deps); },
    recover(candidate, options) { return restoreFlagshipLegacy(candidate, deps, options); }
  };
}
