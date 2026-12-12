import { RECIPE, canonicalID, decodeIntelligence, encodeIntelligence, isUUID, sha256 } from "./intelligence-wire.mjs";
import { unusableGeneratedTitle } from "./local-note-title.mjs";
import { privateFilingIds } from "./filing-private.mjs";

const zone = {zoneName:"ArborIntelligenceV1"};
const richZone = {zoneName:"ArborRichDocuments-v1"};
const legacyZone = {zoneName:"ArborNotes"};
const type = "ArborMetadataState";
const absent = new Set(["UNKNOWN_ITEM","NOT_FOUND","RECORD_NOT_FOUND","ZONE_NOT_FOUND"]);
const limit = 800_000;
const utf8 = new TextEncoder();
function requireValid(condition) {
  if (!condition) throw Error("Unverified private intelligence");
}
function privateRow(row, requested, scope, owner) {
  return row && row.recordName === requested && !row.share && !row.parent && !row.shareInfo &&
    (!row.zoneID || (row.zoneID.zoneName === scope.zoneName &&
     [row.zoneID.ownerName,row.zoneID.ownerRecordName].every(v=>!v || v===owner || v==="_defaultOwner")));
}

export function intelligenceStore({client, appleId, current}) {
  let ready;
  const check = () => requireValid(appleId && current());
  async function lookup(names, scope=zone) {
    check();
    const values = new Map();
    if (!names.length) return values;
    let reply;
    try { reply = await client.lookupRecords(names, scope, ["payloadJSON"]); }
    catch (error) {
      check();
      if (error.code === "ZONE_NOT_FOUND" && scope === zone) return values;
      throw error;
    }
    check();
    const pending = new Set(names);
    for (const row of reply.records) {
      requireValid(pending.delete(row.recordName) && privateRow(row,row.recordName,scope,appleId));
      if (absent.has(row.serverErrorCode)) continue;
      const field = row.fields?.payloadJSON;
      requireValid(!row.serverErrorCode && row.recordType === type && row.recordChangeTag &&
        field?.isEncrypted !== false && typeof field?.value === "string" && field.value.length <= limit);
      values.set(row.recordName,{tag:row.recordChangeTag,value:JSON.parse(field.value)});
    }
    requireValid(!pending.size);
    return values;
  }
  async function save(name, value, previous, valid, scope=zone) {
    check();
    const json = JSON.stringify(value);
    requireValid(utf8.encode(json).length <= limit);
    if (scope === zone) {
      ready ||= client.ensureRecordZone(zone).catch(error=>{ready=null; throw error;});
      await ready;
    }
    check();
    requireValid(await valid());
    check();
    const row = previous ?
      await client.updateEncryptedStringRecord(type,name,"payloadJSON",json,previous.tag,scope) :
      await client.createEncryptedStringRecord(type,name,"payloadJSON",json,scope);
    check();
    requireValid(privateRow(row,name,scope,appleId) && row.recordChangeTag && row.recordChangeTag !== previous?.tag);
    return row;
  }
  async function verifySources(sources) {
    check();
    const owned = await privateFilingIds(client,appleId,sources.map(s=>s.id),current);
    const result = new Set();
    for (const scope of [richZone,legacyZone]) {
      const batch = sources.filter(s=>owned.has(s.id) && (s.kind==="rich") === (scope===richZone));
      if (!batch.length) continue;
      check();
      const rows = await client.lookupRecords(batch.map(s=>s.name),scope,
        ["noteUUID","contentFingerprint","relativePath","archivedAt","permanentlyDeletedAt","schemaEpoch","bodyStorageRaw"]);
      check();
      for (const s of batch) {
        const matching = rows.records.filter(row=>row.recordName===s.name);
        const row = matching[0], f = row?.fields;
        if (matching.length!==1 || !privateRow(row,s.name,scope,appleId) || row.serverErrorCode || row.deleted ||
            row.recordType !== "ArborNote" || row.recordChangeTag !== s.revision ||
            canonicalID(f?.noteUUID?.value)!==s.id || f.archivedAt?.value!=null ||
            f.permanentlyDeletedAt?.value!=null || f.bodyStorageRaw?.value==="deleted" || /^Archive\//iu.test(f.relativePath?.value || "")) continue;
        if (s.kind==="rich" && (f.schemaEpoch?.value!==2 || f.contentFingerprint?.value!==s.source)) continue;
        result.add(s.id);
      }
    }
    return result;
  }
  // Removal notifications can arrive late, after a restore. Read the source
  // again before conditionally removing only the matching derived row.
  async function forget({id,kind,name}) {
    if (!isUUID(id) || !name || !["rich","markdown","folder"].includes(kind)) return;
    if (kind==="rich" && name!=="rich-note-"+id) return;
    const scope = kind==="rich" ? richZone : legacyZone;
    const keys = [[zone,(kind==="folder" ? "profile-" : "note-")+id]];
    if (kind==="rich") keys.push([richZone,"generated-title-"+id]);
    for (const [target,key] of keys) {
      const old = (await lookup([key],target)).get(key);
      if (!old || old.value?.version!==1) continue;
      if (target===richZone ? old.value.noteID!==id :
          old.value.id!==id || (kind!=="folder" && old.value.kind!==kind)) continue;
      const {records}=await client.lookupRecords([name],scope,["noteUUID","schemaEpoch","bodyStorageRaw"]);
      check();
      const head=records?.[0];
      if (records?.length!==1 || !privateRow(head,name,scope,appleId)) return;
      const tombstone = kind==="markdown" && head.recordType==="ArborNote" &&
        canonicalID(head.fields?.noteUUID?.value)===id && head.fields?.schemaEpoch?.value===2 &&
        head.fields?.bodyStorageRaw?.value==="deleted";
      if (!tombstone && !["UNKNOWN_ITEM","NOT_FOUND","RECORD_NOT_FOUND"].includes(head.serverErrorCode)) return;
      await client.modifyRecords([{operationType:"delete",record:{recordName:key,recordChangeTag:old.tag}}],target,true);
    }
  }
  return {lookup,save,verifySources,forget};
}

export function intelligenceSync({client,appleId,current,isCurrentSource,retry,claimMissing=true}) {
  const store = intelligenceStore({client,appleId,current});
  const published = new Set(), running = new Set();
  const valid = s => current() && isCurrentSource(s);
  const token = (s,views) => JSON.stringify([s.id,s.kind,s.source,Boolean(views)]);
  async function identity(note) {
    const ref = note.portable;
    if (!ref || !isUUID(ref.id) || !ref.revision || !note.complete || !valid(ref)) return null;
    const source = ref.kind==="rich" ? ref.source : await sha256(JSON.stringify([note.authoredTitle,note.body]));
    if (!/^[0-9a-f]{64}$/u.test(source)) return null;
    return {...ref,source};
  }
  // The private record is an expiring lease, never a lock on the document.
  const owner=crypto.randomUUID(), deferred=new Map();
  let wake;
  function postpone(entry) {
    const id=entry.note.id;
    entry.waitForPeer=true;
    deferred.set(id,{revision:entry.sourceRevision,until:Date.now()+6000});
    if (retry && !wake) wake=setTimeout(()=>{
      wake=null;
      deferred.clear();
      if (current()) retry();
    },6200);
  }
  function waiting(entry) {
    const held=deferred.get(entry.note.id);
    return held?.revision===entry.sourceRevision && held.until>Date.now();
  }
  async function owns(s) {
    const key="work-"+s.id, row=(await store.lookup([key])).get(key)?.value;
    return valid(s) && row?.owner===owner && row.source===s.source && row.expiresAt>Date.now();
  }
  async function claim(s, active) {
    const key="work-"+s.id, prior=(await store.lookup([key])).get(key);
    if (!active() || !valid(s)) return false;
    const now=Date.now(), value=prior?.value;
    if (value?.source===s.source && value.expiresAt>now)
      return value.owner===owner && !running.has(token(s,true));
    await store.save(key,{version:1,recipe:RECIPE,source:s.source,owner,expiresAt:now+90000},
      prior,()=>active() && valid(s));
    return active() && await owns(s);
  }
  // Fetch only a bounded cold batch. A failure must not delay capture or disable local search.
  async function restore(entries, active) {
    const refs = (await Promise.all(entries.map(async entry=>({entry,s:await identity(entry.note)}))))
      .filter(({s})=>s && valid(s));
    if (!refs.length || !active()) return;
    const allowed = await store.verifySources(refs.map(r=>r.s));
    if (!active()) return;
    const safe = refs.filter(({s})=>allowed.has(s.id) && valid(s));
    const rows = await store.lookup(safe.map(({s})=>"note-"+s.id));
    await Promise.all(safe.map(async ({s,entry})=>{
      if (!active() || !valid(s)) return;
      const name="note-"+s.id;
      let prior=rows.get(name);
      let restored=decodeIntelligence(prior?.value,s,entry,entry.viewHashes);
      let claimed=false;
      // A directional verification must report a missing result without
      // trying to take a lease and synthesize that result on this device.
      if (claimMissing && (!restored || (entry.requireViews && !restored.views))) {
        entry.waitForPeer=true;
        try {
          claimed=await claim(s,active);
          if (!active() || !valid(s) || !claimed) return;
          prior=(await store.lookup([name])).get(name);
          if (!active() || !valid(s)) return;
          restored=decodeIntelligence(prior?.value,s,entry,entry.viewHashes);
          entry.waitForPeer=false;
        } catch { return; }
      }
      entry.portableReceipt = {s,prior,claimed};
      if (!restored) return;
      entry.reusedVectors = restored.gte;
      entry.pendingInputs = [];
      entry.previousViews = restored.views || entry.previousViews;
      Object.assign(entry.artifacts,{topics:restored.topics,summary:restored.summary});
      if (restored.views || !entry.requireViews) published.add(token(s,restored.views));
    }));
  }

  async function publish(entry, record) {
    const s = entry.portableReceipt?.s || await identity(entry.note);
    if (!s || !valid(s)) return;
    const key = token(s,record.recallViews);
    if (published.has(key) || running.has(key)) return;
    running.add(key);
    try {
      const name = "note-"+s.id;
      const prior = entry.portableReceipt ? entry.portableReceipt.prior : (await store.lookup([name])).get(name);
      if (!valid(s)) return;
      if (!entry.portableReceipt && prior?.value?.source===s.source && prior.value.recipe===RECIPE &&
          (prior.value.views || !record.recallViews)) {published.add(key);return;}
      if (prior && (prior.value.version !== 1 || prior.value.recipe !== RECIPE ||
          prior.value.kind !== s.kind || prior.value.id !== s.id)) return;
      const payload = encodeIntelligence(s,record);
      await store.save(name,payload,prior,async()=>valid(s) &&
        (await store.verifySources([s])).has(s.id) && valid(s) &&
        (!entry.portableReceipt?.claimed || await owns(s)));
      published.add(key);
    } finally {running.delete(key);}
  }

  async function title(note, generate, eligible) {
    const id = note.recordName.slice(10);
    const s = {kind:"rich",id,name:note.recordName,revision:note.revision,source:note.bodyFingerprint};
    if (!isUUID(id) || !valid(s) || !eligible()) return "";
    const name = "generated-title-"+id;
    const prior = (await store.lookup([name],richZone)).get(name);
    const existing = prior?.value;
    if (!valid(s) || !eligible()) return "";
    if (existing && (existing.version!==1 || existing.noteID!==id)) return "";
    if (existing?.bodyFingerprint===s.source && !unusableGeneratedTitle(existing.title)) {
      return typeof existing.title==="string" && existing.title.trim()===existing.title &&
        !/[\r\n\u0085\u2028\u2029]/u.test(existing.title) && [...existing.title].length<=100 &&
        !/^(untitled|new note|voice note)$/iu.test(existing.title) ? existing.title : "";
    }
    const value = await generate();
    if (unusableGeneratedTitle(value) || !eligible() || !valid(s)) return "";
    const metadata = {version:1,noteID:id,bodyFingerprint:s.source,title:value};
    await store.save(name,metadata,prior,async()=>eligible() && valid(s) &&
      (await store.verifySources([s])).has(id) && eligible() && valid(s),richZone);
    return value;
  }
  // Drain existing IndexedDB records on reconnect as well as on first upgrade.
  // Yield between records and retain no note bodies outside the index.
  let draining = false;
  function backfill(documents, memory) {
    if (draining) return;
    draining = true;
    const queue = documents.filter(d=>d.note.portable && d.artifacts && memory.has(d.key));
    async function step() {
      while (current() && queue.length) {
        const document = queue.pop(), record = memory.get(document.key);
        const ref = document.note.portable;
        if (!record || (document.requireViews && !record.recallViews) ||
            record.sourceRevision !== document.sourceRevision || !valid(ref)) continue;
        if (ref.source && published.has(token(ref,record.recallViews))) continue;
        try { await publish(document,record); }
        catch { break; }
        await new Promise(resolve=>setTimeout(resolve,250));
      }
      draining = false;
    }
    void step().catch(()=>{draining=false;});
  }
  async function forget(source) {
    for (const key of published) if (JSON.parse(key)[0]===source.id) published.delete(key);
    await store.forget(source);
  }
  return {restore,publish,title,store,backfill,forget,waiting,postpone};
}
