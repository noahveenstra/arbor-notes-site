import { mergeExploration, readExploration, changeExploration, migrateExploration } from "./arbor-portable.mjs";
import { analysisKey, discoveryKey, orderedSources, reuseWork, unpackWork } from "./arbor-work.mjs";
import { privateFilingIds } from "./filing-private.mjs";

const base="arbor.web.arbors-beta.v1.";
const record="exploration-v1";
const missing=new Set(["UNKNOWN_ITEM","NOT_FOUND","RECORD_NOT_FOUND","ZONE_NOT_FOUND"]);
const conflicts=new Set(["SERVER_RECORD_CHANGED","CONFLICT","RECORD_ALREADY_EXISTS","ALREADY_EXISTS"]);
const enc=new TextEncoder();
function check(ok){if(!ok)throw new Error("Unverified private Arbor state");}

export function arborTransport({client,accountId,current}){
  const zone={zoneName:"ArborMetadataV1"};
  const type="ArborMetadataState",field="payloadJSON";
  let ready;
  const live=()=>check(accountId && current());
  async function lookup(name){
    live();
    let row;
    try { row=await client.lookupRecord(name,[field],zone); }
    catch(e){live();if(missing.has(e.code))return null;throw e;}
    live();
    const f=row?.fields?.[field];
    check(row?.recordName===name && row.recordType===type && row.recordChangeTag &&
      !row.share && !row.parent && !row.shareInfo && !row.deleted && !row.serverErrorCode &&
      (!row.zoneID || row.zoneID.zoneName===zone.zoneName &&
        [row.zoneID.ownerName,row.zoneID.ownerRecordName].every(x=>!x || x===accountId || x==="_defaultOwner")) &&
      typeof f?.value==="string" && f.isEncrypted!==false && enc.encode(f.value).length<=800000);
    return {raw:f.value,tag:row.recordChangeTag};
  }
  async function merge(name,combine,valid=current){
    for(let i=0;i<4;i++){
      const prior=await lookup(name);
      const raw=await combine(prior?.raw??null);
      live();check(valid());
      if(raw==null || raw===prior?.raw)return prior?.raw??null;
      check(typeof raw==="string" && enc.encode(raw).length<=800000);
      ready ||= client.ensureRecordZone(zone).catch(e=>{ready=null;throw e;});
      await ready;
      live();check(valid());
      try{
        if(prior)await client.updateEncryptedStringRecord(type,name,field,raw,prior.tag,zone);
        else await client.createEncryptedStringRecord(type,name,field,raw,zone);
      }catch(e){if(conflicts.has(e.code))continue;throw e;}
      const after=await lookup(name);
      live();check(valid());
      if(after?.raw===raw)return raw;
    }
    throw Error("Concurrent Arbor update pending");
  }
  return {read:async name=>(await lookup(name))?.raw??null,merge};
}

