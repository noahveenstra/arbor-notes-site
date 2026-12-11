const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
const RECEIPT_FORMAT = "arbor-flagship-cutover-v1";

export class FlagshipMigrationError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "FlagshipMigrationError";
    this.code = code;
  }
}

function identityOf(note) {
  for (const value of [note?.logicalID, note?.noteUUID, note?.id]) {
    if (typeof value === "string" && UUID.test(value.trim())) return value.trim().toLowerCase();
  }
  if (note?.recordType === "CD_CapturedNote" && typeof note.id === "string") {
    const value = note.id.trim().replace(/^note-/iu, "");
    if (UUID.test(value)) return value.toLowerCase();
  }
  const name = typeof note?.recordName === "string" ? note.recordName : "";
  const id = name.startsWith("rich-note-") ? name.slice("rich-note-".length) : "";
  return UUID.test(id) ? id.toLowerCase() : null;
}

function groupByIdentity(rows) {
  const groups = new Map();
  for (const row of rows || []) {
    const id = identityOf(row);
    if (!id) continue;
    const group = groups.get(id) || [];
    group.push(row);
    groups.set(id, group);
  }
  return groups;
}

function snapshot(note) {
  return Object.freeze({
    recordName: note.recordName,
    recordType: note.recordType,
    logicalID: identityOf(note),
    title: typeof note.title === "string" ? note.title : "Untitled",
    revision: note.revision,
    bodyDigest: note.bodyDigest,
    convertedBodyDigest: note.convertedBodyDigest,
    comparableDigest: note.comparableDigest,
    conversionVerified: note.conversionVerified === true,
    metadataDigest: note.metadataDigest,
    attachmentsDigest: note.attachmentsDigest,
    placementDigest: note.placementDigest,
    archived: Boolean(note.archived),
    archivedAt: note.archivedAt ?? null,
    shared: note.shared,
    deleted: note.deleted === true,
    bodyAvailable: note.bodyAvailable === true,
    bodySupported: note.bodySupported === true,
    attachmentsVerified: note.attachmentsVerified === true,
    hasPendingDraft: note.hasPendingDraft === true,
    ancestryKnown: note.ancestryKnown === true,
    provenance: typeof note.provenance === "string" ? note.provenance : ""
  });
}

function hasCurrentEvidence(note) {
  return Boolean(note && identityOf(note) && typeof note.recordName === "string" && note.recordName &&
    typeof note.recordType === "string" && typeof note.revision === "string" && note.revision &&
    /^[a-f0-9]{64}$/iu.test(note.bodyDigest || "") && /^[a-f0-9]{64}$/iu.test(note.metadataDigest || "") &&
    /^[a-f0-9]{64}$/iu.test(note.attachmentsDigest || "") && /^[a-f0-9]{64}$/iu.test(note.placementDigest || ""));
}

function sameContentAndMetadata(left, right) {
  return Boolean(left && right && identityOf(left) === identityOf(right) &&
    left.bodyDigest === right.bodyDigest && left.metadataDigest === right.metadataDigest &&
    left.attachmentsDigest === right.attachmentsDigest && left.placementDigest === right.placementDigest);
}

function sameAuthoredContent(source, destination) {
  return source.convertedBodyDigest === destination.bodyDigest ||
    /^[a-f0-9]{64}$/iu.test(source.comparableDigest || "") && source.comparableDigest === destination.comparableDigest;
}

function activeCounterpart(source, destination) {
  // The original remains available in Archive. A later folder move, star
  // change, or timestamp change on the active copy should not block cleanup.
  return Boolean(source && hasCurrentEvidence(destination) && !destination.archived &&
    destination.shared === false && !destination.deleted && !destination.hasPendingDraft &&
    destination.recordName === "rich-note-" + identityOf(source) &&
    identityOf(source) === identityOf(destination) &&
    source.conversionVerified === true && /^[a-f0-9]{64}$/iu.test(source.convertedBodyDigest || "") &&
    sameAuthoredContent(source, destination) && source.attachmentsDigest === destination.attachmentsDigest);
}

function completedArchiveRepair(receipt, source, destination) {
  return Boolean(receipt?.format === RECEIPT_FORMAT && receipt.phase === "complete" &&
    receipt.source?.archived === true && !source?.archived &&
    receipt.source.recordName === source?.recordName && receipt.source.recordType === source?.recordType &&
    identityOf(receipt.source) === identityOf(source) &&
    destination && !destination.archived && !destination.deleted && destination.shared === false &&
    !destination.hasPendingDraft && receipt.destination?.archived === false &&
    receipt.destination.recordName === destination.recordName &&
    destination.recordName === "rich-note-" + identityOf(source) &&
    identityOf(receipt.destination) === identityOf(destination) &&
    (sameContentAndMetadata(receipt.source, source) || activeCounterpart(source, destination)));
}

