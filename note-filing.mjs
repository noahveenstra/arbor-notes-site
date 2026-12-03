import { filingSnapshot } from "./filing-snapshot.mjs";
import { filingReceiptCurrent, importReceiptPrefix } from "./filing-eligibility.mjs";
import { matchExistingFolder } from "./folder-matcher.mjs";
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
  const library = await filingSnapshot({ ...context, noteIds: new Set(receipts.map(receipt => receipt.noteId)),
    importIds: new Set(receipts.filter(receipt => receipt.origin === "import").map(receipt => receipt.noteId)) });
  const moves = [];
  for (const receipt of receipts) {
    const source = library.sources.get(receipt.noteId);
    if (!source || !filingReceiptCurrent(receipt, { accountId: context.accountId, noteId: source.projection.id,
        revision: source.projection.revision, folder: source.folderId, archived: false, writable: true })) continue;
    const match = matchExistingFolder({ ...library, note: source.projection });
    const folder = library.folders.find(folder => folder.id === match.folderId);
    if (match.status === "matched" && folder) moves.push({ receipt, folder, source, library, context,
      title: context.titleFor?.(receipt.noteId) || source.projection.title || source.projection.body.split("\n")[0].slice(0, 120) });
  }
  return moves;
}

async function writeLegacy(context, record, folder, allowed, validate = async () => true) {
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

export async function applyFiling(plan, allowed) {
  const { context, library, receipt, source, folder } = plan;
  const current = () => context.current() && allowed() && context.receiptCurrent(receipt);
  const validate = async () => current() && await context.privateNote(source.record, true) && await library.unchanged() && current();
  if (!current()) return null;
  const id = receipt.noteId, moveId = crypto.randomUUID();
  const title = plan.title;
  if (context.isRich(id)) {
    const ok = await context.richLibrary.withFilingHandle(id.slice(10), handle => handle.relocate({
      revision: receipt.revision, approvedRevision: receipt.origin === "import" ? receipt.revision : undefined, from: "", to: folder.path, moveId, allowed: current, validate }));
    if (!ok) return null;
    return { title, path: folder.path, async undo() {
      if (!context.current() || !await context.privateNote(source.record, true)) return false;
      return context.richLibrary.withFilingHandle(id.slice(10), async handle => {
        await handle.sync();
        const revision = handle.undoRevision(moveId);
        return !!revision && handle.relocate({ revision, from: folder.path, to: "", moveId, undo: true, allowed: context.current });
      });
    } };
  }
  if (!context.native) {
    const path = folder.path + "/" + source.record.fields.relativePath.value.split("/").pop();
    if (!library.pathAvailable(path, id) || context.pathOccupied(path, id)) return null;
  }
  const saved = await writeLegacy(context, source.record, folder, current, validate);
  if (!saved) return null;
  context.forgetImport(id);
  return { title, path: folder.path, async undo() {
    const validate = async () => {
      if (context.native) return true;
      const originalPath = source.record.fields.relativePath.value;
      return await library.pathAvailableNow(originalPath, id) && !context.pathOccupied(originalPath, id);
    };
    return context.current() && Boolean(await writeLegacy(context, saved, null, context.current, validate));
  } };
}
