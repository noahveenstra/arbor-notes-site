import {snapshotCodec} from "./client.mjs";
import {subscribe} from "./live.mjs";

const {session,json,hash,insist,validID,open,seal,join,packSize,describe}=snapshotCodec;
const nameOf = ({zoneID,record,recordName}) => {
  const zone=zoneID?.zoneName, name=record?.recordName ?? recordName;
  insist(typeof zone==="string" && zone.length && typeof name==="string" && name.length);
  return JSON.stringify([zone,name]);
};
const recordID = async row => hash(new TextEncoder().encode(nameOf(row)));
const decode = content => JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(content));
const conflict = () => insist(false,"CONFLICT");

function assetRefs(record) {
  const refs=[];
  for(const field of Object.values(record.fields)) {
    if(field?.value==null) continue;
    for(const ref of Array.isArray(field.value)?field.value:[field.value]) {
      if(!/^ASSET/.test(field.type) && !Array.isArray(ref?.parts)) continue;
      insist(ref && !ref.downloadURL && validID(ref.sha256) && Number.isSafeInteger(ref.size) &&
        ref.size>=0 && ref.parts?.length && ref.parts.every(validID));
      refs.push(ref);
    }
  }
  return refs;
}

function indexManifest(manifest) {
  const index=new Map();
  for(const [number,pack] of manifest.packs.entries()){
    insist(validID(pack.id) && Array.isArray(pack.entries));
    let offset=0;
    for(const entry of pack.entries) {
      const {id,kind,size,part,parts,digest}=entry;
      insist(!index.has(id) && validID(id) && validID(digest) && ["record","asset"].includes(kind) &&
        Number.isSafeInteger(size) && size>=0 && Number.isSafeInteger(part) && Number.isSafeInteger(parts) &&
        part>=0 && part<parts && (kind!=="record" || parts===1));
      index.set(id,{...entry,number,offset});
      offset+=size;
    }
    insist(offset<=packSize);
  }
  return index;
}

function referencedAssets(rows,index) {
  const keep=new Set();
  for(const {record} of rows.values()) for(const ref of assetRefs(record)){
    let size=0;
    ref.parts.forEach((id,part)=>{
      const entry=index.get(id);
      insist(entry?.kind==="asset" && entry.part===part && entry.parts===ref.parts.length);
      size+=entry.size;
      keep.add(id);
    });
    insist(size===ref.size);
  }
  return keep;
}

