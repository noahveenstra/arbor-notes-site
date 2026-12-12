import {canonicalID} from "./intelligence-wire.mjs";
import { matchExistingFolder } from "./folder-matcher.mjs";
import { filingSnapshot } from "./filing-snapshot.mjs";
import { filingReceiptCurrent, importReceiptPrefix } from "./filing-eligibility.mjs";
import { contentMatch } from "./filing-content.mjs";
import { adaptiveMatch, folderProfiles, semanticFolderMatch } from "./filing-profiles.mjs";
import { createNoteMetadataUpdate } from "./note-metadata.mjs";
import { verifiedOrganization } from "./organization-features.mjs";

// Filing evidence is a projection of the library the regular sync already
// loaded. Keep it for this account/session and replace it only when that local
// snapshot changes; do not replay both CloudKit zones for each new note.
const localSnapshots = new WeakMap();

function snapshotNotReady() {
  return Object.assign(new Error("The synced note snapshot is not ready yet."), { code: "FILING_SNAPSHOT_NOT_READY" });
}

export function localFilingReceipts(storage, accountId, journalPrefix) {
  const receipts = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    const importPrefix = importReceiptPrefix + encodeURIComponent(accountId) + ".";
    if (!key?.startsWith(importPrefix) && !(journalPrefix && key?.startsWith(journalPrefix))) continue;
    try {
      const item = JSON.parse(storage.getItem(key));
      const rich = key.startsWith(journalPrefix) && !!journalPrefix;
      const receipt = rich ? item?.filingReceipt : item;
      if (receipt?.accountId !== accountId) continue;
      if (rich ? !item.sending && !item.removed && item.draft === item.base && item.revision === receipt.revision &&
          receipt.noteId === "rich-note-" + item.id && key === journalPrefix + item.id :
          key === importPrefix + encodeURIComponent(receipt.noteId)) receipts.push(receipt);
    } catch { /* A partial local journal cannot authorize a move. */ }
  }
  return receipts;
}

