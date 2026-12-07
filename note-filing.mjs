import { matchExistingFolder } from "./folder-matcher.mjs";
import { filingSnapshot } from "./filing-snapshot.mjs";
import { filingReceiptCurrent, importReceiptPrefix } from "./filing-eligibility.mjs";
import { adaptiveMatch, folderProfiles } from "./filing-profiles.mjs";
import { createNoteMetadataUpdate } from "./note-metadata.mjs";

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

export async function proposeFilings(context, receipts) {
  if (!receipts.length || !context.current()) return [];
  const corrections = context.adaptiveEnabled ? context.feedback.read().filter(f=>f.disposition === "undo").slice(-200) : [];
  const noteIds = new Set([...receipts.map(r=>r.noteId),...corrections.map(f=>f.noteId)]);
  const library = await filingSnapshot({ ...context, noteIds,
    importIds: new Set(receipts.filter(receipt => receipt.origin === "import").map(receipt => receipt.noteId)) });
  let profiles;
  if (context.adaptiveEnabled) {
    const approvals = await context.markers.read(library.evidence);
    const localCorrections = corrections.filter(signal => library.sources.has(signal.noteId) &&
      library.folders.some(folder=>folder.id === signal.folderId));
    profiles = folderProfiles(library,[...localCorrections,...approvals],context.profileCache);
  }
  const moves = [];
  for (const receipt of receipts) {
    const source = library.sources.get(receipt.noteId);
    if (!source || !filingReceiptCurrent(receipt, { accountId: context.accountId, noteId: source.projection.id,
        revision: source.projection.revision, folder: source.folderId, archived: false, writable: true })) continue;
    const match = profiles ? adaptiveMatch(library, source.projection, profiles) : matchExistingFolder({...library, note:source.projection});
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
  const validate = async () => current() && await context.privateNote(source.record, true) &&
    await library.unchanged() && await verifyAllowed() && current();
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
      revision: receipt.revision, approvedRevision: receipt.origin === "import" ? receipt.revision : undefined, from: "", to: folder.path, moveId, allowed: current, validate }) && handle.undoRevision(moveId));
    if (!savedRevision) return null;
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
      if (undone) recordSignal("undo");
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