function sameReceipt(receipt, source, destination) {
  return Boolean(receipt && source && destination && receipt.format === RECEIPT_FORMAT && receipt.phase === "complete" &&
    receipt.source?.recordName === source.recordName && receipt.source?.recordType === source.recordType &&
    receipt.source?.logicalID === identityOf(source) && receipt.source?.revision === source.revision &&
    receipt.source?.bodyDigest === source.bodyDigest && receipt.source?.metadataDigest === source.metadataDigest &&
    receipt.source?.attachmentsDigest === source.attachmentsDigest && receipt.source?.placementDigest === source.placementDigest &&
    receipt.source?.archived === Boolean(source.archived) && receipt.source?.archivedAt === (source.archivedAt ?? null) &&
    receipt.destination?.recordName === destination.recordName && receipt.destination?.logicalID === identityOf(destination) &&
    receipt.destination?.revision === destination.revision && receipt.destination?.bodyDigest === destination.bodyDigest &&
    receipt.destination?.metadataDigest === destination.metadataDigest &&
    receipt.destination?.attachmentsDigest === destination.attachmentsDigest &&
    receipt.destination?.placementDigest === destination.placementDigest &&
    receipt.destination?.archived === Boolean(destination.archived));
}

function sameLegacySource(expected, current, { allowArchived = false } = {}) {
  return Boolean(expected && current && expected.recordName === current.recordName &&
    expected.recordType === current.recordType && identityOf(expected) === identityOf(current) &&
    expected.revision === current.revision && expected.bodyDigest === current.bodyDigest &&
    expected.metadataDigest === current.metadataDigest && expected.attachmentsDigest === current.attachmentsDigest &&
    expected.placementDigest === current.placementDigest && current.shared === false &&
    !current.deleted && !current.hasPendingDraft &&
    (allowArchived || Boolean(expected.archived) === Boolean(current.archived)));
}

function possibleTextMatch(source, destination) {
  const title = value => typeof value === "string" ? value.normalize("NFKC").trim().toLocaleLowerCase() : "";
  return Boolean(title(source.title) && title(source.title) === title(destination.title) ||
    source.bodyDigest && source.bodyDigest === destination.bodyDigest);
}

export function continuesArchivedMigration(receipt) {
  return ["copied", "source-archived"].includes(receipt?.phase) &&
    (receipt.originallyArchived ?? receipt.source?.archived) === false;
}

function missingEvidence(note) {
  const checks = [
    [note.recordName, "RECORD_NAME_MISSING"], [note.recordType, "RECORD_TYPE_MISSING"],
    [note.revision, "REVISION_MISSING"],
    ...["body", "metadata", "attachments", "placement"].map(field => [
      /^[a-f0-9]{64}$/iu.test(note[field + "Digest"] || ""), field.toUpperCase() + "_DIGEST_MISSING"
    ])
  ];
  return checks.filter(([present]) => !present).map(([, code]) => code);
}

function counterpartDifferences(source, destination) {
  const details = [];
  if (!source.conversionVerified || !/^[a-f0-9]{64}$/iu.test(source.convertedBodyDigest || "")) {
    details.push("SOURCE_CONVERSION_UNVERIFIED");
  } else if (!sameAuthoredContent(source, destination)) {
    details.push("AUTHORED_CONTENT_MISMATCH");
  }
  if (source.metadataDigest !== destination.metadataDigest) details.push("METADATA_MISMATCH");
  if (source.attachmentsDigest !== destination.attachmentsDigest) details.push("ATTACHMENTS_MISMATCH");
  if (source.placementDigest !== destination.placementDigest) details.push("FOLDER_MISMATCH");
  if (source.archived !== destination.archived) details.push("ARCHIVE_STATE_MISMATCH");
  if (destination.shared !== false || destination.deleted) details.push("FLAGSHIP_NOT_PRIVATE");
  if (destination.hasPendingDraft) details.push("FLAGSHIP_PENDING_DRAFT");
  if (!details.length) details.push("RECEIPT_MISMATCH");
  return details;
}