export async function proposeFilings(context, receipts, reportDecision) {
  if (!receipts.length || !context.current()) return [];
  async function snapshotFor(options) {
    let localSnapshot;
    if (context.localFilingSnapshot) {
      localSnapshot = await context.localFilingSnapshot();
      // If the app has not finished its normal sync yet, defer filing. Do not
      // start a second full-library CloudKit scan to compensate for that.
      if (!context.current()) return null;
      if (!localSnapshot) throw snapshotNotReady();
    }
    return filingSnapshot({ ...context, ...options, localSnapshot });
  }
  const corrections = context.adaptiveEnabled ? context.feedback.read().filter(f=>f.disposition === "undo").slice(-200) : [];
  const imports = receipts.filter(receipt => receipt.origin === "import");
  const version = context.filingSnapshotVersion?.();
  let cached = version && localSnapshots.get(context);
  if (!cached || cached.version !== version || imports.length) {
    const library = await snapshotFor({ noteIds: new Set(imports.map(r=>r.noteId)),
      importIds: new Set(imports.map(receipt => receipt.noteId)) });
    if (!library) {
      if (!context.current()) return [];
      throw snapshotNotReady();
    }
    cached = { version, library };
    if (version && !imports.length) localSnapshots.set(context, cached);
  }
  const library = cached.library;
  const snapshotVersion = cached.version;
  // The selected source and destination are revalidated individually before
  // writing. Unrelated edits no longer trigger a full-zone change-feed probe.
  if (snapshotVersion) {
    library.unchanged = async () => context.current() && context.filingSnapshotVersion?.() === snapshotVersion;
  }
  for (const receipt of receipts) {
    if (receipt.origin === "import" || library.sources.has(receipt.noteId)) continue;
    if (!context.receiptCurrent(receipt)) continue;
    const note = context.richLibrary?.notes.get(receipt.noteId);
    if (!note) {
      // A receipt without a local rich projection is unusual (for example, an
      // older journal). Preserve the prior verified path as a bounded fallback.
      const refreshed = await snapshotFor({ noteIds: new Set([receipt.noteId]) });
      if (!refreshed) continue;
      const source = refreshed.sources.get(receipt.noteId);
      if (source) library.sources.set(receipt.noteId, source);
      continue;
    }
    if (note.revision !== receipt.revision || note.folderPath || note.shared || note.archived ||
        typeof note.filingText !== "string") continue;
    const record = { recordName: receipt.noteId, fields: { noteUUID: { value: receipt.noteId.slice("rich-note-".length) } } };
    if (!await context.privateNote(record, true) || !context.current()) continue;
    const projection = { id: receipt.noteId, revision: receipt.revision, title: "",
      body: note.filingText, accountId: context.accountId };
    projection.organization = await verifiedOrganization(projection.title, projection.body,
      context.organizationFor?.(receipt.noteId, receipt.revision));
    if (!context.current() || !context.receiptCurrent(receipt)) continue;
    library.sources.set(receipt.noteId, { record, folderId: "", projection });
  }
  let profiles;
  if (context.adaptiveEnabled) {
    reportDecision?.("placement-provenance-unavailable");
    const approvals = await context.markers.read(library.evidence);
    const localCorrections = corrections.filter(signal => signal.accountId === context.accountId &&
      library.folders.some(folder=>canonicalID(folder.id) === canonicalID(signal.folderId)));
    profiles = await context.learnedProfiles?.(library,approvals,localCorrections) ??
      folderProfiles(library,[...localCorrections,...approvals],context.profileCache);
    if (!context.current()) return [];
  }
  const moves = [];
  reportDecision?.("source-ineligible");
  for (const receipt of receipts) {
    const source = library.sources.get(receipt.noteId);
    if (!source || !filingReceiptCurrent(receipt, { accountId: context.accountId, noteId: source.projection.id,
        revision: source.projection.revision, folder: source.folderId, archived: false, writable: true })) continue;
    if (!context.current() || !context.receiptCurrent(receipt)) continue;
    const coldStartEligible = receipt.origin === "capture" || receipt.origin === "authored";
    let match = profiles ? adaptiveMatch(library, source.projection, profiles, { coldStartEligible }) :
      matchExistingFolder({...library, note:source.projection});
    if (profiles && coldStartEligible && context.folderModels?.embed) {
      match = await contentMatch(library,source.projection,profiles,match,context.folderModels.embed);
      if (!context.current() || !context.receiptCurrent(receipt)) continue;
    }
    if (profiles && coldStartEligible && context.folderModels && match.status !== "matched") {
      match = await semanticFolderMatch(library, source.projection, profiles, match, context.folderModels);
      if (!context.current() || !context.receiptCurrent(receipt)) continue;
    }
    reportDecision?.(match.reason);
    const folder = library.folders.find(folder => folder.id === match.folderId);
    if (match.status === "matched" && folder) moves.push({ receipt, folder, source, library, context,
      title: context.titleFor?.(receipt.noteId) || source.projection.title || source.projection.body.split("\n")[0].slice(0, 120) });
  }
  return moves;
}

export async function writeLegacy(context, record, folder, allowed, validate = async () => true) {
  const { current, database, zoneID } = context;
  const native = record.recordType === "CD_CapturedNote";
  const name = record.recordName;
  const lookup = async () => {
    const reply = await database.fetchRecords([name], { zoneID });
    const found = reply?.records?.[0];
    if (!current() || reply?.hasErrors || reply?.errors?.length || reply?.records?.length !== 1 ||
        found?.recordName !== name || found.recordType !== record.recordType || found.serverErrorCode) throw new Error("Note unavailable.");
    return found;
  };
  const fresh = await lookup();
  if (fresh.recordChangeTag !== record.recordChangeTag || !await context.privateNote(fresh, true) || !allowed()) return null;
  const key = native ? "folderID" : "relativePath";
  const filename = fresh.fields.relativePath?.value?.split("/").pop();
  if (!native && !filename) return null;
  const value = native ? folder?.id ?? null : (folder ? folder.path + "/" : "") + filename;
  const op = createNoteMetadataUpdate(fresh, { [key]: { value } });
  if (!current() || !allowed() || !await validate() || !current() || !allowed()) return null;
  const acknowledgement = await context.update(op);
  if (!current() || acknowledgement?.recordName !== name || !acknowledgement.recordChangeTag ||
      acknowledgement.recordChangeTag === record.recordChangeTag || acknowledgement.serverErrorCode) return null;
  const saved = await lookup();
  if (saved.recordChangeTag !== acknowledgement.recordChangeTag ||
      (saved.fields[native ? "CD_folderID" : key]?.value ?? null) !== value) return null;
  context.updated(saved);
  return saved;
}

