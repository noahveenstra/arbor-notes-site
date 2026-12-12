// A receipt is local evidence of an acknowledged creation. It contains no note text.
// It stays tied to this account, this record and the exact saved revision.
export function newUnfiledReceipt({ accountId, noteId, revision, origin, folder, created }) {
  if (created !== true || folder !== "" || !["capture", "authored", "import"].includes(origin)) return null;
  if (![accountId, noteId, revision].every(id => typeof id === "string" && id.trim())) return null;
  return { accountId, noteId, revision, origin };
}

export function filingReceiptCurrent(receipt, { accountId, noteId, revision, folder, writable, archived }) {
  return !!receipt && writable === true && archived === false && folder === "" &&
    receipt.accountId === accountId && receipt.noteId === noteId && receipt.revision === revision &&
    !!newUnfiledReceipt({ ...receipt, folder, created: true });
}

export const importReceiptPrefix = "arbor.web.auto-filing-import.v1.";

export function rememberNewImport(storage, input) {
  const receipt = newUnfiledReceipt({ ...input, origin: "import" });
  if (!receipt) return;
  const key = importReceiptPrefix + encodeURIComponent(receipt.accountId) + "." + encodeURIComponent(receipt.noteId);
  try { storage.setItem(key, JSON.stringify(receipt)); }
  catch { /* Import succeeds even when this browser cannot remember filing eligibility. */ }
}

export function knownFilingImport(accountId, noteId) {
  if (!accountId || !noteId) return false;
  try {
    const key = importReceiptPrefix + encodeURIComponent(accountId) + "." + encodeURIComponent(noteId);
    const receipt = JSON.parse(globalThis.localStorage.getItem(key));
    return receipt?.accountId === accountId && receipt.noteId === noteId && receipt.origin === "import";
  } catch { return false; }
}

export function filingTitle(native, userTitle, imported) {
  return native && !imported ? userTitle || "" : "";
}

// Legacy Web Markdown can prepend the import filename to the authored text.
// The filename envelope is recognizable even on a browser without a receipt.
export function filingMarkdownSource(raw, native, path, imported) {
  if (native) return raw;
  const header = /^([^\n]*)\r?\n\r?\n/u.exec(raw);
  const stem = (path || "").split("/").pop().replace(/\.md$/iu, "");
  return header && (imported || header[1].trim().toLowerCase() === stem.toLowerCase()) ? raw.slice(header[0].length) : raw;
}
