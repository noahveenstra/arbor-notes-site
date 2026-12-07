import { filingSnapshot } from "./filing-snapshot.mjs";
import { writeLegacy } from "./note-filing.mjs";

// A create-only name shared by browsers makes racing approvals for the same
// path collide. A journal may adopt only the exact create it submitted.
async function folderIdentity(account, path) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([account,path.normalize("NFC").toLowerCase()]))));
  bytes[6] = bytes[6] & 15 | 80;
  bytes[8] = bytes[8] & 63 | 128;
  const hex = Array.from(bytes.slice(0,16),v=>v.toString(16).padStart(2,"0")).join("");
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join("-").toUpperCase();
}
export async function prepareProposal(context, reviewed, selection, enabled) {
  if (!enabled() || !context.current() || !await reviewed.library.unchanged()) throw Error("The library changed. Review the suggestion again.");
  const folders = [], members = [], names = new Set();
  for (const [index,node] of [reviewed.tree,...reviewed.tree.children].entries()) {
    const chosen = node.members.filter(m => selection.ids.has(m.id));
    if (!chosen.length && index > 0) continue;
    const name = selection.names[index]?.trim();
    if (!name || context.cleanName(name) !== name || name.toLowerCase() === "archive") throw Error("Choose a valid folder name.");
    const path = index ? folders[0].path + "/" + name : name;
    const key = path.normalize("NFC").toLowerCase();
    if (names.has(key) || reviewed.library.folderPathOccupied(path)) throw Error("A folder with this name already exists.");
    names.add(key);
    folders.push({path, id:await folderIdentity(context.accountId,path), parent:index ? folders[0].id : null});
    for (const {id,revision} of chosen) members.push({id,revision,path,move:crypto.randomUUID()});
  }
  if (!members.length || new Set(members.map(m=>m.id)).size !== members.length) throw Error("Select at least one note.");
  return {id:crypto.randomUUID(),account:context.accountId,created:Date.now(),folders,members};
}
const lookup = (c, op, ids) => filingSnapshot({...c, proposalScan:true, allowAbsentRichZone:true, noteIds:new Set(ids), current:() => c.current() && c.accountId === op.account});
function report(op) {
  return { moved:op.members.filter(m=>m.saved && !m.undone && !m.superseded).length,
    superseded:op.members.filter(m=>m.superseded).length,selected:op.members.length,
    created:op.folders.filter(f=>f.tag).map(f=>f.path) };
}
export async function commitProposal(c, op, persist, enabled) {
  const active = () => enabled() && c.current() && c.accountId === op.account;
  for (const folder of op.folders) {
    if (!active()) break;
    const lib = await lookup(c,op,op.members.map(m=>m.id));
    const viable = op.members.some(m=>!m.saved && (m.path === folder.path || m.path.startsWith(folder.path + "/")) &&
      lib.sources.get(m.id)?.projection.revision === m.revision && !lib.sources.get(m.id).folderId);
    if (!viable) continue;
    const samePath = lib.folders.find(f=>f.path.toLowerCase() === folder.path.toLowerCase());
    if (samePath) {
      if (samePath.id !== folder.id || !folder.started || !await c.ownsFolder(samePath,op) ||
          folder.tag && samePath.record.recordChangeTag !== folder.tag) throw Error("A reviewed folder has changed. Check the actual placements.");
      folder.tag = samePath.record.recordChangeTag;
    } else {
      if (lib.folderPathOccupied(folder.path)) throw Error("A folder with this name already exists.");
      if (folder.tag || folder.parent && !lib.folders.some(f => f.id === folder.parent && f.record.recordChangeTag === op.folders[0].tag)) throw Error("A reviewed folder is unavailable.");
      if (!active() || !await lib.unchanged() || !active()) break;
      folder.started = true;
      persist(op);
      const saved = await c.createFolder(folder,op,active,lib.unchanged);
      if (!active() || !saved?.recordChangeTag) break;
      folder.tag = saved.recordChangeTag;
    }
    persist(op);
  }
  for (const member of op.members) {
    if (!active()) break;
    if (member.saved || member.undone) continue;
    const lib = await lookup(c,op,[member.id]);
    const source = lib.sources.get(member.id);
    const folder = lib.folders.find(f=>f.path === member.path);
    const approved = op.folders.find(f=>f.path === member.path);
    if (source && folder && source.folderId === approved.id && folder.id === approved.id && member.started) {
      let proof;
      if (c.isRich(member.id)) proof = await c.richLibrary.withFilingHandle(member.id.slice(10),handle=>handle.undoRevision(member.move));
      if (!proof && c.markers) {
        const [marker] = await c.markers.read([{id:member.id,revision:source.projection.revision,folderId:folder.id}]);
        if (marker?.moveId === member.move) proof = marker.revision;
      }
      if (proof) { member.saved = proof; delete member.uncertain; }
      else member.uncertain = true;
      persist(op);
      continue;
    }
    if (!source || source.folderId || source.projection.revision !== member.revision || !folder ||
        folder.id !== approved.id || folder.record.recordChangeTag !== approved.tag || !active()) continue;
    const valid = async () => active() && await c.privateNote(source.record,true) && await lib.unchanged() && active();
    member.started = true;
    persist(op);
    if (c.isRich(member.id)) {
      const rev = await c.richLibrary.withFilingHandle(member.id.slice(10),async handle => {
        if (!await handle.relocate({revision:member.revision,approvedRevision:member.revision,from:"",to:folder.path,
          moveId:member.move,allowed:active,validate:valid})) return null;
        return handle.undoRevision(member.move);
      });
      if (rev) member.saved = rev;
    } else {
      const filename = source.record.fields.relativePath?.value;
      if (!c.native && (!filename || !lib.pathAvailable(folder.path + "/" + filename,member.id))) continue;
      const saved = await writeLegacy(c,source.record,folder,active,valid);
      if (saved) member.saved = saved.recordChangeTag;
    }
    if (member.saved && c.current()) {
      persist(op);
      if (c.markers) {
        try { await c.markers.record(member.id,member.saved,folder.id,"manual",member.move); }
        catch { /* The placement is confirmed even when learning is unavailable. */ }
      }
    }
  }
  return report(op);
}
export async function undoProposal(c, op, persist) {
  const active = () => c.current() && c.accountId === op.account;
  for (const m of op.members) {
    if (!active()) break;
    if (!m.saved || m.undone || m.superseded) continue;
    const lib = await lookup(c,op,[m.id]);
    const source = lib.sources.get(m.id);
    const folder = op.folders.find(f=>f.path === m.path);
    if (source && source.folderId !== folder.id) {
      m.superseded = true;
      if (active()) persist(op);
      continue;
    }
    if (!source || !lib.folders.some(f=>f.id === folder.id && f.path === m.path)) continue;
    const valid = async () => active() && await c.privateNote(source.record,true) && await lib.unchanged() && active();
    if (c.isRich(m.id)) {
      m.undone = await c.richLibrary.withFilingHandle(m.id.slice(10),async handle => {
        await handle.sync();
        const revision = handle.undoRevision(m.move);
        return !!revision && handle.relocate({revision,from:m.path,to:"",moveId:m.move,undo:true,allowed:active,validate:valid});
      });
    } else if (c.native || lib.pathAvailable(source.record.fields.relativePath.value.split("/").pop(),m.id)) {
      let owns = source.projection.revision === m.saved;
      if (!owns && c.markers) {
        const [marker] = await c.markers.read([{id:m.id,revision:source.projection.revision,folderId:folder.id}]);
        owns = marker?.moveId === m.move && marker.disposition === "manual";
      }
      if (owns) m.undone = !!await writeLegacy(c,source.record,null,active,valid);
    }
    if (m.undone && active()) persist(op);
  }
  // CloudKit has no atomic 'delete folder only if no references' across the
  // legacy and rich zones. Leave folder removal to the user's normal controls.
  return report(op);
}
