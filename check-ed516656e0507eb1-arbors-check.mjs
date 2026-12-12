import {createCloudKitAuthTransport, CloudKitEncryptedWebServices} from "./check-ed516656e0507eb1-cloudkit-encrypted-web-services.mjs";
import {cloudKitDocuments,matchingGeneratedTitle,decodeDocument} from "./rich-document/writer.mjs";

import {richSourceText} from "./check-ed516656e0507eb1-filing-text.mjs";

import { arborSession,arborTransport } from "./check-ed516656e0507eb1-arbor-session.mjs";
import { createArborStateSync } from "./check-ed516656e0507eb1-arbor-cloudkit-sync.mjs";
import { privateFilingIds } from "./check-ed516656e0507eb1-filing-private.mjs";
import { webProof,verifyProof } from "./check-ed516656e0507eb1-arbor-proof.mjs";
import { orderedSources,discoveryKey,analysisKey,unpackWork } from "./check-ed516656e0507eb1-arbor-work.mjs";
import { suggestArborTopics } from "./check-ed516656e0507eb1-arbor-topics.mjs";
import { analyzeArbor,disposeArborInference } from "./check-ed516656e0507eb1-arbor-inference.mjs";
import { fingerprint, savedTopics } from "./check-ed516656e0507eb1-arbor-portable.mjs";
const status = document.querySelector("#result"), buttons = [...document.querySelectorAll("button")];
const show = message => { status.textContent = message; };
const disable = value => buttons.forEach(b=>b.disabled=value);
const signedOut = "Sign in through Open Arbor in this browser, then reload this page.";
const check = value=>{if (!value) throw Error("Verification incomplete");};
async function start() {
  const config = window.ARBOR_CLOUDKIT_CONFIG;
  if (window.top!==window || config?.environment!=="production" ||
      config.containerIdentifier!=="iCloud.com.noahveenstra.arbor") return show("Unavailable.");
  const {containerIdentifier,apiToken,environment}=config;
  const transport=createCloudKitAuthTransport({containerIdentifier});
  if (!transport.hasToken()) return show(signedOut);
  const {authTokenStore}=transport;
  CloudKit.configure({services:{authTokenStore,fetch:transport.fetch},containers:[
    {containerIdentifier,environment,apiTokenAuth:{apiToken,persist:true}}
  ]});
  const user=await CloudKit.getDefaultContainer().setUpAuth();
  const appleId=user?.userRecordName;
  let connected=true;
  window.addEventListener("pagehide",()=>{connected=false;disable(true);});
  const current=()=>Boolean(connected && appleId && localStorage.getItem("arbor.web.account-id")===appleId && transport.hasToken());
  if (!current()) return show(signedOut);
  const client=new CloudKitEncryptedWebServices({containerIdentifier,apiToken,environment,databaseScope:"private",
    authTokenStore,fetchImpl:(url,init)=>transport.fetchForSession(url,init,current)});
  const docs=cloudKitDocuments({config,transport,isCurrent:current,accountID:appleId});
  const settings={accountId:appleId,current,client,storage:localStorage,scope:[containerIdentifier,environment,config.schemaMode,appleId].join("::")};
  const cloud=arborTransport(settings);
  async function corpus() {
    let cursor;
    const source=new Map(), titles=new Map();
    for(let step=0;step<1000;step++){
      const page=await docs.changes(cursor);
      check(current() && !page.missing);
      for(const item of page.generatedTitles || [])titles.set(item.id,item.value);
      for(const n of page.entries){
        if(n.shared || n.archived || n.removed || !n.body)source.delete(n.id);
        else source.set(n.id,n);
      }
      if(!page.more)break;
      check(step<999 && page.cursor && page.cursor!==cursor);
      cursor=page.cursor;
    }
    const eligible=await privateFilingIds(client,appleId,[...source.keys()],current);
    const notes=[];
    for(const id of eligible){
      const n=source.get(id), doc=decodeDocument(n.body), lead=doc.blocks[0];
      const {body}=richSourceText(doc);
      const title=lead?.type==="heading" && lead.level===1 ? body.split("\n",1)[0].slice(0,180) : "";
      const noteId="rich-note-"+id;
      const generated=matchingGeneratedTitle({...n,recordName:noteId,title:title || "Untitled"},titles.get(id));
      if(body.slice(title.length).trim())notes.push({noteId,title,body,legacyTitle:title || generated || "Untitled",createdAt:n.created,modifiedAt:n.modified});
    }
    return orderedSources(notes);
  }
  async function migrate(readOnly){
    const session=arborSession(settings);
    const state=createArborStateSync({...settings,isCurrent:current});
    try{
      if(!readOnly)check(await state.sync() && await session.sync());
      const saved=state.store.getState(), prefs=session.state();
      const notes=await corpus();
      const info={eligible:notes.length,saved:saved.definitions.arbors.length,themes:saved.definitions.themes.length,
        history:saved.snapshots.length,corrections:saved.corrections.length,links:prefs.answers.length,
        hidden:prefs.hidden.length,dismissals:prefs.dismissed.length,names:Object.keys(prefs.names).length,
        discoveryRuns:0,analysisRuns:0,verifiedAnalyses:0};
      const key=await discoveryKey(notes);
      const fetched=async()=>unpackWork({kind:"discovery",key,notes},await cloud.read("discovery-v1-"+key));
      if(!readOnly)await session.discovery(notes,()=>{info.discoveryRuns++;return suggestArborTopics(notes);},current);
      const found=await fetched();
      check(found);
      const savedList=await savedTopics(await cloud.read("state"),notes);
      const labels=new Set(savedList.map(t=>t.title.toLowerCase()));
      const all=[...savedList,...found.filter(t=>!labels.has(t.title.toLowerCase()))];
      info.discovered=found.length;
      info.primary=found.filter(t=>t.primary).length;
      info.questions=0;
      for(const topic of all){
        if(!topic.passages.length)continue;
        const topics=all.filter(t=>t.id!==topic.id && !prefs.hidden.includes(fingerprint(JSON.stringify([t.id,topic.id].sort())))).slice(0,12);
        if(!topics.length)continue;
        const key=await analysisKey(topic,topics);
        if(!readOnly)await session.analysis(topic,topics,()=>{info.analysisRuns++;return analyzeArbor({topic,topics});},current);
        const restored=unpackWork({kind:"analysis",key,topic,topics},await cloud.read("analysis-v1-"+key));
        if(restored){info.verifiedAnalyses++;if(restored.question)info.questions++;}
      }
      check(current() && key===await discoveryKey(await corpus()));
      show("Inventory verified. "+JSON.stringify(info));
    }finally{state.dispose();session.dispose();disposeArborInference();}
  }
  for(const button of buttons)button.onclick=async()=>{
    disable(true);
    show("Checking the current account…");
    try{
      if(button.id==="compare"){
        const notes=await corpus(), key=await discoveryKey(notes);
        const restored=unpackWork({kind:"discovery",key,notes},await cloud.read("discovery-v1-"+key));
        const fresh=suggestArborTopics(notes);
        const prior=suggestArborTopics(notes.map(n=>({...n,title:n.legacyTitle})));
        check(current() && restored && key===await discoveryKey(await corpus()));
        const ids=items=>JSON.stringify(items.map(t=>t.id).sort());
        show("Discovery verified. "+JSON.stringify({eligible:notes.length,legacy:prior.length,fresh:fresh.length,
          matchesCloud:ids(fresh)===ids(restored),matchesPrevious:ids(fresh)===ids(prior),modelInputs:0}));
        return;
      }
      if(button.id==="sync" || button.id==="audit")return await migrate(button.id==="audit");
      const phone=button.id==="read", key=phone?"check-v1-phone":"check-v1-web";
      let raw=await cloud.read(key);
      if(!raw && !phone){
        const seed=await webProof();
        raw=await cloud.merge(key,current=>current??seed);
      }
      if(!raw)return show("Waiting for iPhone.");
      const metrics=await verifyProof(raw,phone);
      show((phone?"iPhone → Web":"Web readback")+" verified. "+JSON.stringify(metrics));
    }catch(error){
      const code=["AUTHENTICATION_REQUIRED","THROTTLED","SERVER_RECORD_CHANGED","INVALID_ARGUMENTS"].includes(error.code)?error.code:"";
      show(current()?"Check incomplete. "+code:signedOut);
    }finally{disable(!current());}
  };
  show("Signed in. Choose a check.");
  disable(false);
}
window.addEventListener("load",()=>start().catch(()=>show(signedOut)));