/** Build a read-only Settings preview. Similarity is a review hint, never identity. */
export function scanFlagshipMigration({ legacy = [], flagship = [], receipts = [] } = {}) {
  const receiptBySource = new Map((receipts || []).filter(Boolean).map(receipt => [receipt.source?.recordName, receipt]));
  const inScope = legacy.filter(note => !note.archived || continuesArchivedMigration(receiptBySource.get(note.recordName)));
  const result = { eligible: [], verified: [], complete: [], possible: [], conflicts: [], unsupported: [], skipped: [], incomplete: [],
    total: inScope.length, archivedIgnored: legacy.length - inScope.length };
  const legacyByID = groupByIdentity(inScope.filter(note => !note.deleted));
  const flagshipByID = groupByIdentity(flagship);

  for (const raw of inScope) {
    const source = snapshot(raw);
    const id = source.logicalID;
    const receipt = receiptBySource.get(source.recordName);
    const matches = flagshipByID.get(id) || [];
    const legacyCount = legacyByID.get(id)?.length || 0;
    const duplicate = id && (legacyCount > 1 || matches.length > 1);
    const recordDuplicate = () => result.conflicts.push({ source, receipt, matches: matches.map(snapshot),
      reasonCode: "DUPLICATE_LOGICAL_IDENTITY", legacyCount, flagshipCount: matches.length });
    if (receipt && receipt.phase !== "complete") {
      if (duplicate) {
        recordDuplicate();
        continue;
      }
      const candidate = resumableCandidate(raw, source, receipt, matches);
      result.incomplete.push({ source, phase: receipt.phase, receipt, candidate,
        reasonCode: candidate ? "VERIFIED_RESUME_AVAILABLE" : "MIGRATION_EVIDENCE_INCOMPLETE" });
      continue;
    }
    if (source.deleted) {
      result.skipped.push({ source, reason: "deleted" });
      continue;
    }
    if (source.shared !== false) {
      result.skipped.push({ source, reason: "shared-or-ownership-unknown" });
      continue;
    }
    if (!id || !hasCurrentEvidence(raw) || !source.bodyAvailable || !source.bodySupported ||
        !source.attachmentsVerified || source.hasPendingDraft || !source.ancestryKnown) {
      const details = missingEvidence(source);
      if (!id || !source.ancestryKnown) details.push("IDENTITY_UNVERIFIED");
      if (!source.bodyAvailable) details.push("BODY_UNAVAILABLE");
      else if (!source.bodySupported && source.attachmentsVerified) details.push("FORMAT_UNVERIFIED");
      if (!source.attachmentsVerified) details.push("ATTACHMENTS_UNVERIFIED");
      if (source.hasPendingDraft) details.push("PENDING_DRAFT");
      result.unsupported.push({ source, reasonCode: "LEGACY_NOTE_UNVERIFIABLE", details });
      continue;
    }
    if (duplicate) {
      recordDuplicate();
      continue;
    }
    if (matches.length === 1) {
      const destination = snapshot(matches[0]);
      if (!hasCurrentEvidence(matches[0])) {
        result.conflicts.push({ source, destination, reasonCode: "FLAGSHIP_COPY_UNVERIFIABLE", details: missingEvidence(destination) });
      } else if (sameReceipt(receipt, source, destination)) {
        result.complete.push({ source, destination, receipt });
      } else if (receipt ? completedArchiveRepair(receipt, source, destination) : activeCounterpart(source, destination)) {
        result.verified.push({ status: receipt ? "repair-archive" : "verified", logicalID: id, source, destination });
      } else {
        result.conflicts.push({ source, destination, receipt: receipt || null, reasonCode: "FLAGSHIP_COPY_MISMATCH",
          details: counterpartDifferences(source, destination) });
      }
      continue;
    }
    if (receipt?.phase === "complete") {
      result.conflicts.push({ source, receipt, reasonCode: "COMPLETED_COPY_MISSING" });
      continue;
    }
    const related = flagship.filter(note => !note.archived && identityOf(note) !== id && possibleTextMatch(raw, note));
    if (related.length) {
      result.possible.push({ source, matches: related.map(snapshot), reason: "similarity-is-not-identity" });
      continue;
    }
    result.eligible.push({ status: "eligible", source, logicalID: id });
  }
  return result;
}

function checkCurrent(deps) {
  if (deps.isCurrent?.() !== true) throw new FlagshipMigrationError("ACCOUNT_CHANGED", "The Apple Account changed. Migration paused safely.");
}

function checkOnline(deps) {
  if (deps.isOnline?.() !== true) throw new FlagshipMigrationError("OFFLINE", "You are offline. The original note remains unchanged.");
}

function checkGate(deps) {
  if (deps.enabled !== true || deps.ownerVerified !== true || deps.compatibilityVerified !== true || deps.demo === true) {
    throw new FlagshipMigrationError("MIGRATION_BLOCKED", "Conversion is unavailable until the verified owner and supported-client safety checks are enabled.");
  }
  checkCurrent(deps);
  checkOnline(deps);
}

function sourceMatchesExpected(expected, current) {
  return sameLegacySource(expected, current) && current.shared === false && current.bodyAvailable === true &&
    current.bodySupported === true && current.attachmentsVerified === true && current.ancestryKnown === true &&
    !current.hasPendingDraft;
}

function ensureHash(value, label) {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/iu.test(value)) {
    throw new FlagshipMigrationError("UNSUPPORTED_SOURCE", "The " + label + " could not be verified.");
  }
}

