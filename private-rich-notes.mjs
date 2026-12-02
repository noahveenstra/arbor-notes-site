// The ordinary Apple sign-in flow owns the session. Each store keeps the account
// generation it opened with, even if the app later binds a different account.
let session;

export function bindPrivateRichNotes(current) {
  session = current;
}

export function privateRichNotesAvailable() {
  return Boolean(session?.isCurrent());
}

export async function openPrivateRichNotes() {
  const current = session;
  if (!current?.isCurrent()) throw new Error("Sign in to Arbor to open private rich notes.");
  const { cloudKitDocuments } = await import("./rich-document/writer.mjs");
  if (!current.isCurrent()) throw new Error("The Apple Account changed while opening private rich notes.");
  return cloudKitDocuments(current);
}
