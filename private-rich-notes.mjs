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

export async function openPrivateFlagshipMigrationReceipts() {
  const current = session;
  if (!current?.isCurrent()) throw new Error("Sign in to Arbor to read private migration progress.");
  const [{ CloudKitEncryptedWebServices }, { flagshipMigrationReceipts }] = await Promise.all([
    import("./cloudkit-encrypted-web-services.mjs?v=arb-441-fixed-length-upload-20261204"),
    import("./flagship-migration-receipts.mjs")
  ]);
  const { config, transport, accountID } = current;
  if (!current.isCurrent() || config.environment !== "production" || !accountID ||
      typeof transport?.fetchForSession !== "function" || !transport.authTokenStore) {
    throw new Error("A private Arbor production account is required.");
  }
  const client = new CloudKitEncryptedWebServices({
    containerIdentifier: config.containerIdentifier, environment: "production", apiToken: config.apiToken, databaseScope: "private",
    authTokenStore: {
      getToken(container) { if (current.isCurrent()) return transport.authTokenStore.getToken(container); },
      putToken(...args) { if (current.isCurrent()) transport.authTokenStore.putToken(...args); }
    },
    fetchImpl: (input, init) => transport.fetchForSession(input, init, current.isCurrent)
  });
  return flagshipMigrationReceipts(client, accountID, current.isCurrent);
}

export async function openPrivateAttachmentOriginals(note, noteCurrent, inventory = null) {
  const bound = session;
  const current = () => bound === session && bound?.isCurrent() && noteCurrent();
  if (!current() || bound.config.attachmentPreview !== true) throw new Error("Private attachments are unavailable.");
  const [{ privateOriginals, phoneInventory }, { CloudKitEncryptedWebServices }, { containerIdentifier }] = await Promise.all([
    import("./attachments/cloud.mjs"), import("./cloudkit-encrypted-web-services.mjs?v=arb-441-fixed-length-upload-20261204"), import("./cloudkit-share-reader.mjs")
  ]);
  const { transport, config, accountID } = bound;
  if (!current() || config.environment !== "production" || config.containerIdentifier !== containerIdentifier) {
    throw new Error("A private Arbor production session is required.");
  }
  const replica = transport.replicaDatabase;
  if ("replicaDatabase" in transport && (replica?.databaseScope !== "private" || typeof replica.readAsset !== "function")) {
    throw new Error("An unlocked private replica is required.");
  }
  const client = replica ?? new CloudKitEncryptedWebServices({
    containerIdentifier: config.containerIdentifier, environment: "production", apiToken: config.apiToken, databaseScope: "private",
    authTokenStore: {
      getToken(container) { if (current()) return transport.authTokenStore.getToken(container); },
      putToken(...args) { if (current()) transport.authTokenStore.putToken(...args); }
    },
    fetchImpl: (input, init) => transport.fetchForSession(input, init, current)
  });
  // Read only the note identity. Its rich body may be a large asset itself.
  const files = inventory && await phoneInventory(client, accountID, note, current);
  if (files && !files.length) return { files };
  const legacy = inventory?.legacy;
  const name = legacy || "rich-note-" + note, zone = { zoneName: legacy ? "ArborNotes" : "ArborRichDocuments-v1" };
  const row = await client.lookupRecord(name, legacy ? ["noteUUID"] : ["noteUUID", "schemaEpoch"], zone);
  const owner = row?.zoneID?.ownerRecordName || row?.zoneID?.ownerName;
  if (!current() || row.recordName !== name || row.recordType !== "ArborNote" || !row.recordChangeTag ||
      (legacy ? String(row.fields?.noteUUID?.value).toLowerCase() !== note :
        row.fields?.noteUUID?.value !== note || row.fields?.schemaEpoch?.value !== 2) || row.parent || row.share || row.shareInfo ||
      (row.zoneID && row.zoneID.zoneName !== zone.zoneName) || (owner && owner !== "_defaultOwner" && owner !== accountID)) {
    throw new Error("A saved private note is required for this attachment.");
  }
  return { ...privateOriginals(client, accountID, note, current), files };
}

// A version can outlive its open editor, including when the user removes an
// attachment before its first successful upload. Finish that original before
// publishing any historical reference to another browser.
export async function retainVersionOriginals(scope, note, ids, current) {
  const { attachmentStaging } = await import("./attachments/staging.mjs");
  const staging = attachmentStaging(scope, note, current);
  const originals = await openPrivateAttachmentOriginals(note, current);
  for (const id of ids) await staging.retain(id, () => originals);
}
