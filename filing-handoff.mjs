// The private rich zone is shared with the note, so the new-note request and
// the final placement can each be committed atomically with their source.
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const zone = {zoneName:"ArborRichDocuments-v1"};
const type = "ArborMetadataState";
const key = id => "filing-v1-"+id;
const terminal = new Set(["filed","abstained","cancelled"]);
const writable = job => job.state==="pending" || job.state==="claimed";
const origins = new Set(["authored","capture"]);
const digest = /^[a-f0-9]{64}$/;
const requireValid = ok => { if (!ok) throw Error("Unverified automatic filing request"); };

function operation(job, tag) {
  return {operationType:tag?"update":"create",record:{
    recordName:key(job.id),recordType:type,...(tag ? {recordChangeTag:tag} : {}),
    fields:{payloadJSON:{type:"STRING",isEncrypted:true,value:JSON.stringify(job)}}
  }};
}

export function creationRequest(id,source,options,now=Date.now()) {
  if (!options) return null;
  const {origin,owner}=options;
  requireValid(uuid.test(id) && uuid.test(owner) && origins.has(origin) && digest.test(source));
  return operation({version:1,id,source,revision:"",origin,state:"pending",owner,until:now+30000});
}

export function readRequest(row, owner) {
  const field=row?.fields?.payloadJSON, z=row?.zoneID;
  requireValid(row?.recordType===type && row.recordChangeTag && !row.deleted && !row.serverErrorCode &&
    !row.share && !row.parent && !row.shareInfo && (!z || z.zoneName===zone.zoneName &&
      [z.ownerName,z.ownerRecordName].every(n=>!n || n===owner || n==="_defaultOwner")) &&
    typeof field?.value==="string" && field.value.length<4096 && field.isEncrypted!==false);
  const j=JSON.parse(field.value);
  requireValid(j?.version===1 && uuid.test(j.id) && row.recordName===key(j.id) && uuid.test(j.owner) &&
    digest.test(j.source) && origins.has(j.origin) && typeof j.revision==="string" &&
    (j.state==="pending" || j.revision || j.state==="cancelled") &&
    Number.isSafeInteger(j.until) && (writable(j)?j.until>0:terminal.has(j.state)&&j.until===0));
  return j;
}

// A new body and its outstanding request must advance together. A manual
// move, archive or a different author's edit invalidates the old request.
export function revisedRequest(row, account, previous, source, options, now=Date.now()) {
  let job;
  try { job=readRequest(row,account); } catch { return null; }
  if (!writable(job) || job.id!==previous.id || job.source!==previous.bodyFingerprint ||
      job.revision && job.revision!==previous.revision) return null;
  const next=options?.owner===job.owner && options?.origin===job.origin && digest.test(source)
    ? {...job,state:"pending",revision:"",source,until:now+30000}
    : {...job,state:"cancelled",until:0};
  return operation(next,row.recordChangeTag);
}

export function filingHandoff({client,owner,appleId,current,now=Date.now}) {
  const check=()=>requireValid(current() && uuid.test(owner) && appleId);
  async function read(id) {
    check();
    let row;
    try { row=await client.lookupRecord(key(id),["payloadJSON"],zone); }
    catch (e) { if (["UNKNOWN_ITEM","NOT_FOUND","RECORD_NOT_FOUND"].includes(e.code)) return null; throw e; }
    check();
    requireValid(row?.recordName===key(id));
    return {job:readRequest(row,appleId),tag:row.recordChangeTag};
  }
  async function update(job,tag) {
    check();
    const row=await client.updateEncryptedStringRecord(type,key(job.id),"payloadJSON",JSON.stringify(job),tag,zone);
    check();
    requireValid(row?.recordName===key(job.id) && !row.serverErrorCode && row.recordChangeTag && row.recordChangeTag!==tag);
    return row.recordChangeTag;
  }
  async function claim(id,note,receipt,valid) {
    check();
    if (!uuid.test(id) || !note || note.recordName!=="rich-note-"+id || note.shared!==false ||
        note.archived || note.folderPath || note.removed || !note.filingEligible ||
        !note.revision || !digest.test(note.bodyFingerprint)) return null;
    const prior=await read(id);
    if (!prior || !writable(prior.job) || !valid()) return null;
    const {job,tag}=prior, time=now();
    if (job.owner!==owner && job.until>time) return {wait:job.until-time};
    if (job.source!==note.bodyFingerprint || job.revision && job.revision!==note.revision ||
        note.hasLocation || note.filingMove) return null;
    const value={...job,source:note.bodyFingerprint,revision:note.revision,state:"claimed",owner,until:time+120000};
    const leaseTag=await update(value,tag);
    const live=()=>current() && valid() && now()<value.until;
    const final=state=>({...value,state,until:0});
    return {origin:value.origin,revision:value.revision,live,
      placement:()=>live() ? operation(final("filed"),leaseTag) : null,
      async settle(state) {
        requireValid(state==="abstained" || state==="cancelled");
        if (live()) await update(final(state),leaseTag);
      }};
  }
  return {claim};
}
