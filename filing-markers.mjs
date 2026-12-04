// The existing encrypted metadata record type is available in private custom zones.
// A marker describes one placement at one revision. A later move or edit has a
// different identity and cannot inherit an old Keep or a stale browser's approval.
const zone = {zoneName:"ArborFilingProvenanceV1"};
const type = "ArborMetadataState";
const missing = new Set(["UNKNOWN_ITEM","NOT_FOUND","RECORD_NOT_FOUND"]);
const encoder = new TextEncoder();

async function markerName(account, noteId, revision, folderId) {
  const data = encoder.encode(JSON.stringify([account,noteId,revision,folderId]));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256",data));
  return "Placement-" + Array.from(hash,b=>b.toString(16).padStart(2,"0")).join("");
}

export function placementMarkers(client, account, appleId, current) {
  let ready;
  function check() { if (!current()) throw Error("The filing account changed."); }
  function verifyZone(row) {
    if (row.zoneID && (row.zoneID.zoneName !== zone.zoneName ||
        [row.zoneID.ownerName,row.zoneID.ownerRecordName].some(v=>v && v !== appleId && v !== "_defaultOwner"))) throw Error("Unexpected marker zone.");
  }
  function decode(row, expected) {
    verifyZone(row);
    if (missing.has(row.serverErrorCode)) return;
    if (row.serverErrorCode || row.recordType !== type || !row.recordChangeTag || row.share || row.parent) throw Error("Unverified placement marker.");
    const value = JSON.parse(row.fields.payloadJSON.value);
    if (value.account !== account || value.noteId !== expected.id || value.revision !== expected.revision ||
        value.folderId !== expected.folderId || !["pending","keep","manual"].includes(value.disposition)) throw Error("Invalid placement marker.");
    return {accountId:account,noteId:value.noteId,folderId:value.folderId,revision:value.revision,
      disposition:value.disposition,moveId:value.moveId,tag:row.recordChangeTag,terms:[]};
  }
  async function read(evidence) {
    const signals = [];
    for (let i=0;i<evidence.length;i+=200) {
      check();
      const slice = evidence.slice(i,i+200);
      const names = await Promise.all(slice.map(e=>markerName(account,e.id,e.revision,e.folderId)));
      const requests = new Map(names.map((name,index)=>[name,slice[index]]));
      let reply;
      try { reply = await client.lookupRecords(names,zone,["payloadJSON"]); }
      catch (error) { if (error.code === "ZONE_NOT_FOUND" && current()) return []; throw error; }
      check();
      for (const row of reply.records) {
        if (!requests.has(row.recordName)) throw Error("Unexpected placement marker.");
        const e = requests.get(row.recordName);
        requests.delete(row.recordName);
        if (row.serverErrorCode === "ZONE_NOT_FOUND") continue;
        const signal = decode(row,e);
        if (signal) signals.push(signal);
      }
      if (requests.size) throw Error("Incomplete placement markers.");
    }
    return signals;
  }
  async function record(noteId,revision,folderId,disposition,moveId) {
    check();
    if (!noteId || !revision || !folderId || !moveId) throw Error("Incomplete placement identity.");
    ready ||= client.ensureRecordZone(zone).catch(error=>{ ready = null; throw error; });
    await ready;
    const key = {id:noteId,revision,folderId};
    let [known] = await read([key]);
    const name = await markerName(account,noteId,revision,folderId);
    const payload = JSON.stringify({account,noteId,revision,folderId,disposition,moveId});
    const confirmed = marker => marker?.moveId === moveId && marker.disposition === disposition;
    const canConfirm = marker => marker?.moveId === moveId && marker.disposition === "pending" && disposition === "keep";
    for (let attempt = 0; attempt < 2; attempt++) {
      check();
      if (confirmed(known)) return true;
      if (known && !canConfirm(known)) return false;
      try {
        if (known) await client.updateEncryptedStringRecord(type,name,"payloadJSON",payload,known.tag,zone);
        else await client.createEncryptedStringRecord(type,name,"payloadJSON",payload,zone);
      } catch (error) {
        // A content save can carry the pending marker to this revision while
        // Keep is creating it. Recover only from a verified same-move record.
        [known] = await read([key]);
        if (confirmed(known)) return true;
        if (!canConfirm(known)) throw error;
        continue;
      }
      [known] = await read([key]);
      if (confirmed(known)) return true;
      if (!canConfirm(known)) return false;
    }
    return false;
  }
  return {read,record};
}
