import { parseRecallCalendar, scoreSourceCalendar, sourceCalendar } from "./check-0465f1cb0036707d-recall-calendar.mjs";
import { loadStaticEncoder, localResource } from "./check-0465f1cb0036707d-local-static-encoder.mjs";
import { sourcePassages } from "./check-0465f1cb0036707d-note-intelligence.mjs";
import { recallQueryCues, selectRecallAlternatives } from "./check-0465f1cb0036707d-recall-ranking.mjs";
import { preliminarySourceRequirements, requestedValueEvidence } from "./check-0465f1cb0036707d-recall-source-support.mjs";
import { dot, normalized, relative, supportFeatures, textIndex, topStats, detailVocabulary, supportedQueryDetails, sourceTermPostings, sourceConstraint } from "./check-0465f1cb0036707d-recall-evidence.mjs";

async function load() {
  const [encode, gate] = await Promise.all([loadStaticEncoder(), localResource("./recall-first-pass-policy.json", "json")]);
  return {encode, gate, stop:new Set(gate.stop)};
}

const add = (a,b) => a.map((value,i) => value+b[i]);

function project(note, encode) {
  const projected = sourcePassages(note).filter(p=>!p.code && !p.isHeading);
  if (!projected.length) return null;
  const title = note.authoredTitle ?? note.title ?? "";
  const titleSum = encode(title), wholeSum = titleSum.slice();
  const passages = projected.map(passage=>{
    const bare = encode(passage.text);
    for (let i=0;i<wholeSum.length;i++) wholeSum[i]+=bare[i];
    const heading=passage.heading.length ? encode(passage.heading.join(" ")) : null;
    return {start:passage.start, end:passage.end, text:title+" "+passage.text, authoredText:passage.text,
      bare:normalized(bare), p:normalized(add(heading ? add(titleSum,heading) : titleSum,bare))};
  });
  return {id:note.id,sourceRevision:note.sourceRevision,title:normalized(titleSum),whole:normalized(wholeSum),passages,
    calendar:sourceCalendar({createdAt:note.createdAt,editedAt:note.updatedAt,passages:projected})};
}

const records=new Map();
let snapshot;
function update(data,bundle) {
  const live=new Set(data.ids), encode=bundle.encode;
  for(const id of records.keys()) if(!live.has(id)) records.delete(id);
  for(const note of data.changed) records.set(note.id,project(note,encode));
  const docs=data.ids.map(id=>records.get(id)).filter(Boolean);
  const passages=docs.flatMap((d,doc)=>d.passages.map((p,index)=>({...p,doc,index})));
  const support=textIndex(passages.map(p=>p.text),bundle.stop,true);
  snapshot={docs,passages,support,detailTerms:detailVocabulary(support,passages.map(p=>p.text)),
    sourceTerms:sourceTermPostings(docs.map(d=>({id:d.id,title:"",body:d.passages.map(p=>p.text).join(" ")})),bundle.stop),checked:data.ids.length,epoch:data.epoch};
}

function search(query, snapshot, bundle) {
  const {docs,passages,support,checked}=snapshot;
  const encode=bundle.encode;
  if (!passages.length) return {rows:[],checked};
  const {clues,subject}=parseRecallCalendar(query);
  const dates=docs.map(doc=>scoreSourceCalendar(clues,doc.calendar));
  const requirements=clues.length ? preliminarySourceRequirements(query) : null;
  const cues=recallQueryCues(query,2), evidence=[], choices=[];
  for (const cue of cues) {
    const valueEvidence=requestedValueEvidence(cues.length>1 ? cue : query);
    if (!supportedQueryDetails(cue,subject,snapshot.detailTerms,bundle.stop,requirements?.allowParaphrase)) return {rows:[],checked};
    const q=normalized(encode(cue)), stats=supportFeatures(support,cue,bundle.stop), scores={};
    for (const key of ["p","whole","bare","title"]) {
      const rows=(key==="p"||key==="bare") ? passages : docs;
      const sim=rows.map(row=>dot(q,row[key]));
      stats.push(...topStats(sim));
      scores[key]=relative(sim);
    }
    evidence.push(stats);
    const best=new Map();
    passages.forEach((p,i)=>{
      const date=dates[p.doc];
      if (date?.excludes) return;
      const score=scores.bare[i]+0.9*scores.p[i]+0.4*scores.title[p.doc]+0.5*scores.whole[p.doc]+
        (date ? date.strength+1.25*(date.byPassage[p.index] || 0) : 0);
      if (score <= (best.get(p.doc)?.score ?? -Infinity)) return;
      if ((valueEvidence && !valueEvidence(p.authoredText)) ||
          (requirements && !requirements.matches(p.authoredText))) return;
      const d=docs[p.doc];
      best.set(p.doc,{id:d.id,sourceRevision:d.sourceRevision,range:{start:p.start,end:p.end},score});
    });
    const constraint=sourceConstraint(cue,subject,snapshot.sourceTerms,bundle.stop);
    choices.push([...best.values()].filter(row=>!constraint || constraint.has(row.id)).sort((a,b)=>b.score-a.score).slice(0,5));
  }
  if (!evidence.length) return {rows:[],checked};
  const weakest=evidence[0].map((_,i)=>Math.min(...evidence.map(row=>row[i])));
  const supported = bundle.gate.bias + dot(weakest,bundle.gate.weights) >= bundle.gate.threshold;
  return {rows:supported && (choices.every(rows=>rows.length) || /\bor\b/iu.test(query)) ? selectRecallAlternatives(choices,5) : [],checked};
}

const loaded = load();
loaded.catch(()=>{}); // Report a failed preload to the calling search.
self.onmessage = async ({data}) => {
  try {
    const bundle=await loaded;
    if (data.type === "similarity") {
      // Stateless requests must not replace Recall's account or search snapshot.
      const source = normalized(bundle.encode(data.source));
      const scores = data.phrases.map(text => dot(source, normalized(bundle.encode(text))));
      self.postMessage({ id: data.id, scores });
      return;
    }
    if(data.type==="sync") { update(data,bundle); return; }
    if(snapshot?.epoch!==data.epoch) throw Error("First-pass corpus was superseded");
    self.postMessage({id:data.id, ...search(data.query,snapshot,bundle)});
  } catch {
    if(data.type==="sync") snapshot=null;
    else self.postMessage({id:data.id,error:true});
  }
};
