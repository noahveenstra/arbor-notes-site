const zone = Object.freeze({ zoneName: "ArborRichDocuments-v1" });
const type = "ArborMetadataState";
const field = "payloadJSON";
const missing = new Set(["UNKNOWN_ITEM", "NOT_FOUND", "RECORD_NOT_FOUND"]);
const conflicts = new Set(["SERVER_RECORD_CHANGED", "RECORD_CHANGED", "CONFLICT", "RECORD_ALREADY_EXISTS", "ALREADY_EXISTS", "EXISTS"]);
const encoder = new TextEncoder();

async function recordName(accountID, sourceRecordName) {
  const input = encoder.encode(JSON.stringify(["arbor-flagship-cutover-v1", accountID, sourceRecordName]));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", input));
  return "FlagshipCutover-" + Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
}

function check(current) {
  if (!current()) throw new Error("The Apple Account changed during the Flagship migration.");
}

function decode(row, expectedName, accountID, sourceRecordName) {
  const owner = row?.zoneID?.ownerRecordName || row?.zoneID?.ownerName;
  if (!row || row.serverErrorCode || row.recordName !== expectedName || row.recordType !== type ||
      typeof row.recordChangeTag !== "string" || !row.recordChangeTag || row.deleted || row.parent || row.share || row.shareInfo ||
      row.zoneID && (row.zoneID.zoneName !== zone.zoneName || owner && owner !== accountID && owner !== "_defaultOwner")) {
    throw new Error("The migration record could not be verified in this private Apple Account.");
  }
  let payload;
  try { payload = JSON.parse(row.fields?.[field]?.value); }
  catch { throw new Error("The migration progress record could not be read."); }
  if (payload?.format !== "arbor-flagship-cutover-v1" || payload.version !== 1 || payload.accountID !== accountID ||
      payload.source?.recordName !== sourceRecordName || typeof payload.marker !== "string" ||
      !["prepared", "copied", "source-archived", "complete", "needs-review", "recovered"].includes(payload.phase)) {
    throw new Error("The migration progress record has an invalid identity.");
  }
  return { payload, tag: row.recordChangeTag };
}

function missingRecord(error) {
  return missing.has(error?.code || error?.serverErrorCode);
}

function samePayload(left, right) {
  return Boolean(left && right && JSON.stringify(left) === JSON.stringify(right));
}

const phaseOrder = Object.freeze({ prepared: 0, copied: 1, "source-archived": 2, complete: 3, "needs-review": 4, recovered: 5 });

function sameMigration(left, right, { allowRecoveredSource = false } = {}) {
  return Boolean(left && right && left.format === right.format && left.version === right.version &&
    left.accountID === right.accountID && left.marker === right.marker &&
    left.source?.recordName === right.source?.recordName && left.source?.recordType === right.source?.recordType &&
    left.source?.logicalID === right.source?.logicalID &&
    (left.originallyArchived ?? left.source?.archived) === (right.originallyArchived ?? right.source?.archived) &&
    (allowRecoveredSource || left.source?.bodyDigest === right.source?.bodyDigest &&
      left.source?.metadataDigest === right.source?.metadataDigest && left.source?.attachmentsDigest === right.source?.attachmentsDigest &&
      left.source?.placementDigest === right.source?.placementDigest) &&
    (!left.destination || !right.destination || left.destination.recordName === right.destination.recordName &&
      left.destination.logicalID === right.destination.logicalID && left.destination.bodyDigest === right.destination.bodyDigest &&
      left.destination.metadataDigest === right.destination.metadataDigest && left.destination.attachmentsDigest === right.destination.attachmentsDigest &&
      left.destination.placementDigest === right.destination.placementDigest) &&
    (left.archiveAt ?? null) === (right.archiveAt ?? null));
}

function mayAdvance(previous, next) {
  if (!sameMigration(previous, next, { allowRecoveredSource: previous?.phase === "complete" && next?.phase === "recovered" })) return false;
  if (previous.phase === next.phase) return true;
  if (previous.phase === "needs-review" || previous.phase === "recovered" || previous.phase === "complete") return false;
  if (next.phase === "needs-review") return true;
  if (next.phase === "recovered") return previous.phase === "complete";
  return phaseOrder[next.phase] === phaseOrder[previous.phase] + 1;
}

