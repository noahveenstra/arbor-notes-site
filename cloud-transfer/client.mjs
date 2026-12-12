import {readPrivateLibrary} from "./source.mjs";
import {inventory} from "./inventory.mjs";

// Snapshot v1. CloudKit identifiers, paths, note metadata and per-item hashes
// live inside the encrypted manifest. R2 names are hashes of randomized bytes.
const encode = text => new TextEncoder().encode(text);
const json = value => encode(JSON.stringify(value));
const hex = data => Array.from(data, n=>n.toString(16).padStart(2,"0")).join("");
const hash = async bytes => hex(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)));
const random = n => crypto.getRandomValues(new Uint8Array(n));
const packSize = 4 * 1024 * 1024;
const validID = s => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);

function insist(test,code="INTEGRITY") {
  if (!test) throw Object.assign(new Error("Transfer did not complete."),{code});
}
function join(arrays) {
  const buf = new Uint8Array(arrays.reduce((size,b)=>size+b.length,0));
  let offset = 0;
  for (const b of arrays) { buf.set(b,offset); offset+=b.length; }
  return buf;
}
export const makeRecoveryKey = () => hex(random(32)).match(/.{8}/g).join("-");

async function wrappingKey(secret,uid) {
  const raw=secret.replace(/[\s-]/g,"").toLowerCase();
  insist(validID(raw),"RECOVERY_KEY");
  const bytes=Uint8Array.from(raw.match(/../g),s=>parseInt(s,16));
  const seed=await crypto.subtle.importKey("raw",bytes,"HKDF",false,["deriveKey"]);
  bytes.fill(0);
  return crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:encode(uid),info:encode("Arbor Snapshot v1")},
    seed,{name:"AES-KW",length:256},false,["wrapKey","unwrapKey"]);
}
async function seal(key,aad,plain) {
  const iv=random(12);
  const data=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:json(aad)},key,plain);
  return join([iv,new Uint8Array(data)]);
}
async function open(key,aad,blob) {
  try {
    const data=await crypto.subtle.decrypt({name:"AES-GCM",iv:blob.subarray(0,12),additionalData:json(aad)},key,blob.subarray(12));
    return new Uint8Array(data);
  } catch { insist(false); }
}
function session(o) {
  const {base,token,uid,signal,current}=o;
  insist(base==="https://arbor-beta-sync.noahveenstra.workers.dev" && uid && token && typeof current==="function","SESSION");
  function check() {
    signal?.throwIfAborted();
    insist(current(),"SESSION");
  }
  async function request(path,method="GET",body,headers={}) {
    check();
    const response=await fetch(base+"/v1/"+path,{method,body,signal,credentials:"omit",redirect:"error",cache:"no-store",
      referrerPolicy:"no-referrer",headers:{Authorization:"Bearer "+token,...headers}});
    check();
    insist(response.ok,({401:"SESSION",403:"SESSION",409:"CONFLICT",413:"TOO_LARGE"})[response.status]||"INTEGRITY");
    return response;
  }
  async function head() {
    const {version}=await (await request("head")).json();
    insist(version===null||validID(version));
    return version;
  }
  async function upload(blob) {
    insist(blob.length<=packSize+1024*1024,"TOO_LARGE");
    const id=await hash(blob);
    await request("blob/"+id,"PUT",blob,{"Content-Type":"application/octet-stream"});
    return id;
  }
  async function download(id,copy) {
    insist(validID(id));
    const body=new Uint8Array(await (await request(copy+"/"+id)).arrayBuffer());
    insist(await hash(body)===id);
    check();
    return body;
  }
  async function readManifest(version,recoveryOnly=false) {
    const raw=await download(version,recoveryOnly?"backup":"blob");
    if(!recoveryOnly) await download(version,"backup");
    insist(raw[0]===1 && raw.length>=69);
    let key;
    const kek=await wrappingKey(o.recoveryKey,uid);
    try {
      key=await crypto.subtle.unwrapKey("raw",raw.slice(1,41),kek,"AES-KW",{name:"AES-GCM"},false,["encrypt","decrypt"]);
    } catch { insist(false,"RECOVERY_KEY"); }
    const data=await open(key,["manifest",1,uid],raw.slice(41));
    const manifest=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(data));
    insist(manifest.schema===1 && manifest.owner && Array.isArray(manifest.packs));
    return {manifest,key,wrapped:raw.slice(1,41)};
  }
  async function verify(version, expected, recoveryOnly=false) {
    const {manifest,key}=await readManifest(version,recoveryOnly);
    if(o.ownerRecordName) insist(manifest.owner===o.ownerRecordName,"WRONG_LIBRARY");
    const seen=new Set();
    const report=inventory();
    let bytes=0;
    for (const [i,pack] of manifest.packs.entries()) {
      const blob=await download(pack.id,recoveryOnly?"backup":"blob");
      // Identical ciphertext hashes establish that the backup decrypts to the same bytes.
      if(!recoveryOnly) await download(pack.id,"backup");
      const plain=await open(key,["pack",1,uid,i],blob);
      let offset=0;
      for (const info of pack.entries) {
        const {id,size,digest,kind,part,parts}=info;
        insist(validID(id)&&!seen.has(id)&&Number.isSafeInteger(size)&&size>=0&&
          offset+size<=plain.length&&(kind==="asset"||kind==="record"));
        const content=plain.slice(offset,offset+size);
        insist(await hash(content)===digest);
        if(expected) insist(expected.get(id)===signature(info));
        check();
        const item={id,kind,part,parts,bytes:content};
        report.add(item);
        if(o.onItem) await o.onItem(item);
        seen.add(id);
        bytes+=size;
        offset+=size;
      }
      insist(offset===plain.length);
      o.onProgress?.({stage:"verifying",items:seen.size,bytes});
    }
    insist(!expected||seen.size===expected.size);
    check();
    return {version,items:seen.size,bytes,counts:report.counts,verified:true};
  }
  return {request,head,upload,download,readManifest,verify,check};
}

