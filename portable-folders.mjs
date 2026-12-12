import { canonicalID, isUUID, sha256 } from "./intelligence-wire.mjs";
import { folderProfiles } from "./filing-profiles.mjs";

const correctionsName = "corrections-v1";
const strings = (list,n) => Array.isArray(list) && list.length<=n &&
  list.every(s=>typeof s==="string" && s.length<=256);
function mergeCorrections(remote,local) {
  const result = new Map();
  for (const item of [...remote,...local]) {
    const folderId = canonicalID(item?.folderId);
    if (!isUUID(folderId) || typeof item.noteId!=="string" || !item.noteId || item.noteId.length>255 ||
        !strings(item.terms,24)) continue;
    const at = Number.isSafeInteger(item.at) ? item.at : 0;
    const key = JSON.stringify([item.noteId,folderId]);
    const row = {noteId:item.noteId,folderId,terms:item.terms,at};
    const previous = result.get(key);
    if (!previous || previous.at<at || (previous.at===at && JSON.stringify(previous)<JSON.stringify(row)))
      result.set(key,row);
  }
  return [...result.values()].sort((a,b)=>a.at-b.at || (JSON.stringify(a)<JSON.stringify(b)?-1:1)).slice(-200);
}

export async function syncCorrections(store, local, current) {
  for (let attempt=0; attempt<3 && current(); attempt++) {
    const previous = (await store.lookup([correctionsName])).get(correctionsName);
    if (previous && (previous.value?.version!==1 || !Array.isArray(previous.value.items)))
      throw Error("Incompatible filing feedback");
    const before = previous?.value.items || [];
    const items = mergeCorrections(before,local);
    if (!current()) break;
    if (before.length===items.length && before.every((v,i)=>v.noteId===items[i].noteId &&
        v.folderId===items[i].folderId && v.at===items[i].at &&
        JSON.stringify(v.terms)===JSON.stringify(items[i].terms))) return items;
    try {
      await store.save(correctionsName,{version:1,items},previous,current);
      return items;
    } catch(error) {
      if (!["SERVER_RECORD_CHANGED","ALREADY_EXISTS","CONFLICT","RECORD_ALREADY_EXISTS"].includes(error.code)) throw error;
    }
  }
  throw Error("Filing corrections changed");
}

// All folders compete for the same terms. Even a competing folder changing
// membership can remove a distinctive subject from an unchanged profile.
export async function profileSource(library,approvals) {
  const approved = new Set(approvals.filter(a=>["keep","manual"].includes(a.disposition) &&
      a.accountId===library.snapshot.accountId)
    .map(a=>JSON.stringify([a.noteId,a.revision,canonicalID(a.folderId)])));
  const members = library.evidence.filter(e=>e.accountId===library.snapshot.accountId &&
    approved.has(JSON.stringify([e.id,e.revision,canonicalID(e.folderId)])));
  const sort = rows=>rows.map(r=>JSON.stringify(r)).sort();
  const folders = sort(library.folders.map(f=>[canonicalID(f.id),f.path]));
  const sources = sort(members.map(e=>[e.id,e.revision,canonicalID(e.folderId)]));
  // Context is revision-bound but does not confer approval. Keep explicit
  // placements separate so a prediction cannot manufacture training labels.
  const pending = new Set(approvals.filter(a=>a.disposition==="pending" && a.accountId===library.snapshot.accountId)
    .map(a=>JSON.stringify([a.noteId,a.revision,canonicalID(a.folderId)])));
  const context = library.evidence.filter(e=>e.accountId===library.snapshot.accountId && e.revision &&
    !e.shared && !e.archived && !e.removed && !e.deleted && e.eligible!==false && e.complete!==false &&
    !pending.has(JSON.stringify([e.id,e.revision,canonicalID(e.folderId)])));
  const inputs = sort(context.map(e=>[e.id,e.revision,canonicalID(e.folderId)]));
  return {members,context,source:await sha256(JSON.stringify([folders,sources,inputs]))};
}

function restore(row, folder, expected, source) {
  if (row?.version!==1 || row.source!==source || row.id!==canonicalID(folder.id) ||
      !Array.isArray(row.members) || row.members.length!==expected.size ||
      !strings(row.subjects,12) || !strings(row.examples,3) || row.examples.some(id=>!expected.has(id)) ||
      !["supported","sparse"].includes(row.confidence)) return;
  const members=[], counts=new Map();
  for (const member of row.members) {
    if (!expected.has(member.id) || expected.get(member.id)!==member.revision || !strings(member.terms,128)) return;
    expected.delete(member.id);
    members.push({id:member.id,terms:member.terms,confirmed:true});
    for (const term of member.terms) counts.set(term,(counts.get(term)||0)+1);
  }
  return {id:folder.id,path:folder.path,accountId:folder.accountId,members,counts,
    subjects:row.subjects,purpose:row.subjects.slice(0,4).join(", "),examples:row.examples,confidence:row.confidence};
}

export async function portableProfiles(store, library, approvals, feedback, cache, current) {
  const {members,source,context} = await profileSource(library,approvals);
  const folders = new Map(), pending=[];
  const ids = library.folders.map(f=>canonicalID(f.id));
  if (ids.length>200 || new Set(ids).size!==ids.length)
    throw Error("Ambiguous folder identity");
  // Older importers may have opaque local folder IDs. Never manufacture
  // a UUID or cloud key for them.
  if (ids.some(id=>!isUUID(id))) return folderProfiles(library,feedback,cache);
  const profiles = await store.lookup(ids.map(id=>"profile-"+id));
  for (const folder of library.folders) {
    const id = canonicalID(folder.id), name = "profile-"+id;
    const prior = profiles.get(name);
    const expected = new Map(members.filter(e=>canonicalID(e.folderId)===id).map(e=>[e.id,e.revision]));
    const saved = restore(prior?.value,folder,expected,source);
    if (saved) folders.set(folder.id,saved);
    else pending.push({folder,id,name,prior});
  }
  if (!current()) throw Error("Library changed");
  if (!pending.length) return {folders,evidence:members,feedback};
  const computed = folderProfiles({...library,evidence:members},feedback,cache);
  const revisions = new Map(members.map(e=>[e.id,e.revision]));
  async function publish() {
    for (const {folder,id,name,prior} of pending) {
      if (!current()) return;
      if (prior && (prior.value?.version!==1 || prior.value.id!==id)) continue;
      const profile = computed.folders.get(folder.id);
      const {subjects,examples,confidence} = profile;
      const rows = profile.members.map(m=>({id:m.id,revision:revisions.get(m.id),terms:m.terms}));
      const references = context.filter(e=>canonicalID(e.folderId)===id)
        .map(e=>({id:e.id,revision:e.revision})).sort((a,b)=>a.id.localeCompare(b.id));
      await store.save(name,{version:1,id,source,members:rows,subjects,examples,confidence,references},prior,current);
    }
  }
  void publish().catch(()=>{}); // Reconcile again on the next verified snapshot.
  return computed;
}
