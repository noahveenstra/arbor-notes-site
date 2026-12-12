// Shared Web / iPhone derived data. Embedded source references use UTF-16
// offsets into the exact same visible body projection on both clients.
const limit = 800000;
const encoder = new TextEncoder();
const validKey = key => typeof key === "string" && /^[a-f0-9]{64}$/.test(key);
const eligible = item => item && !item.archived && !item.deleted && !item.shared &&
  !item.revoked && !item.pendingArchive && !item.removed && item.complete !== false;
const text = (s, max, allowEmpty = false) => typeof s === "string" && s.length <= max && (allowEmpty || !!s.trim());
const span = p => JSON.stringify([p.noteId, p.start, p.end]);
const voice = p => p.voice || "";
const voices = new Set(["first-person", "attributed", "quoted", "unknown"]);
const pair = (a,b) => "connection:" + JSON.stringify([a,b].map(s =>
  s.normalize("NFKC").toLocaleLowerCase("en").replace(/\s+/gu, " ").trim()).sort());
const assert = yes => { if (!yes) throw new Error("Invalid Arbor result"); };

async function digest(input) {
  const value = JSON.stringify(input);
  if (!globalThis.crypto?.subtle) {
    const hash = await globalThis.webkit?.messageHandlers?.digest?.postMessage(value);
    assert(validKey(hash));
    return hash;
  }
  const result = await globalThis.crypto.subtle.digest("SHA-256",encoder.encode(value));
  return Array.from(new Uint8Array(result), n => n.toString(16).padStart(2,"0")).join("");
}

export function orderedSources(notes) {
  const seen = new Map();
  for (const n of notes) {
    if (!eligible(n) || !text(n.noteId, 512) || typeof n.body !== "string") continue;
    // Ambiguous identities cannot provide independent corroboration.
    seen.set(n.noteId, seen.has(n.noteId) ? null : n);
  }
  return [...seen.keys()].sort().map(id => seen.get(id)).filter(Boolean);
}

export function discoveryKey(notes) {
  return digest(["arbor-topics-v1",orderedSources(notes).map(n=>[n.noteId,n.title || "",n.body])]);
}

function candidateTopics(topic, topics) {
  return topics.filter(t => t.id !== topic.id).slice(0,12);
}

export function analysisKey(topic, topics) {
  const project = t => [t.id,t.title,t.noteCount ?? null,t.passages.slice(0,6).map(p => {
    assert(eligible(p));
    return [p.noteId,p.start,p.end,p.excerpt,voice(p),p.attribution || ""];
  })];
  return digest(["arbor-gte-q8-v1",project(topic),candidateTopics(topic,topics).map(project)]);
}

// A lightweight consistency witness for each pointer, in addition to the
// cryptographic key covering the entire input. Never store passage excerpts.
function witness(p) {
  let hash = 2166136261;
  const value = JSON.stringify([p.noteId,p.start,p.end,p.excerpt,p.heading || "",voice(p),p.attribution || ""]);
  for (let i=0;i<value.length;i++) hash=Math.imul(hash ^ value.charCodeAt(i),16777619);
  return hash >>> 0;
}

function discovery(notes, topics, writing) {
  const bodies = new Map(orderedSources(notes).map(n=>[n.noteId,n.body]));
  assert(Array.isArray(topics) && topics.length <= 12 && new Set(topics.map(t=>t.id)).size===topics.length);
  const restored = topics.map(t=>{
    assert(text(t.id,256) && text(t.title,256) && typeof t.primary==="boolean" &&
      Number.isSafeInteger(t.noteCount) && t.noteCount>=2 && t.noteCount<=bodies.size &&
      Array.isArray(t.passages) && t.passages.length>=2 && t.passages.length<=6 &&
      t.passages.length<=t.noteCount && new Set(t.passages.map(p=>p.noteId)).size===t.passages.length);
    const passages = t.passages.map(p=>{
      const {noteId,start,end,heading="",voice,attribution} = p;
      const body = bodies.get(noteId);
      assert(eligible(p) && body && Number.isSafeInteger(start) && start>=0 && Number.isSafeInteger(end) &&
        end>start && end<=body.length && end-start<=420 && text(heading,256,true) && voices.has(voice) &&
        (attribution===undefined || text(attribution,420)));
      const row = {noteId,start,end,heading,voice,...(attribution===undefined ? {} : {attribution})};
      const excerpt=body.slice(start,end);
      assert(excerpt.trim());
      if (writing) {
        assert(excerpt===p.excerpt);
        return {...row,witness:witness(p)};
      }
      assert(p.witness===witness({...row,excerpt}));
      return {...row,excerpt};
    });
    const row={id:t.id,title:t.title,primary:t.primary,noteCount:t.noteCount,passages};
    if (writing && t.preview!==undefined) {
      const preview = t.passages.findIndex(p=>p.excerpt===t.preview);
      assert(preview>=0);
      row.previewIndex=preview;
    } else if (!writing && t.previewIndex!==undefined) {
      assert(Number.isSafeInteger(t.previewIndex) && passages[t.previewIndex]);
      row.preview=passages[t.previewIndex].excerpt;
    }
    return row;
  });
  // Connections are exactly the intersection of passage spans. Rebuilding
  // these few edges avoids persisting a second source of membership truth.
  if (!writing) for (const t of restored) {
    t.connections=[];
    for (const u of restored) {
      if (t===u) continue;
      const ids = t.passages.filter(p=>u.passages.some(q=>span(p)===span(q))).map(p=>p.noteId);
      if (ids.length) t.connections.push({topicId:u.id,noteIds:ids});
    }
    t.connections.sort((a,b)=>b.noteIds.length-a.noteIds.length);
  }
  return restored;
}

