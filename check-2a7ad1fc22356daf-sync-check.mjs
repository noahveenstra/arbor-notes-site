// Opt-in, aggregate-only check of the shipping adapters. No URL-controlled
// keys, queries, automatic writes or access to the ordinary search cache.
import {createCloudKitAuthTransport, CloudKitEncryptedWebServices} from "./check-2a7ad1fc22356daf-cloudkit-encrypted-web-services.mjs";
import {cloudKitDocuments,encodeDocument,decodeDocument} from "./rich-document/writer.mjs";
import {collaborationZoneName,viewingZoneName} from "./check-2a7ad1fc22356daf-cloudkit-share-reader.mjs";
import {richSourceText} from "./check-2a7ad1fc22356daf-filing-text.mjs";
import {intelligenceStore,intelligenceSync} from "./check-2a7ad1fc22356daf-intelligence-sync.mjs";
import {portableProfiles,syncCorrections} from "./check-2a7ad1fc22356daf-portable-folders.mjs";
import {localNoteTitle,titleSource} from "./check-2a7ad1fc22356daf-local-note-title.mjs";
import {localSimilarities,releaseFirstPass} from "./check-2a7ad1fc22356daf-recall-first-pass.mjs";
import {prepareSemanticIndex,completeSemanticIndex,resetSemanticIndex} from "./check-2a7ad1fc22356daf-semantic-search-index.js";
import {embedTexts} from "./check-2a7ad1fc22356daf-semantic-search.js";

