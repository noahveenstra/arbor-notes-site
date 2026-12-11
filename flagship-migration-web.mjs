import { continuesArchivedMigration, flagshipDigest, migrateFlagshipNote, restoreFlagshipLegacy, scanFlagshipMigration } from "./flagship-migration.mjs";

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
const textDecoder = new TextDecoder("utf-8", { fatal: true });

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

function canonicalMetadata({ title, createdAt, modifiedAt, folder }) {
  return JSON.stringify({ title, createdAt, modifiedAt, folder, starred: false });
}

function markdownTitle(markdown, titleFromMarkdown) {
  if (typeof titleFromMarkdown === "function") return titleFromMarkdown(markdown) || "Untitled";
  const first = String(markdown || "").trimStart().split(/\r\n?|\n/u, 1)[0];
  return first.replace(/^#{1,6}\s+/u, "").trim() || "Untitled";
}

export function createFlagshipMigrationWeb({
  accountID, ownerVerified, enabled, compatibilityVerified, demo = false,
  current, isOnline, withLock, listLegacyRecords, readLegacyRecord, readLegacyBody,
  archiveLegacy, restoreLegacy, hasPendingDraft, hasUnresolvedHistory, titleFromMarkdown,
  listUnresolvedHistory, richStore, listRichNotes, receipts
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
      importLegacyBody: markdown.importLegacyBody,
      decodeDocument: writer.decodeDocument,
      portableMarkdown: writer.portableMarkdown,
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
        hasUnresolvedHistory: true, ancestryKnown: false
      };
    }
    const logicalID = canonicalID(record);
    const archived = isArchived(record);
    const path = String(value(record, "relativePath") || "Untitled.md");
    const createdAt = timestamp(value(record, "createdAt"));
    const modifiedAt = timestamp(value(record, "modifiedAt"));
    const archivedAt = timestamp(value(record, "archivedAt"));
    const starred = Number(value(record, "isStarred") || 0) !== 0;
    const attachmentFields = Object.keys(record.fields || {}).filter(name => /attachment|file/iu.test(name));
    const isShared = Boolean(record.share || record.parent || record.shareInfo);
    let bodyBytes = null;
    let body = "";
    let supported = false;
    let convertedBody = null;
    let roundTripMatches = false;
    try {
      body = isShared ? "" : await readLegacyBody(record);
      if (typeof body === "string") {
        bodyBytes = new TextEncoder().encode(body);
        const { importLegacyBody, portableMarkdown } = await loadCodec();
        convertedBody = importLegacyBody(bodyBytes);
        if (convertedBody) {
          const exported = portableMarkdown(convertedBody);
          const normalized = body.replaceAll("\r\n", "\n");
          roundTripMatches = exported.omissions.length === 0 &&
            (exported.markdown === normalized || exported.markdown === normalized + "\n");
          supported = roundTripMatches && !starred && attachmentFields.length === 0 &&
            !/(?:attachment:\/\/|web-asset-v1:)/iu.test(body);
        }
      }
    } catch (_) {
      bodyBytes = null;
      body = "";
    }
    const title = markdownTitle(body, titleFromMarkdown);
    const folder = noteFolder(path);
    const bodyDigest = bodyBytes ? await flagshipDigest(bodyBytes) : "";
    const metadataDigest = createdAt !== null && modifiedAt !== null
      ? await flagshipDigest(canonicalMetadata({ title, createdAt, modifiedAt, folder })) : "";
    const attachmentValues = attachmentFields.map(name => ({ name, present: value(record, name) != null }));
    const attachmentsDigest = await flagshipDigest(JSON.stringify(attachmentValues));
    return {
      recordName, recordType: "ArborNote", noteUUID: logicalID || String(value(record, "noteUUID") || ""), logicalID,
      revision: record.recordChangeTag, title, bodyBytes, bodyDigest,
      convertedBodyDigest: convertedBody ? await flagshipDigest(convertedBody) : "",
      conversionVerified: Boolean(convertedBody && roundTripMatches), metadataDigest, attachmentsDigest,
      placementDigest: folder ? await flagshipDigest(folder) : await flagshipDigest(""),
      archived, archivedAt, shared: isShared, deleted: false,
      bodyAvailable: bodyBytes instanceof Uint8Array,
      bodySupported: supported,
      attachmentsVerified: attachmentFields.length === 0 &&
        !/(?:attachment:\/\/|web-asset-v1:)/iu.test(body),
      hasPendingDraft: Boolean(hasPendingDraft?.(recordName)),
      hasUnresolvedHistory: hasUnresolvedHistory ? Boolean(await hasUnresolvedHistory(recordName)) : true,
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
        hasPendingDraft: summary?.filingEligible === false, hasUnresolvedHistory: false, ancestryKnown: true };
    }
    let text = "", attachmentRefs = [];
    try {
      const { decodeDocument, richSourceText } = await loadCodec();
      const view = richSourceText(decodeDocument(note.body));
      text = view.body;
      attachmentRefs = view.attachments || [];
    } catch (_) {
      return { recordName: noteName, recordType: "ArborNote", logicalID: id, noteUUID: id,
        title: summary?.title || "Untitled", revision: note.revision, shared: note.shared,
        archived: note.archived,
        deleted: false, bodyAvailable: false, bodySupported: false, attachmentsVerified: false,
        hasPendingDraft: summary?.filingEligible === false, hasUnresolvedHistory: false, ancestryKnown: true };
    }
    const title = text.split(/\r\n?|\n/u, 1)[0]?.trim() || "Untitled";
    const createdAt = timestamp(note.created);
    const modifiedAt = timestamp(note.modified);
    const folder = String(note.folder || "").replace(/^Archive\//iu, "");
    const bodyDigest = note.bodyFingerprint || await flagshipDigest(note.body);
    const attachmentValues = attachmentRefs.map(item => ({ id: String(item.id || ""), label: String(item.label || "") }));
    const attachmentsDigest = await flagshipDigest(JSON.stringify(attachmentValues));
    const metadataDigest = createdAt !== null && modifiedAt !== null
      ? await flagshipDigest(canonicalMetadata({ title, createdAt, modifiedAt, folder })) : "";
    return {
      recordName: noteName, recordType: "ArborNote", logicalID: id, noteUUID: id, title,
      revision: note.revision, bodyDigest, metadataDigest, attachmentsDigest,
      placementDigest: folder ? await flagshipDigest(folder) : await flagshipDigest(""),
      archived: Boolean(note.archived), archivedAt: timestamp(note.archivedAt), shared: note.shared,
      deleted: false, bodyAvailable: true, bodySupported: true, attachmentsVerified: attachmentRefs.length === 0,
      hasPendingDraft: summary?.filingEligible === false, hasUnresolvedHistory: false, ancestryKnown: true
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
    if (listUnresolvedHistory && inScope.length) await listUnresolvedHistory(inScope.map(record => record.recordName));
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
    if (!(source.bodyBytes instanceof Uint8Array)) return null;
    const { importLegacyBody, portableMarkdown } = await loadCodec();
    const body = importLegacyBody(source.bodyBytes);
    if (!body) return null;
    const exported = portableMarkdown(body);
    const sourceText = textDecoder.decode(source.bodyBytes).replaceAll("\r\n", "\n");
    const roundTrip = exported.omissions.length === 0 &&
      (exported.markdown === sourceText || exported.markdown === sourceText + "\n");
    return {
      supported: roundTrip,
      roundTripDigest: roundTrip ? source.bodyDigest : "",
      body,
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

  const deps = {
    accountID, ownerVerified, enabled, compatibilityVerified, demo,
    isCurrent: current, isOnline, withLock,
    sources: {
      read: readSource,
      archive(recordName, revision, marker, archivedAt) { return archiveLegacy(recordName, revision, marker, archivedAt); },
      restore(recordName, revision, marker) { return restoreLegacy(recordName, revision, marker); }
    },
    flagship: {
      async read(id) { return richSnapshot("rich-note-" + id); },
      async create(plan) { return richStore.create(plan.logicalID, plan.body, plan.path, {
        createdAt: plan.createdAt, modifiedAt: plan.modifiedAt,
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