// Low-level primitives shared with the isolated private workspace. No mutable
// global account state. Session checks guard both sides of each asynchronous read.
export const snapshotCodec = Object.freeze({session, json, hash, insist, validID, open,
  seal, join, packSize, describe, signature});

// Explicit opt-in for a new, cloud-only account. This cannot replace an
// existing snapshot, and it never authenticates to or reads from iCloud.
export async function createEmptyLibrary(options) {
  const api=session(options);
  insist(options.create===true && !await api.head(),"CONFLICT");
  const {uid,recoveryKey}=options;
  const kek=await wrappingKey(recoveryKey,uid);
  const key=await crypto.subtle.generateKey({name:"AES-GCM",length:256},true,["encrypt","decrypt"]);
  const wrapped=new Uint8Array(await crypto.subtle.wrapKey("raw",key,kek,"AES-KW"));
  const manifest={schema:1,owner:"cloudflare-"+uid,parent:null,packs:[]};
  const body=await seal(key,["manifest",1,uid],json(manifest));
  const version=await api.upload(join([Uint8Array.of(1),wrapped,body]));
  await api.verify(version,new Map());
  await api.request("head","PUT",undefined,{"X-Parent":"new","X-Version":version});
  insist(await api.head()===version,"CONFLICT");
  return version;
}

export async function recoverFromBackup(options) {
  const api=session(options);
  const readHead=options.workspace===true
    ? async()=> (await (await api.request("workspace")).json()).version
    : api.head;
  const version=await readHead();
  insist(version,"NO_COPY");
  const receipt=await api.verify(version,null,true);
  insist(await readHead()===version,"CONFLICT");
  api.check();
  return {...receipt,source:"recovery"};
}
function signature({kind,size,part,parts,digest}) {
  return JSON.stringify([kind,size,part,parts,digest]);
}
async function describe(item) {
  const {id,kind,part,parts,bytes}=item;
  insist(validID(id)&&bytes instanceof Uint8Array);
  insist(bytes.length<=packSize,"TOO_LARGE");
  return {id,kind,part,parts,size:bytes.length,digest:await hash(bytes)};
}

// onItem receives verified bytes for staging. Only make them visible after
// the whole restore resolves and the version has remained current.
export async function restoreLibrary(options) {
  const api=session(options);
  const version=await api.head();
  insist(version,"NO_COPY");
  const receipt=await api.verify(version);
  insist(await api.head()===version,"CONFLICT");
  api.check();
  return receipt;
}