export async function applyFiling(plan, allowed, verifyAllowed = () => true, moveId = crypto.randomUUID()) {
  const { context, library, receipt, source, folder } = plan;
  const current = () => context.current() && allowed() && context.receiptCurrent(receipt);
  let folderValidated = false;
  const validate = async () => {
    if (!current() || !await context.privateNote(source.record, true)) return false;
    if (!await library.unchanged()) {
      // Normal account sync can advance the local snapshot while this note and
      // its destination are being verified. Only a fresh plan can authorize
      // the move. Keep the current receipt pending in the meantime.
      if (context.localFilingSnapshot && current()) {
        throw Object.assign(new Error("Folder evidence changed before the move."), { code: "FILING_SNAPSHOT_CHANGED" });
      }
      return false;
    }
    return (!context.validateFilingFolder || folderValidated || (folderValidated = await context.validateFilingFolder(folder))) &&
      await verifyAllowed() && current();
  };
  if (!current()) return null;
  const id = receipt.noteId;
  const title = plan.title;
  const recordSignal = disposition => context.adaptiveEnabled && context.current() && context.feedback?.record(id, folder.id, disposition,
    source.projection.title + " " + source.projection.body);
  async function mark(revision, disposition) {
    if (!context.adaptiveEnabled) return true;
    try {
      if (!revision || !context.current()) return false;
      return await context.markers.record(id,revision,folder.id,disposition,moveId);
    } catch { return false; }
  }
  if (context.adaptiveEnabled && (!recordSignal("pending") || !await mark(receipt.revision,"pending"))) return null;
  if (context.isRich(id)) {
    const savedRevision = await context.richLibrary.withFilingHandle(id.slice(10), async handle => await handle.relocate({
      revision: receipt.revision, lease:receipt.lease,
      approvedRevision: receipt.origin === "import" || receipt.lease ? receipt.revision : undefined, from: "", to: folder.path, moveId, allowed: current, validate }) && handle.undoRevision(moveId));
    if (!savedRevision) return null;
    const movedProjection = { ...source.projection, revision: savedRevision };
    library.evidence.push({ id, revision: savedRevision, folderId: folder.id, title: movedProjection.title,
      text: movedProjection.body, organization: movedProjection.organization, accountId: context.accountId });
    library.sources.set(id, { ...source, folderId: folder.id, projection: movedProjection });
    const cached = localSnapshots.get(context);
    if (cached?.library === library && context.filingSnapshotVersion) {
      cached.version = context.filingSnapshotVersion();
      library.unchanged = async () => context.current() && context.filingSnapshotVersion?.() === cached.version;
    }
    await mark(savedRevision,"pending");
    async function keep() {
      if (!context.adaptiveEnabled) return true;
      if (!context.current() || !await context.privateNote(source.record, true)) return false;
      return context.richLibrary.withFilingHandle(id.slice(10), async handle => {
        await handle.sync();
        // Local edits preserve this move ID. Adopting a remote change clears it.
        const currentRevision = handle.undoRevision(moveId);
        return !!currentRevision && context.current() && mark(currentRevision, "keep");
      });
    }
    return { title, path: folder.path, keep, async undo() {
      if (!context.current() || !await context.privateNote(source.record, true)) return false;
      const undone = await context.richLibrary.withFilingHandle(id.slice(10), async handle => {
        await handle.sync();
        const revision = handle.undoRevision(moveId);
        return !!revision && handle.relocate({ revision, from: folder.path, to: "", moveId, undo: true, allowed: context.current });
      });
      if (undone) { localSnapshots.delete(context); recordSignal("undo"); }
      return undone;
    } };
  }
  if (!context.native) {
    const path = folder.path + "/" + source.record.fields.relativePath.value.split("/").pop();
    if (!library.pathAvailable(path, id) || context.pathOccupied(path, id)) return null;
  }
  const saved = await writeLegacy(context, source.record, folder, current, validate);
  if (!saved) return null;
  await mark(saved.recordChangeTag,"pending");
  context.forgetImport(id);
  return { title, path: folder.path, keep: () => mark(saved.recordChangeTag,"keep"), async undo() {
    const validate = async () => {
      if (context.native) return true;
      const originalPath = source.record.fields.relativePath.value;
      return await library.pathAvailableNow(originalPath, id) && !context.pathOccupied(originalPath, id);
    };
    const undone = context.current() && Boolean(await writeLegacy(context, saved, null, context.current, validate));
    if (undone) recordSignal("undo");
    return undone;
  } };
}
