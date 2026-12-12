import {canonicalID,isUUID} from "./intelligence-wire.mjs";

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
  let zoneMissingUntil = 0;
  const cache = new Map();
  const cacheLifetime = 5 * 60_000;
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
  async function readExact(evidence) {
    if (Date.now() < zoneMissingUntil) return [];
    const now = Date.now(), signals = [], pending = [];
    for (const entry of evidence) {
      check();
      const name = await markerName(account, entry.id, entry.revision, entry.folderId);
      const cached = cache.get(name);
      if (cached && now - cached.checked < cacheLifetime) {
        if (cached.signal) signals.push(cached.signal);
      } else pending.push({ name, entry });
    }
    for (let i=0;i<pending.length;i+=200) {
      check();
      const slice = pending.slice(i,i+200);
      const requests = new Map(slice.map(item=>[item.name,item.entry]));
      let reply;
      try { reply = await client.lookupRecords(slice.map(item=>item.name),zone,["payloadJSON"]); }
      catch (error) {
        if (error.code === "ZONE_NOT_FOUND" && current()) {
          zoneMissingUntil = Date.now() + cacheLifetime;
          return [];
        }
        throw error;
      }
      check();
      for (const row of reply.records) {
        if (!requests.has(row.recordName)) throw Error("Unexpected placement marker.");
        const e = requests.get(row.recordName);
        requests.delete(row.recordName);
        const signal = row.serverErrorCode === "ZONE_NOT_FOUND" ? undefined : decode(row,e);
        cache.set(row.recordName, { checked: Date.now(), signal: signal || null });
        if (signal) signals.push(signal);
      }
      if (requests.size) throw Error("Incomplete placement markers.");
    }
    return signals;
  }
  // Record names and change tags are opaque. Only the folder UUID inside the
  // hashed tuple is canonicalized. Old clients used both UUID spellings.
  async function read(evidence) {
    const aliases = new Map();
    const key = (id,rev,folder) => JSON.stringify([id,rev,canonicalID(folder)]);
    for (const e of evidence) {
      const id = canonicalID(e.folderId);
      const forms = isUUID(id) ? new Set([id,id.toUpperCase(),e.folderId]) : [id];
      for (const folderId of forms) aliases.set(JSON.stringify([e.id,e.revision,folderId]),{...e,folderId});
    }
    const rows = await readExact([...aliases.values()]);
    const byKey = new Map();
    for (const row of rows) {
      const k = key(row.noteId,row.revision,row.folderId);
      const prior = byKey.get(k);
      if (prior && (row.moveId !== prior.moveId || row.disposition !== prior.disposition))
        throw Error("Conflicting placement markers.");
      if (!prior || row.folderId===canonicalID(row.folderId)) byKey.set(k,row);
    }
    return evidence.flatMap(e=>{
      const row=byKey.get(key(e.id,e.revision,e.folderId));
      return row ? [{...row,wireFolder:row.folderId,folderId:e.folderId}] : [];
    });
  }
  async function record(noteId,revision,folderId,disposition,moveId) {
    check();
    if (!noteId || !revision || !folderId || !moveId) throw Error("Incomplete placement identity.");
    zoneMissingUntil = 0;
    ready ||= client.ensureRecordZone(zone).catch(error=>{ ready = null; throw error; });
    await ready;
    const key = {id:noteId,revision,folderId};
    let [known] = await read([key]);
    folderId = known?.wireFolder ?? canonicalID(folderId);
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
        cache.delete(name);
        [known] = await read([key]);
        if (confirmed(known)) return true;
        if (!canConfirm(known) || known.wireFolder!==folderId) throw error;
        continue;
      }
      cache.delete(name);
      [known] = await read([key]);
      if (confirmed(known)) return true;
      if (!canConfirm(known)) return false;
    }
    return false;
  }
  return {read,record};
}
