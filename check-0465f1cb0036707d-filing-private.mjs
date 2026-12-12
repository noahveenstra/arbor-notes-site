import { collaborationZoneName, viewingZoneName } from "./check-0465f1cb0036707d-cloudkit-share-reader.mjs";

// A source record can be private while its collaboration checkpoint lives in a
// separate zone. Check both editing and published-view roots without reading snapshots.
export async function privateFilingIds(client, accountID, ids, current) {
  const result = new Set(ids);
  const absent = new Set(["UNKNOWN_ITEM", "NOT_FOUND", "RECORD_NOT_FOUND"]);
  for (const name of [collaborationZoneName, viewingZoneName]) {
    const zoneID = { zoneName: name, ownerRecordName: accountID };
    for (let start = 0; start < ids.length; start += 200) {
      if (!current()) throw Error("Account changed.");
      const batch = ids.slice(start, start + 200);
      let response;
      try { response = await client.lookupRecords(batch, zoneID, ["currentSnapshotRecordName"]); }
      catch (error) {
        if (!current()) throw error;
        if (error.code === "ZONE_NOT_FOUND") break;
        throw error;
      }
      const pending = new Set(batch);
      for (const row of response.records || []) {
        if (!pending.delete(row.recordName) || row.zoneID && (row.zoneID.zoneName !== name ||
            [row.zoneID.ownerName, row.zoneID.ownerRecordName].some(owner => owner != null && ![accountID, "_defaultOwner"].includes(owner)))) {
          throw Error("Unknown sharing state.");
        }
        if (row.serverErrorCode) {
          if (!absent.has(row.serverErrorCode) && row.serverErrorCode !== "ZONE_NOT_FOUND") throw Error("Sharing lookup failed.");
        } else if (!row.deleted) {
          if (row.recordType !== "ArborCollaborativeNote") throw Error("Unexpected sharing record.");
          result.delete(row.recordName);
        }
      }
      if (pending.size || !current()) throw Error("Incomplete sharing lookup.");
    }
  }
  return result;
}