/** Encrypted account-scoped receipts in the existing private rich-document zone. */
export function flagshipMigrationReceipts(client, accountID, current) {
  if (!client || client.databaseScope !== "private" || typeof accountID !== "string" || !accountID || typeof current !== "function") {
    throw new TypeError("A signed-in private CloudKit account is required.");
  }

  async function lookup(sourceRecordName) {
    check(current);
    const name = await recordName(accountID, sourceRecordName);
    let row;
    try { row = await client.lookupRecord(name, [field], zone); }
    catch (error) {
      check(current);
      if (missingRecord(error) || error?.code === "ZONE_NOT_FOUND") return { name, row: null, payload: null, tag: null };
      throw error;
    }
    check(current);
    const decoded = decode(row, name, accountID, sourceRecordName);
    return { name, row, payload: decoded.payload, tag: decoded.tag };
  }

  async function read(sourceRecordName) {
    if (typeof sourceRecordName !== "string" || !sourceRecordName) throw new TypeError("A legacy source identity is required.");
    return (await lookup(sourceRecordName)).payload;
  }

  async function readMany(sourceRecordNames) {
    const names = [...new Set(sourceRecordNames)];
    if (names.some(name => typeof name !== "string" || !name)) throw new TypeError("Legacy source identities are required.");
    if (!names.length) return [];
    const requested = new Map(await Promise.all(names.map(async source => [await recordName(accountID, source), source])));
    const all = [];
    for (let offset = 0; offset < requested.size; offset += 200) {
      check(current);
      const slice = [...requested.keys()].slice(offset, offset + 200);
      let reply;
      try { reply = await client.lookupRecords(slice, zone, [field]); }
      catch (error) {
        check(current);
        if (error?.code === "ZONE_NOT_FOUND") return [];
        throw error;
      }
      check(current);
      const records = new Map((reply?.records || []).map(row => [row.recordName, row]));
      for (const name of slice) {
        const source = requested.get(name), row = records.get(name);
        if (!row || missingRecord(row)) continue;
        all.push(decode(row, name, accountID, source).payload);
      }
    }
    return all;
  }

  async function write(scope, receipt) {
    if (scope !== accountID || receipt?.accountID !== accountID || !receipt.source?.recordName) {
      throw new Error("The migration receipt belongs to a different Apple Account.");
    }
    const payload = JSON.stringify(receipt);
    if (encoder.encode(payload).length > 24_000) throw new RangeError("The migration receipt is too large.");
    check(current);
    await client.ensureRecordZone(zone);
    check(current);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const known = await lookup(receipt.source.recordName);
      if (samePayload(known.payload, receipt)) return known.payload;
      if (known.payload && (!mayAdvance(known.payload, receipt) || phaseOrder[known.payload.phase] > phaseOrder[receipt.phase])) {
        if (sameMigration(known.payload, receipt) && phaseOrder[known.payload.phase] > phaseOrder[receipt.phase]) return known.payload;
        throw Object.assign(new Error("Another browser changed this migration. Run a fresh scan before continuing."), { code: "CHECKPOINT_CONFLICT" });
      }
      try {
        if (known.row) {
          await client.updateEncryptedStringRecord(type, known.name, field, payload, known.tag, zone);
        } else {
          await client.createEncryptedStringRecord(type, known.name, field, payload, zone);
        }
      } catch (error) {
        check(current);
        const afterFailure = await lookup(receipt.source.recordName);
        if (samePayload(afterFailure.payload, receipt)) return afterFailure.payload;
        if (afterFailure.payload && (!sameMigration(afterFailure.payload, receipt) ||
            phaseOrder[afterFailure.payload.phase] > phaseOrder[receipt.phase])) {
          throw Object.assign(new Error("Another browser changed this migration. Run a fresh scan before continuing."), { code: "CHECKPOINT_CONFLICT" });
        }
        if (!conflicts.has(error?.code) && error?.httpStatus !== 409) throw error;
        continue;
      }
      const verified = await lookup(receipt.source.recordName);
      if (samePayload(verified.payload, receipt)) return verified.payload;
      throw Object.assign(new Error("CloudKit did not confirm this migration checkpoint."), { code: "CHECKPOINT_UNVERIFIED" });
    }
    throw Object.assign(new Error("The migration checkpoint changed in another browser. Try a fresh scan."), { code: "CHECKPOINT_CONFLICT" });
  }

  return { read, readMany, write };
}