function analysis(topic, topics, value, writing) {
  const {method,related,question,reading,meaningKey,evidence}=value;
  // A temporary model load failure must never displace a complete answer.
  assert(method==="gte-small-q8" && Array.isArray(related) && related.length<=3 &&
    new Set(related.map(r=>r.id)).size===related.length &&
    text(question,2048,true) && text(reading,2048,true) && text(meaningKey,2048,true) &&
    Array.isArray(evidence) && evidence.length<=3);
  const candidates = candidateTopics(topic,topics);
  const links=related.map(r=>{
    const other=candidates.find(t=>t.id===r.id);
    assert(other && r.meaningKey===pair(topic.title,other.title));
    const noteCount=other.noteCount ?? new Set(other.passages.slice(0,6).map(p=>p.noteId)).size;
    return {id:other.id,title:other.title,noteCount,meaningKey:r.meaningKey};
  });
  const first=candidates.find(t=>t.id===links[0]?.id);
  if (!first) assert(!reading && !meaningKey && !question && !evidence.length);
  else assert(meaningKey===links[0].meaningKey && reading && evidence.length);
  const sources = [topic,first].filter(Boolean).flatMap(t=>t.passages.slice(0,6));
  const refs=evidence.map(p=>{
    const src=sources.find(q=>eligible(q) && span(q)===span(p));
    assert(src && text(src.excerpt,420) && Number.isSafeInteger(src.start) && src.start>=0 &&
      src.start+src.excerpt.length===src.end);
    if (writing) {
      assert(src.excerpt===p.excerpt);
      return {noteId:src.noteId,start:src.start,end:src.end,witness:witness(src)};
    }
    assert(p.witness===witness(src));
    return src;
  });
  assert(new Set(refs.map(span)).size===refs.length);
  return {method,related:links,question,reading,meaningKey,evidence:refs};
}

function convert({kind,key,notes,topic,topics},value,writing) {
  assert(validKey(key) && (kind==="discovery" || kind==="analysis"));
  return kind==="discovery" ? discovery(notes,value,writing) : analysis(topic,topics,value,writing);
}

export function packWork(input,value) {
  try {
    const raw=JSON.stringify({version:1,kind:input.kind,key:input.key,value:convert(input,value,true)});
    return encoder.encode(raw).length<limit ? raw : null;
  } catch { return null; }
}

export function unpackWork(input,raw) {
  try {
    if (typeof raw!=="string" || raw.length>=limit || encoder.encode(raw).length>=limit) return null;
    const data=JSON.parse(raw);
    if (data?.version!==1 || data.kind!==input.kind || data.key!==input.key) return null;
    return convert(input,data.value,false);
  } catch { return null; }
}

export async function reuseWork(input) {
  const {kind,key,read,save,compute,valid=()=>true,notes,topic,topics}=input;
  const guard=()=>{if (!valid()) throw new DOMException("Arbor inputs changed","AbortError");};
  guard();
  assert(validKey(key) && (kind==="discovery" || kind==="analysis"));
  const name=kind+"-v1-"+key;
  let raw=null, offline=false;
  try { raw=await read?.(name); } catch { offline=true; }
  guard();
  const liveKey=kind==="discovery" ? await discoveryKey(notes) : await analysisKey(topic,topics);
  guard();
  if (liveKey!==key) throw new DOMException("Arbor inputs changed","AbortError");
  const restored=unpackWork(input,raw);
  if (restored!==null) return restored;
  const result=await compute();
  guard();
  const encoded=packWork(input,result);
  if (encoded && offline) input.remember?.(name,encoded);
  if (encoded && !offline) {
    try { await save?.(name,encoded); } catch { /* Rebuildable, local first. */ }
    guard();
  }
  return result;
}