export function arborSession({storage,scope,accountId,client,current,onChange=()=>{},onPending=()=>{},refreshVisible=()=>false}){
  const suffix=encodeURIComponent(scope),key=base+"exploration."+suffix,cacheKey=base+"work."+suffix;
  const cloud=arborTransport({client,accountId,current:()=>!closed && current()});
  let closed=false,flight,timer,version=0,pending=false;
  const live=()=>!closed && current();
  const listeners=[], work=new Map(), inflight=new Map(), confirmed=new Set();
  const get=()=>storage.getItem(key);
  const readLegacy=(tag,def)=>JSON.parse(storage.getItem(base+tag+"."+suffix) || def);
  let raw=mergeExploration(get(),null);
  try {
    raw=migrateExploration(raw,readLegacy("reflections",'{"answers":[],"hidden":[]}'),readLegacy("hidden","[]"));
  } catch { /* Leave malformed legacy entries untouched for recovery. */ }
  const state=()=>readExploration(raw);
  const setPending=value=>{pending=value;onPending(value);};
  function persist(){
    if(!live())return;
    raw=mergeExploration(raw,get());
    if(raw!==get())storage.setItem(key,raw);
  }
  if(JSON.parse(raw).entries.length && raw!==get()){setPending(true);try{persist();}catch{ /* Retry on sync. */ }}
  try {
    for(const [name,value] of readLegacy("work","[]")) {
      if(typeof value==="string" && /^(discovery|analysis)-v1-[0-9a-f]{64}$/.test(name))work.set(name,value);
    }
  } catch {work.clear();}
  function remember(name,value){
    if(!live())return;
    work.set(name,value);
    while(work.size>32 || JSON.stringify([...work]).length>1200000)work.delete(work.keys().next().value);
    try { storage.setItem(cacheKey,JSON.stringify([...work])); } catch { /* memory cache only */ }
  }
  function schedule(delay=120){
    if(!live())return;
    clearTimeout(timer);
    timer=setTimeout(()=>sync().catch(()=>{}),delay);
  }
  function edit(change){
    if(!live())return;
    raw=changeExploration(mergeExploration(raw,get()),{...change,at:Date.now()});
    version++;
    setPending(true);
    try{persist();}catch{ /* Keep in memory until the cloud write succeeds. */ }finally{schedule();}
  }
  async function sync(){
    if(!live())return false;
    if(flight)return flight;
    flight=(async()=>{
      for(let attempt=0;attempt<4 && live();attempt++){
        const started=version, before=raw;
        const merged=await cloud.merge(record,remote=>{
          const combined=mergeExploration(mergeExploration(raw,get()),remote);
          return JSON.parse(combined).entries.length ? combined : null;
        });
        if(!live())return false;
        raw=mergeExploration(mergeExploration(raw,get()),merged);
        if(merged)persist();
        if(started!==version || (merged && raw!==merged))continue;
        setPending(false);
        if(raw!==before)onChange();
        return true;
      }
      schedule(1200);
      return false;
    })().catch(()=>{
      if(live()){setPending(pending || !!JSON.parse(raw).entries.length);schedule(30000);}
      return false;
    }).finally(()=>{flight=null;});
    return flight;
  }
  function watch(target,event,callback){
    if(!target?.addEventListener)return;
    target.addEventListener(event,callback);
    listeners.push(()=>target.removeEventListener(event,callback));
  }
  function start(){
    watch(globalThis.window,"online",()=>schedule());
    const poll=setInterval(()=>{
      if(live() && !globalThis.document?.hidden && refreshVisible())schedule();
    },60000);
    listeners.push(()=>clearInterval(poll));
    watch(globalThis.window,"focus",()=>schedule());
    watch(globalThis.document,"visibilitychange",()=>{if(!document.hidden)schedule();});
    watch(globalThis.window,"storage",e=>{if(e.key===key && e.newValue)schedule();});
    return sync();
  }
  // The visible topic or library can change while the worker is running.
  // Recheck private ownership before letting new derived work leave Web.
  async function verify(notes){
    const ids=[...new Set(notes.map(n=>n.noteId))];
    const rich=ids.map(id=>id.replace(/^rich-note-/,""));
    if(!rich.every(id=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)))return false;
    const allowed=await privateFilingIds(client,accountId,rich,live);
    return live() && allowed.size===rich.length;
  }
  async function run({kind,notes,topic,topics,compute,valid,share=true}){
    const key=kind==="discovery"?await discoveryKey(notes):await analysisKey(topic,topics);
    const name=kind+"-v1-"+key;
    const eligible=()=>live() && valid();
    const refs=notes || [topic,...topics].flatMap(t=>t.passages);
    const read=async name=>{
      if(work.has(name) && (!share || confirmed.has(name)))return work.get(name);
      if(work.has(name) && unpackWork({kind,key,notes,topic,topics},work.get(name))){
        try{await save(name,work.get(name));}catch{}
        return work.get(name);
      }
      if(!share)return null;
      const value=await cloud.read(name);
      if(value && eligible()){remember(name,value);confirmed.add(name);}
      return value;
    };
    const save=async(name,value)=>{
      if(!eligible())return;
      remember(name,value);
      if(!share || !await verify(refs) || !eligible())return;
      const result=await cloud.merge(name,prior=>unpackWork({kind,key,notes,topic,topics},prior)?prior:value,eligible);
      if(eligible()){remember(name,result);confirmed.add(name);}
    };
    while(inflight.has(name)){
      try{await inflight.get(name);}catch{}
    }
    const op=reuseWork({kind,key,notes,topic,topics,compute,valid:eligible,read,save,remember});
    inflight.set(name,op);
    try{return await op;}finally{if(inflight.get(name)===op)inflight.delete(name);}
  }
  return {
    state,edit,sync,start,cloud,
    get pending(){return pending;},
    discovery:(notes,compute,valid,share=true)=>run({kind:"discovery",notes:orderedSources(notes),compute,valid,share}),
    analysis:(topic,topics,compute,valid,share=true)=>run({kind:"analysis",topic,topics,compute,valid,share}),
    dispose(){closed=true;clearTimeout(timer);listeners.forEach(f=>f());work.clear();inflight.clear();}
  };
}
