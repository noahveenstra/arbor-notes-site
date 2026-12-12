import { decodeArborSyncPayload, encodeArborSyncPayload, mergeArborStates } from "./check-ed516656e0507eb1-arbor-wire.mjs";
import { projectArborTopics } from "./check-ed516656e0507eb1-arbor-view.js";
export { fingerprint } from "./check-ed516656e0507eb1-arbor-reflection.mjs";

const empty = () => ({version:2, definitions:{arbors:[],themes:[]},corrections:[],snapshots:[],redactedNoteIds:[]});
const saved = raw => raw == null || raw === "" ? empty() : decodeArborSyncPayload(raw);
export function mergeSaved(local, remote) {
  return encodeArborSyncPayload(mergeArborStates(saved(local),saved(remote)));
}

export async function savedTopics(raw, notes) {
  const state = saved(raw);
  const eligible = notes.filter(n=>n && !n.archived && !n.shared && !n.removed && !n.revoked &&
    !n.deleted && !n.pendingArchive && n.complete!==false && n.bodyAvailable!==false && typeof n.body==="string");
  const ids = new Set(eligible.map(n=>n.noteId));
  const snapshots = state.snapshots.map(s=>({...s,citations:s.citations.filter(c=>ids.has(c.noteId))}));
  return projectArborTopics({...state,snapshots},{notes:eligible.map(n=>({...n,bodyAvailable:true}))},null,true);
}

const limit=512*1024, format="arbor-exploration";
const assert = ok=>{if(!ok) throw new TypeError("Invalid Arbor exploration state");};
const text = (s,n=512)=>typeof s==="string" && !!s.trim() && s.length<=n && !/[\0-\x1f]/u.test(s);
const list = a=>Array.isArray(a) && a.length>0 && a.length<=64 && a.every(s=>text(s,256));
function checked({kind,key,value,at}) {
  assert(text(key) && Number.isSafeInteger(at) && at>=0);
  switch(kind){
    case "name": assert(value===null || text(value,256));break;
    case "hidden": assert(typeof value==="boolean");break;
    case "dismissed": assert(value===null || (list(value) && value[0]===key));break;
    case "answer":
      assert(value===null || (value.id===key && list(value.path) && list(value.keys)));
      if(value) value={id:key,path:value.path,keys:value.keys};
      break;
    default: throw new TypeError("Unknown Arbor decision");
  }
  return {kind,key,value,at};
}
function parse(raw) {
  if(raw==null || raw==="") return [];
  assert(typeof raw==="string" && new TextEncoder().encode(raw).length<=limit);
  const obj=JSON.parse(raw);
  assert(obj?.format===format && obj.version===1 && Array.isArray(obj.entries) &&
    Object.keys(obj).sort().join(",")==="entries,format,version");
  return obj.entries.map(checked);
}
const id = e=>JSON.stringify([e.kind,e.key]);
function encode(entries) {
  const map=new Map();
  for(const e of entries){
    const k=id(e), prev=map.get(k);
    // Resolve simultaneous decisions deterministically, preferring an undo.
    const rank=x=>Number(x.value===null||x.value===false)+JSON.stringify(x.value);
    if(!prev || e.at>prev.at || e.at===prev.at && rank(e)>rank(prev)) map.set(k,e);
  }
  const raw=JSON.stringify({format,version:1,entries:[...map.keys()].sort().map(k=>map.get(k))});
  assert(new TextEncoder().encode(raw).length<=limit);
  return raw;
}
export function mergeExploration(local,remote) {
  return encode([...parse(local),...parse(remote)]);
}
export function changeExploration(raw,change) {
  const entries=parse(raw), item=checked(change);
  const old=entries.find(e=>id(e)===id(item));
  if(old && item.at>0 && item.at<=old.at) item.at=old.at+1;
  return encode([...entries,item]);
}
export function readExploration(raw) {
  const result={names:Object.create(null),answers:[],hidden:[],dismissed:[]};
  for(const {kind,key,value} of parse(raw).sort((a,b)=>b.at-a.at)){
    if(!value) continue;
    if(kind==="name")result.names[key]=value;
    if(kind==="answer")result.answers.push(value);
    if(kind==="hidden")result.hidden.push(key);
    if(kind==="dismissed")result.dismissed.push(value);
  }
  return result;
}
export function migrateExploration(raw,links,hidden) {
  const imported=[];
  for(const key of hidden) imported.push(checked({kind:"hidden",key,value:true,at:0}));
  for(const value of links.hidden) imported.push(checked({kind:"dismissed",key:value[0],value,at:0}));
  for(const value of links.answers) imported.push(checked({kind:"answer",key:value.id,value,at:0}));
  return encode([...parse(raw),...imported]);
}
