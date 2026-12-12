// Shared by the Web and phone runtimes. Treat an existing placement as
// context, never as a manual endorsement. Pending moves cannot train themselves.
import {canonicalID} from "./intelligence-wire.mjs";
import {subjectTerms} from "./organization-features.mjs";

export function contextExamples(library, feedback) {
  const owner = library.snapshot.accountId;
  const key = (id, folder) => JSON.stringify([id, canonicalID(folder)]);
  const signals = new Map();
  for (const f of feedback || []) if (f.accountId === owner) {
    signals.set(key(f.noteId,f.folderId), f);
  }
  const examples = [];
  for (const e of library.evidence) {
    if (e.accountId !== owner || e.archived || e.shared || e.deleted || e.removed ||
        e.complete === false || e.eligible === false || !e.revision || !e.id || !e.text?.trim()) continue;
    const signal = signals.get(key(e.id,e.folderId));
    if (signal && (signal.revision && signal.revision !== e.revision ||
        !["keep","manual"].includes(signal.disposition))) continue;
    examples.push({...e, confirmed:!!signal});
  }
  return examples;
}

const emergency = reason => Object.assign(new Error(reason), {code:"FILING_MODEL_UNAVAILABLE"});
const score = (a,b) => a.reduce((sum,x,i)=>sum+x*b[i],0);
function unit(vector) {
  if (vector?.length !== 384 || !vector.every(Number.isFinite)) throw emergency("Invalid GTE vector");
  const norm = Math.sqrt(score(vector, vector));
  if (!(norm > 0) || !Number.isFinite(norm)) throw emergency("Missing GTE vector");
  return Array.from(vector, x=>x/norm);
}

function passages(body) {
  const useful = parts => [...new Set(parts.map(s=>s.trim()).filter(s=>s.length>=30 && subjectTerms(s).length>=3))];
  const paragraphs = useful(body.split(/\n+/u));
  const rows = paragraphs.length >= 2 ? paragraphs : useful(body.split(/(?<=[.!?])\s+(?=[A-Z])/u));
  if (rows.length <= 10) return rows;
  return Array.from({length:10},(_,i)=>rows[Math.round(i*(rows.length-1)/9)]);
}

const softReasons = new Set(["weak-local-evidence","competing-local-evidence","ambiguous-top-folders",
  "non-distinctive-local-evidence","cold-start-no-unique-folder-label","cold-start-insufficient-context",
  "cold-start-uncertain-context","diffuse-evidence"]);

// Compare folders by strongest independent neighbours, not the union of all
// their vocabulary. A large folder gets exactly the same two slots as a small one.
export async function contentMatch(library, note, profiles, prior, embed) {
  if (!embed || !library.snapshot.complete || note.accountId !== library.snapshot.accountId ||
      note.folderId || note.folderID || note.folderPath || note.archived || note.shared || note.removed ||
      note.writable===false || note.private===false || !note.revision || !note.id ||
      typeof note.body!=="string" || note.body.length>12000 ||
      (prior.status!=="matched" && !softReasons.has(prior.reason))) return prior;
  const body = note.body.trim();
  const long = body.length>=240;
  if (!long && (prior.status==="matched" || body.length<60 || prior.reason==="cold-start-uncertain-context")) return prior;
  if (prior.reason==="cold-start-unique-folder-label" || (!long && subjectTerms(body).length<5)) return prior;
  const unique = new Map();
  const ids = new Set([note.id]);
  const folders = new Set(library.folders.map(f=>f.id));
  const abstain = reason=>({status:"abstain",folderId:null,reason,rankedCandidates:prior.rankedCandidates});
  const fallback = long && prior.status==="matched" ? abstain("insufficient-content-support") : prior;
  for (const e of contextExamples(library, profiles.feedback)) {
    if (!folders.has(e.folderId) || ids.has(e.id)) return abstain("ambiguous-evidence");
    ids.add(e.id);
    const text = e.text.trim().slice(0,12000);
    const signature = text.normalize("NFKC").toLowerCase().replace(/\s+/gu," ");
    if (unique.has(signature)) {
      if (unique.get(signature)?.folderId !== e.folderId) unique.set(signature,null);
      continue;
    }
    unique.set(signature,{...e,text});
  }
  const examples = [...unique.values()].filter(Boolean).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  if (examples.length<2 || examples.length>400) return fallback;
  const fragments = passages(body);
  // One short capture needs two examples. Long speech also needs agreement
  // across the document, so a repeated introduction cannot decide the folder.
  if (long && fragments.length<2) return fallback;
  const inputs = [...new Set([body,...fragments,...examples.map(e=>e.text)])];
  let vectors;
  try {
    const rows = await embed(inputs);
    if (rows?.length !== inputs.length) throw emergency("Incomplete GTE batch");
    vectors = new Map(inputs.map((text,i)=>[text,unit(rows[i])]));
  } catch { throw emergency("Local folder scoring interrupted"); }

  function rank(text) {
    const byFolder = new Map();
    for (const e of examples) {
      const similarity = score(vectors.get(text), vectors.get(e.text));
      const list = byFolder.get(e.folderId) || [];
      list.push({similarity, weight:e.confirmed?1:0.75});
      byFolder.set(e.folderId,list);
    }
    return [...byFolder].map(([id,rows])=>{
      const top = rows.sort((a,b)=>b.similarity-a.similarity).slice(0,2);
      const weight = top.reduce((sum,r)=>sum+r.weight,0);
      return {id, score:top.reduce((sum,r)=>sum+r.similarity*r.weight,0)/weight,
        count:top.length, best:top[0].similarity, second:top[1]?.similarity, confirmed:weight>1.5};
    }).sort((a,b)=>b.score-a.score);
  }
  const [best,next] = rank(body);
  const margin = best.score-(next?.score??0);
  if (best.count<2 || best.best<.81 || best.second<.77 || best.score<(best.confirmed ? .80 : .83) || margin<.045) return fallback;
  if (prior.status==="matched" && prior.folderId!==best.id) return abstain("conflicting-content-match");
  let votes=0;
  for (const part of fragments) {
    const [first,other] = rank(part);
    if (first.id===best.id && first.score>=.70 && first.score-(other?.score??0)>=.012) votes++;
    if (first.id!==best.id && first.score>=.78 && first.score-(other?.score??0)>=.035) return abstain("competing-passage");
  }
  const agreement = fragments.length ? votes/fragments.length : 0;
  if (long && (votes<2 || agreement<.6)) return abstain("insufficient-passage-agreement");
  const terms = new Set(subjectTerms(body));
  if (profiles.feedback?.some(f=>f.disposition==="undo" && canonicalID(f.folderId)===canonicalID(best.id) &&
      (f.noteId===note.id || f.terms?.filter(t=>terms.has(t)).length>=2))) return abstain("previously-corrected");
  return {status:"matched",folderId:best.id,reason:"local-content-agreement",
    rankedCandidates:prior.rankedCandidates,score:best.score,margin,agreement,examples:examples.length,passages:fragments.length,votes};
}
