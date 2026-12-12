// Isolated synthetic interoperability test. This module never reads the library.
import { suggestArborTopics } from "./check-622145cfd2713f3a-arbor-topics.mjs";
import { analyzeArbor } from "./check-622145cfd2713f3a-arbor-inference.mjs";
import { orderedSources, discoveryKey, analysisKey, packWork, unpackWork } from "./check-622145cfd2713f3a-arbor-work.mjs";
import { fingerprint, mergeSaved, changeExploration, readExploration, savedTopics } from "./check-622145cfd2713f3a-arbor-portable.mjs";
import { createArborStateStore } from "./check-622145cfd2713f3a-arbor-state.js";
import { encodeArborSyncPayload } from "./check-622145cfd2713f3a-arbor-wire.mjs";
import { createPassageAnchor } from "./check-622145cfd2713f3a-passage-anchor.js?v=arb-161-verify-1";

const sources = orderedSources([
  "I think wisdom requires humility because I learn from admitting mistakes.",
  "I see wisdom in asking for advice before settling on a decision.",
  "I keep coming back to the difference between wisdom and experience.",
  "I practice humility by inviting quieter voices to shape my leadership.",
  "I see leadership as a chance to show humility in front of my team."
].map((body,i)=>({noteId:"rich-note-00000000-1111-4111-8111-00000000000"+i,title:"",body,createdAt:1700000000000,modifiedAt:1700000000000})));
const assert = ok=>{if (!ok) throw Error("Arbor interoperability check failed");};
async function buildSaved() {
  const at="2026-12-11T12:00:00.000Z";
  const store=createArborStateStore(null,"fixture",{now:()=>at});
  store.addArbor({id:"root",label:"Journal"});
  store.addTheme({id:"parent",arborId:"root",parentThemeId:null,label:"Practice"});
  store.addTheme({id:"child",arborId:"root",parentThemeId:"parent",label:"Wisdom"});
  const {noteId,body}=sources[0];
  const a=await createPassageAnchor({noteId,body,start:0,end:body.length});
  const state=store.getState(), themeIds=["parent","child"];
  return encodeArborSyncPayload({...state,snapshots:[{
    id:"sample",createdAt:at,requestedAsOf:at,sourceRevisionIds:[{noteId,revisionId:a.sourceRevision}],
    evidenceSetFingerprint:"sha256:fixture",themePaths:[{themeIds,labels:["Practice","Wisdom"]}],
    citations:[{id:"example",noteId,sourceRevisionId:a.sourceRevision,passageId:a.passageId,themeIds,sourceType:"writer",excerpt:body}],
    rendering:{method:"evidence-only",version:"1"},correctionIds:[],parentSnapshotIds:[]
  }]});
}

async function work(input, encode) {
  const notes=sources;
  const discovery={kind:"discovery",key:await discoveryKey(notes),notes};
  const all=input?unpackWork(discovery,input.discovery):suggestArborTopics(notes);
  assert(all?.length>=2);
  const topic=all.find(t=>t.id==="wisdom"), topics=all.filter(t=>t.id==="humility");
  const analysis={kind:"analysis",key:await analysisKey(topic,topics),topic,topics};
  const result=input?unpackWork(analysis,input.analysis):await analyzeArbor({topic,topics,encode});
  assert(result?.method==="gte-small-q8" && result.evidence.length && result.question);
  const raw={discovery:packWork(discovery,all),analysis:packWork(analysis,result)};
  assert(raw.discovery && raw.analysis);
  return {...raw,topicId:topic.id};
}

export async function webProof() {
  const saved=await buildSaved();
  const id=sources[1].noteId, key=fingerprint("fixture question");
  let exploration=changeExploration(null,{kind:"answer",key:id,value:{id,path:[fingerprint("wisdom")],keys:[key]},at:1});
  exploration=changeExploration(exploration,{kind:"dismissed",key,value:[key],at:1});
  exploration=changeExploration(exploration,{kind:"hidden",key:"web-check",value:true,at:1});
  const raw=JSON.stringify({version:1,exploration,saved,...await work()});
  await verifyProof(raw);
  return raw;
}

export async function verifyProof(raw, phone=false) {
  const input=JSON.parse(raw);
  assert(input.version===1 && input.topicId==="wisdom");
  const topics=await savedTopics(input.saved,sources);
  const prefs=readExploration(input.exploration);
  assert(topics.length===3 && topics.every(t=>t.passages.length===1));
  assert(prefs.answers.length===1 && prefs.dismissed.length===1 && prefs.hidden.includes("web-check"));
  if (phone) assert(prefs.hidden.includes("phone-check") && prefs.names.wisdom==="Phone wisdom");
  await work(input);
  return {saved:topics.length,answers:prefs.answers.length,dismissed:prefs.dismissed.length,hidden:prefs.hidden.length,
    discoveryCalls:0,analysisCalls:0};
}

export async function phoneProof(webRecordRaw,encode) {
  const metrics=await verifyProof(webRecordRaw);
  const input=JSON.parse(webRecordRaw);
  let exploration=changeExploration(input.exploration,{kind:"hidden",key:"phone-check",value:true,at:2});
  exploration=changeExploration(exploration,{kind:"name",key:"wisdom",value:"Phone wisdom",at:2});
  let computed=0;
  const output=await work(null,async(...args)=>{computed+=args[0].length;return encode(...args);});
  assert(computed>0);
  const raw=JSON.stringify({version:1,saved:mergeSaved(null,input.saved),exploration,...output});
  await verifyProof(raw,true);
  return {raw,metrics:{...metrics,producerInputs:computed}};
}