const web = {id:"68e405ac-e487-4f65-aeb8-35021e3365ad",text:"Arbor portability check from Web. Glasshouse seedlings need blue irrigation lines."};
const phone = {id:"50ac7d29-e6a7-46e3-984d-640b46006ba1",text:"Arbor portability check from iPhone. Cedar planters need copper drip valves."};
const status = document.querySelector("#result"), buttons = [...document.querySelectorAll("button")];
const show = message => { status.textContent = message; };
const disable = value => buttons.forEach(b=>b.disabled=value);
const signedOut = "Sign in through Open Arbor in this browser, then reload this page.";
const check = value=>{if (!value) throw Error("Verification incomplete");};
async function learningCheck(store,current) {
  const folderId="ef0acb25-52c4-44ef-a8b1-ed0aebcc09d5";
  const noteId="rich-note-"+web.id, revision="verified-web-1", accountId="fixture";
  const library={snapshot:{accountId,complete:true},folders:[{accountId,id:folderId,path:"Glasshouse",name:"Glasshouse"}],
    evidence:[{accountId,id:noteId,revision,folderId,title:"",text:web.text}]};
  const approvals=[{accountId,folderId,noteId,revision,disposition:"manual"}];
  const prefix="check-v1-", pending=[];
  // These keys never enter normal profile lookup or the user's Undo log.
  const isolated={
    async lookup(names) {
      const rows=await store.lookup(names.map(name=>prefix+name));
      return new Map([...rows].map(([k,v])=>[k.slice(prefix.length),v]));
    },
    async save(name,value,prior,live) {
      check(!prior && current());
      const job=store.save(prefix+name,value,null,live);
      pending.push(job);
      return job;
    }
  };
  await syncCorrections(isolated,[{noteId,folderId,terms:["seedling","irrigation"],at:1800000000000}],current);
  const profiles=()=>portableProfiles(isolated,library,approvals,approvals,new Map(),current);
  await profiles();
  await Promise.all(pending);
  const writes=pending.length;
  const verified=await profiles();
  const rows=await isolated.lookup(["corrections-v1","phone-feedback"]);
  check(current() && pending.length===writes && verified.folders.get(folderId)?.members[0]?.id===noteId);
  const fromWeb=item=>item.noteId===noteId && item.folderId===folderId &&
    item.at===1800000000000 && item.terms.join(" ")==="seedling irrigation";
  check(rows.get("corrections-v1")?.value?.items?.some(fromWeb));
  const reply=rows.get("phone-feedback")?.value;
  const complete=reply?.version===1 && reply.items?.length===2 && reply.items.some(fromWeb) &&
    reply.items.some(item=>item.noteId==="rich-note-"+phone.id && item.folderId===folderId &&
      item.at===1800000000001 && item.terms.join(" ")==="cedar valve");
  show("Web profile and Undo verified. Profile rebuilds on readback 0. "+
    (complete?"iPhone feedback verified. Both decisions received.":"Waiting for iPhone feedback."));
}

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
  // No inference or writes. Report just presence and source binding, even
  // if the phone stopped between the document, title and index saves.
  async function phoneRecords() {
    const {id}=phone;
    const row=await docs.read(id);
    if (!row) return show("Waiting for the iPhone sample.");
    const store=intelligenceStore({client,appleId,current});
    const titleName="generated-title-"+id, indexName="note-"+id;
    const title=(await store.lookup([titleName],{zoneName:"ArborRichDocuments-v1"})).get(titleName)?.value;
    const payload=(await store.lookup([indexName])).get(indexName)?.value;
    async function root(zoneName) {
      check(current());
      let reply;
      try {reply=await client.lookupRecords([id],{zoneName,ownerRecordName:appleId},["currentSnapshotRecordName"]);}
      catch (error) {if(error.code==="ZONE_NOT_FOUND") return false;throw error;}
      const record=reply.records?.[0];
      check(reply.records?.length===1 && record.recordName===id);
      if (["UNKNOWN_ITEM","NOT_FOUND","RECORD_NOT_FOUND","ZONE_NOT_FOUND"].includes(record.serverErrorCode)) return false;
      check(!record.serverErrorCode);
      return !record.deleted;
    }
    const collaboration=await root(collaborationZoneName), view=await root(viewingZoneName);
    check(current() && (await docs.read(id))?.revision===row.revision);
    const titleValid=title?.version===1 && title.noteID===id && title.bodyFingerprint===row.bodyFingerprint;
    const indexValid=payload?.version===1 && payload.id===id && payload.kind==="rich" && payload.source===row.bodyFingerprint;
    show("Status verified. Archived "+row.archived+", shared "+row.shared+
      ". Title present "+Boolean(title)+", source match "+titleValid+
      ". Index present "+Boolean(payload)+", source match "+indexValid+
      ". Collaboration "+collaboration+", public view "+view+".");
  }
  // The original phone note can be indexed by any signed-in client. For a
  // directional test, read only the copy published by the phone verifier.
  // This adapter exposes no write methods and cannot fall back to note-<id>.
  const phoneOnly = {
    async lookupRecords(names,zone,keys) {
      if (zone.zoneName!=="ArborIntelligenceV1") return client.lookupRecords(names,zone,keys);
      const original="note-"+phone.id, key="check-v1-phone-index-"+phone.id;
      check(names.length===1 && names[0]===original);
      const response=await client.lookupRecords([key],zone,keys);
      check(response.records?.length===1 && response.records[0].recordName===key);
      return {records:[{...response.records[0],recordName:original}]};
    }
  };
  const inspect=async (sample,peer=false)=>{
    check(current());
    const {id,text}=sample, name="rich-note-"+id;
    const raw=encodeDocument({format:"arbor.rich-text",version:1,blocks:[{type:"paragraph",runs:[{text}]}]});
    let row=await docs.read(id);
    if (!row && sample===web) {
      check(current());
      row=await docs.create(id,raw,"");
    }
    if (!row) return show("Waiting for the iPhone sample. Check again after it has synced.");
    // Distinguish a withdrawn sample from an encoding change. Never display
    // source text, upload a replacement, or unarchive on behalf of the user.
    if (row.shared) return show("Sample sharing changed. Reuse blocked.");
    if (row.body.length!==raw.length || !row.body.every((b,i)=>b===raw[i])) {
      const visible = richSourceText(decodeDocument(row.body)).body;
      return show(visible===text ? "Sample encoding changed. Reuse blocked." :
        "Sample text differs. Reuse blocked. Nothing was overwritten.");
    }
    if (row.archived) return show("Sample is archived. Original bytes match. Reuse blocked.");
    const portable={kind:"rich",name,id,source:row.bodyFingerprint,revision:row.revision};
    const {body,blocks,filingText}=richSourceText(decodeDocument(row.body));
    const note={id:name,portable,complete:true,sourceRevision:row.revision,revision:row.revision,
      bodyFingerprint:row.bodyFingerprint,authoredTitle:"",title:"Untitled",shared:false,
      recordName:name,filingKind:"rich",filingEligible:true,body,sourceBlocks:blocks,filingText};
    const sync=intelligenceSync({client:peer ? phoneOnly : client,appleId,current,isCurrentSource:s=>current() &&
      s.id===id && s.source===row.bodyFingerprint && s.revision===row.revision});
    const options={accountScope:"check-"+crypto.randomUUID(),verification:true,representation:"combined",portable:sync};
    const read=()=>prepareSemanticIndex([note],options);
    const titleKey="generated-title-"+id, rich={zoneName:"ArborRichDocuments-v1"};
    const titleRecord=async()=>(await sync.store.lookup([titleKey],rich)).get(titleKey)?.value;
    await resetSemanticIndex();
    let prepared=await read();
    const entry=prepared.missing[0];
    check(current() && entry?.portableReceipt);
    const previous=entry.portableReceipt.prior;
    if (!previous && sample===phone) return show(peer ? "Waiting for the iPhone-only index copy." :
      "iPhone note received. Waiting for its portable index.");
    if (previous && (prepared.passages.length || !entry.previousViews))
      return show("The saved index did not match the current recipe or source. No model ran.");
    let message="";
    if (!previous) {
      show("Computing the Web sample once and saving its private index…");
      const jobs=[];
      prepared.portable={...sync,publish(...args) {
        const job=sync.publish(...args);
        jobs.push(job);
        return job;
      }};
      const {rows}=await embedTexts(prepared.passages);
      await completeSemanticIndex(prepared,rows);
      check(jobs.length===1);
      await Promise.all(jobs);
      message="Created Web index. New GTE inputs "+rows.length+", E5/static inputs "+prepared.supplementalInputs+".\n";
    }
    if (sample===web && !await titleRecord()) {
      await sync.title(note,()=>localNoteTitle(titleSource(note),localSimilarities),current);
    }
    // A second cold import must consume verified CloudKit bytes. Do not
    // let the check repair missing results or fall back to model inference.
    await resetSemanticIndex();
    prepared=await read();
    const restored=prepared.missing[0];
    check(current() && restored?.portableReceipt?.prior && !prepared.passages.length &&
      restored.previousViews && restored.artifacts.summary && restored.artifacts.topics.length);
    prepared.portable=null;
    await completeSemanticIndex(prepared,[]);
    check(prepared.supplementalInputs===0);
    const title=await titleRecord();
    const same=await docs.read(id);
    check(current() && same?.revision===row.revision && same.bodyFingerprint===row.bodyFingerprint && !same.shared && !same.archived);
    const verifiedTitle=title?.version===1 && title.noteID===id && title.bodyFingerprint===row.bodyFingerprint &&
      typeof title.title==="string" && title.title.trim();
    show(message+(peer?"iPhone-only copy → Web":sample===web?"Web readback":"iPhone → Web")+
      " verified. GTE rows "+restored.reusedVectors.length+", E5/static rows "+restored.previousViews.vectors.length+
      ". New document inputs 0. Passage ranges, topics and summary received. "+
      (verifiedTitle?"Title verified.":"Waiting for a matching title."));
  };
  for (const button of buttons) button.onclick=async()=>{
    disable(true);
    show("Checking the saved revision and the model inputs…");
    try {
      if (button.id==="headers") await phoneRecords();
      else if (button.id==="learning") await learningCheck(intelligenceStore({client,appleId,current}),current);
      else await inspect(button.id==="send"?web:phone,button.id==="peer");
    }
    catch(error){
      const code=["ZONE_NOT_FOUND","ACCESS_DENIED","AUTHENTICATION_REQUIRED","THROTTLED","SERVER_RECORD_CHANGED","INVALID_ARGUMENTS"].includes(error.code)?error.code:"";
      show(current() ? "Check incomplete. "+code+" Retry after sync finishes." : signedOut);
    } finally {releaseFirstPass();await resetSemanticIndex();disable(!current());}
  };
  show("Signed in. Choose a sample to check.");
  disable(false);
}
window.addEventListener("load",()=>start().catch(()=>show(signedOut)));