async function digest(value) {
  if (!(value instanceof Uint8Array)) throw new FlagshipMigrationError("UNSUPPORTED_SOURCE", "The original note bytes could not be verified.");
  const hash = await crypto.subtle.digest("SHA-256", value);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function flagshipDigest(value) {
  if (typeof value === "string") return digest(new TextEncoder().encode(value));
  return digest(value);
}

function receiptSnapshot(note) {
  return {
    recordName: note.recordName,
    recordType: note.recordType,
    logicalID: identityOf(note),
    revision: note.revision,
    bodyDigest: note.bodyDigest,
    metadataDigest: note.metadataDigest,
    attachmentsDigest: note.attachmentsDigest,
    placementDigest: note.placementDigest,
    archived: Boolean(note.archived),
    archivedAt: note.archivedAt ?? null
  };
}

function makeReceipt(accountID, source, destination, phase, marker, extra = {}) {
  return {
    format: RECEIPT_FORMAT,
    version: 1,
    accountID,
    marker,
    phase,
    source: receiptSnapshot(source),
    destination: destination ? receiptSnapshot(destination) : null,
    updatedAt: Date.now(),
    ...extra
  };
}

async function persistReceipt(deps, receipt) {
  checkGate(deps);
  const saved = await deps.checkpoints.write(deps.accountID, receipt);
  checkGate(deps);
  if (saved?.phase !== receipt.phase || saved?.marker !== receipt.marker) {
    throw new FlagshipMigrationError("CHECKPOINT_UNVERIFIED", "The migration progress could not be confirmed. The original remains recoverable.");
  }
}

function ensureConvertible(source, converted) {
  if (!converted || converted.supported !== true || !(converted.body instanceof Uint8Array) ||
      !Array.isArray(converted.attachments) || converted.attachmentsVerified !== true) {
    throw new FlagshipMigrationError("NEEDS_REVIEW", "The note’s formatting or attachments could not be preserved and verified.");
  }
  for (const [value, name] of [[converted.metadataDigest, "note details"],
    [converted.attachmentsDigest, "attachments"], [converted.placementDigest, "folder location"]]) ensureHash(value, name);
  if (converted.metadataDigest !== source.metadataDigest || converted.attachmentsDigest !== source.attachmentsDigest ||
      converted.placementDigest !== source.placementDigest || converted.roundTripDigest !== source.bodyDigest) {
    throw new FlagshipMigrationError("NEEDS_REVIEW", "The converted note would change its details, attachments, or location.");
  }
}

function destinationMatches(destination, expected, digestValue) {
  return Boolean(destination && destination.shared === false && !destination.deleted &&
    identityOf(destination) === expected.logicalID && destination.recordName === expected.recordName &&
    destination.bodyDigest === digestValue && destination.metadataDigest === expected.metadataDigest &&
    destination.attachmentsDigest === expected.attachmentsDigest && destination.placementDigest === expected.placementDigest);
}

function receiptAllowsArchiveRecovery(receipt, source) {
  return Boolean(receipt?.phase === "copied" && receipt.archiveAt && source.archived === true &&
    source.archivedAt === receipt.archiveAt && source.recordName === receipt.source?.recordName &&
    source.recordType === receipt.source?.recordType && identityOf(source) === receipt.source?.logicalID &&
    source.bodyDigest === receipt.source?.bodyDigest && source.metadataDigest === receipt.source?.metadataDigest &&
    source.attachmentsDigest === receipt.source?.attachmentsDigest && source.placementDigest === receipt.source?.placementDigest);
}

function resumableCandidate(raw, source, receipt, matches) {
  if (!receipt || !["prepared", "copied", "source-archived"].includes(receipt.phase) ||
      !hasCurrentEvidence(raw) || !source.logicalID || source.shared !== false || source.deleted ||
      !source.bodyAvailable || !source.bodySupported || !source.conversionVerified || !source.attachmentsVerified ||
      source.hasPendingDraft || !source.ancestryKnown) return null;
  const original = receipt.source;
  const originallyArchived = receipt.originallyArchived ?? original?.archived;
  if (typeof originallyArchived !== "boolean" || original?.recordName !== source.recordName ||
      original?.recordType !== source.recordType || original?.logicalID !== source.logicalID ||
      original?.bodyDigest !== source.bodyDigest || original?.metadataDigest !== source.metadataDigest ||
      original?.attachmentsDigest !== source.attachmentsDigest || original?.placementDigest !== source.placementDigest) return null;

  if (receipt.phase === "prepared") {
    if (source.revision !== original.revision || source.archived !== originallyArchived ||
        source.archivedAt !== original.archivedAt) return null;
  } else if (receipt.phase === "copied") {
    const unchanged = source.revision === original.revision && source.archived === originallyArchived &&
      source.archivedAt === original.archivedAt;
    const archiveAckLost = !originallyArchived && source.archived === true && source.archivedAt === receipt.archiveAt;
    if (!unchanged && !archiveAckLost) return null;
  } else if (!source.archived || source.archivedAt !== receipt.archiveAt || source.revision !== original.revision) {
    return null;
  }

  if (matches.length > 1) return null;
  const destination = matches[0];
  if (!destination) return receipt.phase === "prepared" && !receipt.destination
    ? { status: "resume", source, logicalID: source.logicalID, receipt } : null;
  if (!hasCurrentEvidence(destination) || destination.recordName !== "rich-note-" + source.logicalID ||
      identityOf(destination) !== source.logicalID || destination.shared !== false || destination.deleted ||
      (destination.archived || receipt.destination?.archived ? destination.bodyDigest !== source.convertedBodyDigest || destination.metadataDigest !== source.metadataDigest ||
        destination.attachmentsDigest !== source.attachmentsDigest || destination.placementDigest !== source.placementDigest
        : !activeCounterpart(source, destination))) return null;
  if (receipt.destination && (receipt.destination.recordName !== destination.recordName ||
      receipt.destination.logicalID !== source.logicalID || receipt.destination.bodyDigest !== destination.bodyDigest ||
      receipt.destination.metadataDigest !== destination.metadataDigest ||
      receipt.destination.attachmentsDigest !== destination.attachmentsDigest ||
      receipt.destination.placementDigest !== destination.placementDigest)) return null;
  const activatedAfterSourceArchive = receipt.phase === "source-archived" && !originallyArchived && !destination.archived;
  if (!destination.archived && !activatedAfterSourceArchive && (originallyArchived || receipt.destination?.archived)) return null;
  if (receipt.destination && destination.revision !== receipt.destination.revision && !activatedAfterSourceArchive) return null;
  return { status: "resume", source, logicalID: source.logicalID, receipt };
}

/** Copy, independently read back, conditionally archive, and verify one note. */
export async function migrateFlagshipNote(candidate, deps) {
  checkGate(deps);
  if (!candidate?.source || !["eligible", "verified", "resume", "repair-archive"].includes(candidate.status) || !deps.accountID ||
      typeof deps.withLock !== "function" || !deps.sources?.read || !deps.sources?.archive ||
      !deps.flagship?.read || !deps.flagship?.create || !deps.flagship?.setArchived ||
      !deps.convert || !deps.checkpoints?.read || !deps.checkpoints?.write) {
    throw new TypeError("A verified private migration adapter is required.");
  }
  const expected = candidate.source;
  if (!candidate.logicalID || candidate.logicalID !== expected.logicalID ||
      !expected.recordName || !expected.revision || !hasCurrentEvidence(expected)) {
    throw new FlagshipMigrationError("NEEDS_REVIEW", "The scan evidence is incomplete. Run a new read-only scan.");
  }
  if (candidate.status === "verified" && (!candidate.destination ||
      !activeCounterpart(expected, candidate.destination))) {
    throw new FlagshipMigrationError("NEEDS_REVIEW", "The existing counterpart no longer matches the verified scan.");
  }
  const sourceKey = expected.recordName;
  return deps.withLock("arbor.flagship-migration.v1\u001f" + deps.accountID + "\u001f" + sourceKey, async () => {
    checkGate(deps);
    let prior = await deps.checkpoints.read(deps.accountID, sourceKey);
    checkGate(deps);
    let source = await deps.sources.read(sourceKey);
    checkGate(deps);
    if (prior?.accountID && prior.accountID !== deps.accountID) {
      throw new FlagshipMigrationError("ACCOUNT_CHANGED", "This migration belongs to a different Apple Account.");
    }
    if (prior?.phase === "complete") {
      const [latestSource, latestDestination] = await Promise.all([
        deps.sources.read(sourceKey), deps.flagship.read(expected.logicalID)
      ]);
      checkGate(deps);
      if (sameReceipt(prior, latestSource, latestDestination)) return { status: "complete", reused: true, copiesCreated: 0, archiveWrites: 0 };
      if (candidate.status === "repair-archive" && sourceMatchesExpected(expected, latestSource) &&
          latestDestination?.revision === candidate.destination?.revision && hasCurrentEvidence(latestDestination) &&
          completedArchiveRepair(prior, latestSource, latestDestination)) {
        const archiveAt = Date.now();
        let writeError;
        try { await deps.sources.archive(sourceKey, latestSource.revision, prior.marker, archiveAt); }
        catch (error) { writeError = error; }
        checkGate(deps);
        const saved = await deps.sources.read(sourceKey);
        checkGate(deps);
        if (saved?.archived && saved.archivedAt === archiveAt && sameContentAndMetadata(latestSource, saved)) {
          return { status: "complete", reused: true, copiesCreated: 0, archiveWrites: 1 };
        }
        if (writeError) throw writeError;
        throw new FlagshipMigrationError("SOURCE_CHANGED", "iCloud did not confirm the legacy archive.");
      }
      throw new FlagshipMigrationError("NEEDS_REVIEW", "A completed migration changed later. Both versions remain available for review.");
    }
    if (candidate.status === "repair-archive") throw new FlagshipMigrationError("NEEDS_REVIEW", "The completed migration receipt could not be verified.");
    if (prior && (prior.source?.recordName !== sourceKey || prior.source?.recordType !== expected.recordType ||
        prior.source?.logicalID !== expected.logicalID || prior.source?.bodyDigest !== expected.bodyDigest ||
        prior.source?.metadataDigest !== expected.metadataDigest || prior.source?.attachmentsDigest !== expected.attachmentsDigest ||
        prior.source?.placementDigest !== expected.placementDigest)) {
      throw new FlagshipMigrationError("NEEDS_REVIEW", "Saved migration evidence no longer matches this note. Review both copies.");
    }
    if (["needs-review", "recovered"].includes(prior?.phase)) {
      throw new FlagshipMigrationError("NEEDS_REVIEW", "This migration was paused for owner review.");
    }
    const originallyArchived = prior?.originallyArchived ?? prior?.source?.archived ?? expected.archived;
    if (prior?.phase === "source-archived" &&
        (source?.archived !== true || source.archivedAt !== prior.archiveAt || source.revision !== prior.source?.revision)) {
      throw new FlagshipMigrationError("SOURCE_CHANGED", "The archived original changed after the last verified step.");
    }
    if (source?.shared !== false || source.bodySupported !== true || source.attachmentsVerified !== true ||
        source.ancestryKnown !== true || source.hasPendingDraft) {
      throw new FlagshipMigrationError("NEEDS_REVIEW", "This note is shared, unsupported, or has unresolved local changes.");
    }
    if (!sourceMatchesExpected(expected, source) && !receiptAllowsArchiveRecovery(prior, source)) {
      throw new FlagshipMigrationError("SOURCE_CHANGED", "The original changed after the scan. Review both versions before continuing.");
    }
    if (!(source.bodyBytes instanceof Uint8Array) || await digest(source.bodyBytes) !== source.bodyDigest) {
      throw new FlagshipMigrationError("SOURCE_CHANGED", "The original note bytes do not match the scanned revision.");
    }

    const converted = await deps.convert(source);
    checkGate(deps);
    ensureConvertible(source, converted);
    const convertedDigest = await digest(converted.body);

    const marker = prior?.marker || "flagship-cutover-" + expected.logicalID;
    const archiveAt = prior?.archiveAt ?? (originallyArchived ? source.archivedAt : Date.now());
    let receipt = prior || makeReceipt(deps.accountID, source, null, "prepared", marker, { archiveAt, originallyArchived });
    if (!prior) await persistReceipt(deps, receipt);

    let destination = await deps.flagship.read(expected.logicalID);
    checkGate(deps);
    let copiesCreated = 0;
    const reusingActive = Boolean(destination && !destination.archived && !originallyArchived &&
      (candidate.status === "verified" || prior && !prior.destination?.archived));
    if (destination) {
      if (reusingActive ? !activeCounterpart(expected, destination) : !destinationMatches(destination, {
        ...expected,
        recordName: "rich-note-" + expected.logicalID,
        metadataDigest: converted.metadataDigest,
        attachmentsDigest: converted.attachmentsDigest,
        placementDigest: converted.placementDigest
      }, convertedDigest)) {
        throw new FlagshipMigrationError("COUNTERPART_CONFLICT", "A different Flagship note already uses this identity. No version was overwritten.");
      }
      const activatedAfterInterruptedWrite = prior?.phase === "source-archived" && !originallyArchived && !destination.archived;
      if (source.archived && !destination.archived && !activatedAfterInterruptedWrite &&
          !(reusingActive && receiptAllowsArchiveRecovery(prior, source))) {
        throw new FlagshipMigrationError("COUNTERPART_CONFLICT", "The existing Flagship note has a different archive state. Review both copies.");
      }
      if (candidate.status === "eligible" && !prior) {
        throw new FlagshipMigrationError("COUNTERPART_CONFLICT", "A Flagship note appeared after the scan. Run a fresh scan before continuing.");
      }
      if (candidate.status === "verified" && (candidate.destination.revision !== destination.revision ||
          !activeCounterpart(expected, destination))) {
        throw new FlagshipMigrationError("COUNTERPART_CONFLICT", "The verified Flagship note changed after the scan. Review both copies.");
      }
    } else {
      if (candidate.status === "verified" || prior?.destination) {
        throw new FlagshipMigrationError("COUNTERPART_CONFLICT", "The verified Flagship note is no longer available.");
      }
      const beforeCreate = await deps.sources.read(sourceKey);
      checkGate(deps);
      if (!sourceMatchesExpected(expected, beforeCreate)) throw new FlagshipMigrationError("SOURCE_CHANGED", "The original changed before the copy was created.");
      const attachmentCopy = await deps.copyAttachments?.(source, converted) || { verified: converted.attachments.length === 0 };
      checkGate(deps);
      if (attachmentCopy.verified !== true || attachmentCopy.digest !== undefined && attachmentCopy.digest !== converted.attachmentsDigest) {
        throw new FlagshipMigrationError("MISSING_ASSETS", "Attachment bytes could not be independently verified. The original remains unchanged.");
      }
      try {
        await deps.flagship.create({
          logicalID: expected.logicalID,
          body: converted.body,
          metadata: converted.metadata,
          attachments: converted.attachments,
          path: converted.stagedPath,
          archived: true,
          // Keep the deterministic destination hidden in Archive until the
          // legacy source's archive write has been independently confirmed.
          archivedAt: archiveAt,
          createdAt: source.createdAt,
          modifiedAt: source.modifiedAt,
          starred: source.starred === true,
          marker
        });
      } catch (error) {
        checkGate(deps);
        // A lost acknowledgement may have committed. Resolve the deterministic
        // destination before allowing another create attempt.
        destination = await deps.flagship.read(expected.logicalID);
        checkGate(deps);
        if (!destinationMatches(destination, {
          ...expected,
          recordName: "rich-note-" + expected.logicalID,
          metadataDigest: converted.metadataDigest,
          attachmentsDigest: converted.attachmentsDigest,
          placementDigest: converted.placementDigest
        }, convertedDigest)) throw error;
      }
      if (!destination) destination = await deps.flagship.read(expected.logicalID);
      checkGate(deps);
      if (!destinationMatches(destination, {
        ...expected,
        recordName: "rich-note-" + expected.logicalID,
        metadataDigest: converted.metadataDigest,
        attachmentsDigest: converted.attachmentsDigest,
        placementDigest: converted.placementDigest
      }, convertedDigest) || !destination.archived) {
        throw new FlagshipMigrationError("COPY_UNVERIFIED", "The Flagship copy could not be verified. The original remains available.");
      }
      copiesCreated = destination.createdHere === false ? 0 : 1;
    }

    const latestBeforeArchive = await deps.sources.read(sourceKey);
    checkGate(deps);
    const sourceAlreadyArchivedByThisRun = receiptAllowsArchiveRecovery(receipt, latestBeforeArchive);
    if (!sourceAlreadyArchivedByThisRun && !sourceMatchesExpected(expected, latestBeforeArchive)) {
      throw new FlagshipMigrationError("SOURCE_CHANGED", "The original changed after the copy was verified. The legacy note was not archived.");
    }
    if (prior?.phase !== "source-archived") {
      receipt = makeReceipt(deps.accountID, expected, destination, "copied", marker,
        { archiveAt, sourceArchiveRevision: latestBeforeArchive.revision, originallyArchived });
      await persistReceipt(deps, receipt);
    }

    source = latestBeforeArchive;
    if (!source.archived) {
      if (reusingActive) {
        const currentDestination = await deps.flagship.read(expected.logicalID);
        checkGate(deps);
        if (!activeCounterpart(expected, currentDestination) || currentDestination.revision !== destination.revision) {
          throw new FlagshipMigrationError("COUNTERPART_CONFLICT", "The Flagship copy changed before the legacy archive.");
        }
      }
      try {
        await deps.sources.archive(sourceKey, source.revision, marker, archiveAt);
      } catch (error) {
        checkGate(deps);
        const uncertain = await deps.sources.read(sourceKey);
        checkGate(deps);
        if (!receiptAllowsArchiveRecovery(receipt, uncertain)) throw error;
        source = uncertain;
      }
      if (!source.archived) source = await deps.sources.read(sourceKey);
      checkGate(deps);
    }
    if (!source?.archived || source.archivedAt !== archiveAt || !sameContentAndMetadata(expected, source)) {
      receipt = makeReceipt(deps.accountID, expected, destination, "needs-review", marker,
        { archiveAt, originallyArchived, reason: "source-archive-readback-mismatch", observedRevision: source?.revision || null });
      await persistReceipt(deps, receipt);
      throw new FlagshipMigrationError("SOURCE_CHANGED", "The original changed while archiving. Both copies were kept for review.");
    }
    receipt = makeReceipt(deps.accountID, source, destination, "source-archived", marker, { archiveAt, originallyArchived });
    await persistReceipt(deps, receipt);

    if (!originallyArchived && destination.archived) {
      const currentSource = await deps.sources.read(sourceKey);
      checkGate(deps);
      if (!currentSource?.archived || currentSource.archivedAt !== archiveAt || !sameContentAndMetadata(expected, currentSource)) {
        receipt = makeReceipt(deps.accountID, expected, destination, "needs-review", marker,
          { archiveAt, originallyArchived, reason: "source-changed-before-activation", observedRevision: currentSource?.revision || null });
        await persistReceipt(deps, receipt);
        throw new FlagshipMigrationError("SOURCE_CHANGED", "The original changed before activation. Both copies were kept for review.");
      }
      destination = await deps.flagship.setArchived(expected.logicalID, destination.revision, false, null, marker);
      checkGate(deps);
    }

    const [verifiedSource, verifiedDestination] = await Promise.all([
      deps.sources.read(sourceKey), deps.flagship.read(expected.logicalID)
    ]);
    checkGate(deps);
    const destinationVerified = reusingActive
      ? activeCounterpart(expected, verifiedDestination) && verifiedDestination.revision === destination.revision
      : destinationMatches(verifiedDestination, {
          ...expected,
          recordName: "rich-note-" + expected.logicalID,
          metadataDigest: converted.metadataDigest,
          attachmentsDigest: converted.attachmentsDigest,
          placementDigest: converted.placementDigest
        }, convertedDigest) && verifiedDestination.archived === originallyArchived;
    if (!verifiedSource?.archived || verifiedSource.archivedAt !== archiveAt || !sameContentAndMetadata(expected, verifiedSource) ||
        !destinationVerified) {
      receipt = makeReceipt(deps.accountID, expected, verifiedDestination || destination, "needs-review", marker,
        { archiveAt, originallyArchived, reason: "final-readback-mismatch", observedRevision: verifiedSource?.revision || null });
      await persistReceipt(deps, receipt);
      throw new FlagshipMigrationError("FINAL_VERIFICATION_FAILED", "The final copies did not match the verified migration plan. Nothing was deleted.");
    }
    receipt = makeReceipt(deps.accountID, verifiedSource, verifiedDestination, "complete", marker, { archiveAt, originallyArchived });
    await persistReceipt(deps, receipt);
    return { status: "complete", reused: copiesCreated === 0, copiesCreated, archiveWrites: originallyArchived ? 0 : 1 };
  });
}

/** Restore the archived legacy original without overwriting the Flagship copy. */
export async function restoreFlagshipLegacy(candidate, deps, { confirmed = false } = {}) {
  checkGate(deps);
  if (!confirmed) throw new FlagshipMigrationError("CONFIRMATION_REQUIRED", "Confirm that both versions should remain in the active library.");
  if (!candidate?.source?.recordName || !candidate.source.logicalID || !deps.accountID ||
      typeof deps.withLock !== "function" || !deps.sources?.read || !deps.sources?.restore ||
      !deps.flagship?.read || !deps.checkpoints?.read || !deps.checkpoints?.write) {
    throw new TypeError("A verified private recovery adapter is required.");
  }
  const expected = candidate.source;
  return deps.withLock("arbor.flagship-migration.v1\u001f" + deps.accountID + "\u001f" + expected.recordName, async () => {
    checkGate(deps);
    const prior = await deps.checkpoints.read(deps.accountID, expected.recordName);
    checkGate(deps);
    if (prior?.accountID !== deps.accountID || !["complete", "recovered"].includes(prior.phase) ||
        prior.source?.recordName !== expected.recordName || prior.source?.logicalID !== expected.logicalID) {
      throw new FlagshipMigrationError("NEEDS_REVIEW", "A verified migration record is required before recovery.");
    }
    const [source, destination] = await Promise.all([
      deps.sources.read(expected.recordName), deps.flagship.read(expected.logicalID)
    ]);
    checkGate(deps);
    if (!source || source.shared !== false || source.deleted || !destination || destination.shared !== false) {
      throw new FlagshipMigrationError("NEEDS_REVIEW", "Both private copies must still be available before recovery.");
    }
    if (prior.phase === "recovered" && !source.archived) {
      return { status: "recovered", reused: true, destinationChanged: destination.revision !== prior.destination?.revision };
    }
    if (!source.archived) throw new FlagshipMigrationError("NEEDS_REVIEW", "The legacy original is no longer in Archive.");
    const destinationBefore = receiptSnapshot(destination);
    await deps.sources.restore(expected.recordName, source.revision, prior.marker);
    checkGate(deps);
    const [restored, latestDestination] = await Promise.all([
      deps.sources.read(expected.recordName), deps.flagship.read(expected.logicalID)
    ]);
    checkGate(deps);
    if (!restored || restored.archived || !sameContentAndMetadata(source, restored) || !latestDestination || latestDestination.shared !== false) {
      throw new FlagshipMigrationError("RECOVERY_UNVERIFIED", "The restored original could not be verified. Neither copy was deleted.");
    }
    const destinationChanged = latestDestination.revision !== prior.destination?.revision ||
      latestDestination.bodyDigest !== prior.destination?.bodyDigest ||
      latestDestination.metadataDigest !== prior.destination?.metadataDigest ||
      latestDestination.attachmentsDigest !== prior.destination?.attachmentsDigest;
    const receipt = makeReceipt(deps.accountID, restored, prior.destination || destinationBefore, "recovered", prior.marker,
      { archiveAt: prior.archiveAt ?? null, destinationChanged,
        originallyArchived: prior.originallyArchived ?? prior.source?.archived ?? false });
    await persistReceipt(deps, receipt);
    return { status: "recovered", reused: false, destinationChanged };
  });
}