export async function transferLibrary(options) {
  const {uid,recoveryKey,ownerRecordName,onProgress}=options;
  const api=session(options);
  insist(typeof ownerRecordName==="string" && ownerRecordName.trim() && ownerRecordName!=="_defaultOwner","WRONG_LIBRARY");
  const previous=await api.head();
  let existing;
  if(previous) {
    existing=await api.readManifest(previous);
    insist(existing.manifest.owner===ownerRecordName,"WRONG_LIBRARY");
  } else insist(options.create===true,"NEW_KEY_REQUIRED");
  const kek=await wrappingKey(recoveryKey,uid);
  const key=existing?.key ?? await crypto.subtle.generateKey({name:"AES-GCM",length:256},true,["encrypt","decrypt"]);
  const wrapped=existing?.wrapped ?? new Uint8Array(await crypto.subtle.wrapKey("raw",key,kek,"AES-KW"));
  const items=new Map(), packs=[];
  let size=0, buffer=[], entries=[], bytes=0;
  async function flush() {
    if (!entries.length) return;
    const old=existing?.manifest.packs[packs.length];
    let id;
    // A lost commit response must not duplicate a large library on retry.
    // Reused chunks are still read back from both buckets below.
    if(old && JSON.stringify(old.entries)===JSON.stringify(entries)) id=old.id;
    else {
      const encrypted=await seal(key,["pack",1,uid,packs.length],join(buffer));
      onProgress?.({stage:"uploading",items:items.size,bytes});
      id=await api.upload(encrypted);
    }
    packs.push({id,entries});
    entries=[]; buffer=[]; size=0;
  }
  let history;
  const read=()=>readPrivateLibrary({...options,onHistory:value=>{
    if(value.rechecked || value.retired) history=value;
  }});
  for await (const item of read()) {
    api.check();
    const meta=await describe(item);
    insist(!items.has(meta.id));
    if(size+meta.size>packSize) await flush();
    items.set(meta.id,signature(meta));
    bytes+=meta.size;
    buffer.push(item.bytes); entries.push(meta); size+=meta.size;
    onProgress?.({stage:"reading",items:items.size,bytes});
  }
  insist(items.size>0,"EMPTY");
  await flush();
  const manifest={schema:1,owner:ownerRecordName,parent:previous,packs};
  const unchanged=existing && existing.manifest.packs.length===packs.length &&
    packs.every((pack,i)=>pack.id===existing.manifest.packs[i].id);
  const version=unchanged ? previous : await api.upload(join([Uint8Array.of(1),wrapped,
    await seal(key,["manifest",1,uid],json(manifest))]));
  const receipt=await api.verify(version,items);
  // A second complete source scan detects changes while streaming or restoring.
  // Never replace the current head on a conflict, account switch or cancellation.
  const remaining=new Map(items);
  let scanned=0;
  for await (const item of read()) {
    api.check();
    const info=await describe(item);
    insist(remaining.get(info.id)===signature(info),"SOURCE_CHANGED");
    remaining.delete(info.id); scanned+=info.size;
    onProgress?.({stage:"checking",items:items.size-remaining.size,bytes:scanned});
    api.check();
  }
  insist(!remaining.size,"SOURCE_CHANGED");
  api.check();
  if(!unchanged) await api.request("head","PUT",undefined,{"X-Parent":previous||"new","X-Version":version});
  insist(await api.head()===version,"CONFLICT");
  api.check();
  onProgress?.({stage:"complete",items:items.size,bytes});
  return history ? {...receipt,history} : receipt;
}

// Compare only the last published import, never the editable workspace.
// CloudKit record names, file digests and diff details stay in this session.
export async function compareWithSource(options) {
  const stored=new Map();
  const receipt=await restoreLibrary({...options,onItem:async item=>{
    const description=await describe(item);
    stored.set(item.id,signature(description));
  }});
  let added=0,changed=0,matched=0,bytes=0,sharedZones=0;
  const seen=new Map();
  const inspect=async (sample,verify)=>{
    for await(const item of readPrivateLibrary({...options,onScope:scope=>{sharedZones=scope.sharedZones;}})){
      const sig=signature(await describe(item));
      if(verify) {
        insist(sample.get(item.id)===sig,"SOURCE_CHANGED");
        sample.delete(item.id);
      } else {
        insist(!sample.has(item.id));
        sample.set(item.id,sig);
        if(!stored.has(item.id)) added++;
        else if(stored.get(item.id)!==sig) changed++;
        else matched++;
        stored.delete(item.id);
        bytes+=item.bytes.length;
        options.onProgress?.({stage:"checking",items:sample.size,bytes});
      }
    }
  };
  await inspect(seen,false);
  await inspect(seen,true);
  insist(!seen.size,"SOURCE_CHANGED");
  const api=session(options);
  insist(await api.head()===receipt.version,"CONFLICT");
  api.check();
  return {matched,added,changed,removed:stored.size,sharedZones,unchanged:!added&&!changed&&!stored.size};
}