// Separate editable head, initially reading the verified transfer. Never feed
// a Cloudflare workspace back through the iCloud exporter's head pointer.
export async function openReplica(options) {
  const {uid,ownerRecordName,signal}=options;
  const api=session(options);
  let state, closed=false, unsubscribe, retryTimer, backoff=1000, pending=Promise.resolve();
  function check(){
    insist(!closed,"SESSION");
    api.check();
  }
  function enqueue(task) {
    const result=pending.then(async()=>{check();return task();});
    pending=result.catch(()=>{});
    return result;
  }
  async function head(){
    const response=await (await api.request("workspace")).json();
    insist(response.version,"NO_COPY");
    insist(validID(response.version));
    return response.version;
  }
  async function unpack(s,number,dual=false){
    const pack=s.manifest.packs[number];
    const blob=await api.download(pack.id,"blob");
    if(dual) await api.download(pack.id,"backup");
    const plain=await open(s.key,["pack",1,uid,number],blob);
    check();
    const entries=[];
    let offset=0;
    for(const meta of pack.entries) {
      const bytes=plain.slice(offset,offset+meta.size);
      insist(bytes.length===meta.size && await hash(bytes)===meta.digest);
      entries.push({...meta,bytes});
      offset+=meta.size;
    }
    insist(offset===plain.length);
    return entries;
  }
  async function load(version) {
    const next=await api.readManifest(version);
    const {manifest}=next;
    insist(!ownerRecordName || manifest.owner===ownerRecordName,"WRONG_LIBRARY");
    insist(!state || state.manifest.owner===manifest.owner,"WRONG_LIBRARY");
    next.version=version;
    next.index=indexManifest(manifest);
    next.rows=new Map();
    for(const [i,pack] of manifest.packs.entries()){
      if(!pack.entries.some(e=>e.kind==="record")) continue;
      for(const entry of await unpack(next,i)) {
        if(entry.kind!=="record") continue;
        const row=decode(entry.bytes);
        insist(row.record?.fields && row.record.recordType && row.record.recordChangeTag &&
          await recordID(row)===entry.id);
        next.rows.set(entry.id,row);
      }
    }
    const assets=referencedAssets(next.rows,next.index);
    for(const [id,entry] of next.index) insist(entry.kind!=="asset"||assets.has(id));
    if(await head()!==version) conflict();
    check();
    return next;
  }
  const refresh=()=>enqueue(async()=>{
    const target=await head();
    if(target===state.version) return false;
    state=await load(target);
    return true;
  });
  async function commit({expectedVersion,puts=[],deletes=[],assets=[]}){
    if(expectedVersion!==state.version || await head()!==expectedVersion) conflict();
    const rows=new Map(state.rows), changed=new Set(), added=new Map();
    for(const deletion of deletes){
      const id=await recordID(deletion);
      insist(rows.delete(id),"CONFLICT");
      changed.add(id);
    }
    for(const row of puts) {
      const id=await recordID(row);
      insist(row.record?.fields && row.record.recordType && row.record.recordChangeTag && !changed.has(id));
      const old=rows.get(id)?.record;
      insist(!old || old.recordType===row.record.recordType);
      insist(!old || old.recordChangeTag!==row.record.recordChangeTag,"CONFLICT");
      insist(!row.record.share && !row.record.parent && !row.record.deleted);
      // Local capability URLs and CloudKit transfer credentials never belong in records.
      JSON.stringify(row,(key,value)=>{
        insist(!/^(?:downloadURL|uploadURL|ckWebAuthToken|ckAPIToken|authToken|apiToken|wrappingKey|receipt|authorization)$/i.test(key));
        return value;
      });
      rows.set(id,row); changed.add(id);
    }
    const parts=new Map();
    for(const row of puts) for(const ref of assetRefs(row.record)){
      ref.parts.forEach((id,part)=>parts.set(id,{part,parts:ref.parts.length}));
    }
    const combined=new Map(state.index);
    for(const {id,bytes} of assets){
      insist(validID(id)&&parts.has(id)&&bytes instanceof Uint8Array&&!combined.has(id));
      const item={id,kind:"asset",bytes,...parts.get(id)};
      added.set(id,item);
      combined.set(id,{...item,size:bytes.length});
    }
    const keep=referencedAssets(rows,combined);
    for(const id of added.keys()) insist(keep.has(id));
    for(const row of puts) for(const ref of assetRefs(row.record)){
      if(!ref.parts.some(id=>added.has(id))){
        // An existing asset can move between records, but changing its digest
        // without supplying new bytes is not a valid operation.
        const prior=state.index.get(ref.parts[0]);
        insist(prior && [...state.rows.values()].some(r=>assetRefs(r.record).some(x=>
          x.sha256===ref.sha256 && x.size===ref.size && JSON.stringify(x.parts)===JSON.stringify(ref.parts))));
      }else{
        insist(ref.parts.every(id=>added.has(id)));
        insist(await hash(join(ref.parts.map(id=>added.get(id).bytes)))===ref.sha256);
      }
    }
    if(!changed.size) return state.version;
    const packs=state.manifest.packs.slice();
    const next={...state,rows,manifest:{...state.manifest,packs,parent:state.version,workspace:true}};
    async function write(number,items){
      check();
      const entries=await Promise.all(items.map(describe));
      const bytes=join(items.map(e=>e.bytes));
      insist(bytes.length<=packSize,"TOO_LARGE");
      const ciphertext=await seal(state.key,["pack",1,uid,number],bytes);
      const id=await api.upload(ciphertext);
      packs[number]={id,entries};
      await unpack(next,number,true);
    }
    // Positions are authenticated. Keep surviving packs intact, including
    // assets that are not needed for this edit. Reuse holes at the tail.
    for(const [i,pack] of state.manifest.packs.entries()){
      const retain=e=>e.kind==="record"?!changed.has(e.id):keep.has(e.id);
      if(pack.entries.every(retain)) continue;
      const items=(await unpack(state,i)).filter(retain);
      if(items.length) await write(i,items);
      else packs[i]=null;
    }
    while(packs.length && !packs.at(-1)) packs.pop();
    for(let i=0;i<packs.length;i++) if(!packs[i]) await write(i,[]);
    let batch=[],length=0;
    async function push(item){
      if(batch.length && length+item.bytes.length>packSize) {
        await write(packs.length,batch); batch=[]; length=0;
      }
      batch.push(item); length+=item.bytes.length;
    }
    // Swift reconstructs originals incrementally in manifest order.
    const written=new Set();
    for(const row of puts) for(const ref of assetRefs(row.record)){
      for(const id of ref.parts) if(added.has(id)&&!written.has(id)) {
        await push(added.get(id));
        written.add(id);
      }
    }
    if(batch.length){await write(packs.length,batch); batch=[]; length=0;}
    for(const row of puts) await push({id:await recordID(row),bytes:json(row),kind:"record",part:0,parts:1});
    if(batch.length) await write(packs.length,batch);
    next.index=indexManifest(next.manifest);
    const encrypted=await seal(next.key,["manifest",1,uid],json(next.manifest));
    const version=await api.upload(join([Uint8Array.of(1),next.wrapped,encrypted]));
    const verified=await api.readManifest(version);
    insist(JSON.stringify(verified.manifest)===JSON.stringify(next.manifest));
    check();
    try {
      await api.request("workspace","PUT",undefined,{"X-Version":version,"X-Parent":state.version});
    } catch(error) {
      // An interrupted acknowledgement can follow a successful SQL commit.
      if(error.code || await head()!==version) throw error;
    }
    check();
    next.version=version;
    state=next;
    return version;
  }
  function close(){
    closed=true; state=null;
    clearTimeout(retryTimer);
    unsubscribe?.();
    signal?.removeEventListener("abort",close);
  }
  state=await load(await head());
  signal?.addEventListener("abort",close,{once:true});
  function observe(){
    if(closed) return;
    const reconcile=()=>refresh().then(changed=>{
      if(!closed && changed) options.onChange(state.version);
      backoff=1000;
    }).catch(error=>{ if(!closed) options.onError?.(error); });
    unsubscribe=subscribe({...options,onVersion:version=>{
      if(!closed && version!==state.version) reconcile();
    },onClose:()=>{
      if(!closed) {
        retryTimer=setTimeout(observe,backoff);
        backoff=Math.min(30000,2*backoff);
      }
    },onOpen:reconcile});
  }
  if(options.onChange) observe();
  return {
    get version(){check();return state.version;},
    get owner(){check();return state.manifest.owner;},
    records(){check();return structuredClone([...state.rows.values()]);},
    async asset(id){
      check();
      const current=state, entry=current.index.get(id);
      insist(entry?.kind==="asset");
      const bytes=(await unpack(current,entry.number)).find(x=>x.id===id)?.bytes;
      check();
      if(current!==state) conflict();
      return bytes;
    },
    commit(change){const input=structuredClone(change);return enqueue(()=>commit(input));},
    refresh,close
  };
}
