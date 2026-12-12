// See docs/portable-intelligence.md. Never normalize CK record names or authored bytes.
export const RECIPE = "arbor-understanding-v1";
export const canonicalID = value => typeof value === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(value) ? value.toLowerCase() : value;
export const isUUID = value => typeof value === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(value);
const digestPattern = /^[a-f0-9]{64}$/u;
export async function sha256(value) {
  const data = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(data), b => b.toString(16).padStart(2,"0")).join("");
}

function check(condition) {
  if (!condition) throw Error("Incompatible intelligence record");
}
function pack(row, size) {
  check(row?.length === size);
  const data = new DataView(new ArrayBuffer(size * 4));
  for (let i=0; i<size; i++) {
    check(Number.isFinite(row[i]) && Math.abs(row[i]) <= 1.001);
    data.setFloat32(4*i, row[i], true);
  }
  return btoa(String.fromCharCode(...new Uint8Array(data.buffer)));
}
function unpack(encoded, size) {
  check(typeof encoded === "string" && encoded.length === Math.ceil(size*4/3)*4);
  const bytes = atob(encoded);
  check(bytes.length === size*4);
  const data = new DataView(Uint8Array.from(bytes, c => c.charCodeAt(0)).buffer);
  const row = new Float32Array(size);
  for (let i=0; i<size; i++) {
    row[i] = data.getFloat32(4*i, true);
    check(Number.isFinite(row[i]) && Math.abs(row[i]) <= 1.001);
  }
  return row;
}
function sameHashes(expected, actual) {
  return Array.isArray(actual) && expected.length === actual.length &&
    expected.every((hash,i)=>digestPattern.test(hash) && hash === actual[i]);
}

// Use a literal excerpt as the offline summary. Never promote it into authored text.
export function enrich(artifacts) {
  const terms = new Set(artifacts.organization.subjects);
  const topics = artifacts.terms.filter(t => terms.has(t)).slice(0,8);
  const prose = artifacts.passages.filter(p => !p.code && !p.isHeading);
  let best, score = -1;
  for (const p of prose) {
    const words = new Set(p.text.toLowerCase().match(/[\p{L}\p{N}]+/gu));
    const overlap = topics.filter(t => words.has(t)).length;
    if (overlap > score) { best=p; score=overlap; }
  }
  return {topics, summary:Array.from(best?.text || "").slice(0,320).join("")};
}

export function encodeIntelligence(identity, record) {
  const {id,source,kind} = identity;
  const {artifacts,recallViews,passages,inputHashes} = record;
  check(isUUID(id) && digestPattern.test(source) && artifacts && passages.length <= 31 &&
    inputHashes?.length === passages.length+1 && sameHashes(inputHashes,inputHashes));
  const {topics,summary} = artifacts.topics ? artifacts : enrich(artifacts);
  return {version:1,kind,id,source,recipe:RECIPE,topics,summary,
    ranges:passages.map(({start,end})=>({start,end})),inputHashes,
    gte:[record.wholeNoteVector,...record.vectors].map(v=>pack(v,384)),
    views:recallViews ? {hashes:recallViews.hashes,vectors:recallViews.vectors.map(row=>({
      e5:pack(row.e5,384),mrl1024:pack(row.mrl1024,1024)
    }))} : null};
}

export function decodeIntelligence(payload, identity, document, viewHashes) {
  try {
    const n = document.passages.length;
    check(payload?.version === 1 && payload.recipe === RECIPE && payload.kind === identity.kind &&
      isUUID(identity.id) && payload.id === identity.id && digestPattern.test(identity.source) &&
      identity.source === payload.source && n <= 31 && Array.isArray(payload.ranges) &&
      payload.ranges.length === n && document.passages.every(({start,end},i)=>
        payload.ranges[i].start === start && payload.ranges[i].end === end) &&
      Array.isArray(payload.gte) && payload.gte.length === n+1 &&
      sameHashes(document.inputHashes,payload.inputHashes));
    check(Array.isArray(payload.topics) && payload.topics.length <= 24 &&
      payload.topics.every(t => typeof t === "string" && t.length <= 128) &&
      typeof payload.summary === "string" && payload.summary.length <= 2048);
    const gte = payload.gte.map(v => Array.from(unpack(v,384)));
    let views = null;
    if (payload.views) {
      const {hashes,vectors} = payload.views;
      check(viewHashes.length === 2*n+2 && sameHashes(viewHashes,hashes) &&
        Array.isArray(vectors) && vectors.length === hashes.length);
      views = {hashes,vectors:vectors.map(row=>({e5:unpack(row.e5,384),mrl1024:unpack(row.mrl1024,1024)}))};
    }
    return {gte,views,topics:payload.topics,summary:payload.summary};
  } catch { return null; }
}
