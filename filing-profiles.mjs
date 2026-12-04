import { matchExistingFolder, subjectTerms } from "./folder-matcher.mjs";

export function filingFeedback(storage, accountId) {
  const prefix = "arbor.web.filing-feedback.v1." + encodeURIComponent(accountId) + ".";
  function record(noteId, folderId, disposition, text = "") {
    if (!accountId || !noteId || !folderId || !["pending","keep","undo","manual"].includes(disposition)) return false;
    const key = prefix + encodeURIComponent(noteId) + ":" + encodeURIComponent(folderId);
    try {
      storage.setItem(key,JSON.stringify({ accountId, noteId, folderId, disposition, terms:subjectTerms(text).slice(0,24) }));
      return true;
    } catch { return false; }
  }
  function read() {
    const signals = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key?.startsWith(prefix)) continue;
      let item;
      try { item = JSON.parse(storage.getItem(key)); } catch { continue; }
      if (item?.accountId === accountId && Array.isArray(item.terms)) signals.push(item);
    }
    return signals;
  }
  return { read, record };
}

// Reuse only the term extraction for an unchanged member revision. Membership,
// competing folders and summaries are rebuilt from each verified snapshot.
export function folderProfiles(library, feedback, cache = new Map()) {
  const account = library.snapshot.accountId;
  const signals = new Map(), entries = [], kept = new Set();
  for (const f of feedback) if (f.accountId === account) signals.set(JSON.stringify([f.noteId,f.folderId]),f);
  const folders = new Map(library.folders.map(f=>[f.id,{ id:f.id, accountId:account, path:f.path, members:[], counts:new Map() }]));
  for (const e of library.evidence) {
    const folder = folders.get(e.folderId), signal = signals.get(JSON.stringify([e.id,e.folderId]));
    // Without a placement receipt an older note could be an unreviewed move
    // from another browser. Only confirmed placements train a private profile.
    const explicit = ["manual","keep"].includes(signal?.disposition);
    if (!folder || e.accountId !== account || !explicit) continue;
    const key = JSON.stringify([account,e.id,e.revision,e.folderId]);
    const terms = cache.get(key) || e.organization?.subjects || subjectTerms(e.title + " " + e.text);
    cache.set(key,terms);
    kept.add(key);
    entries.push(e);
    folder.members.push({ id:e.id, terms, confirmed:explicit });
    for (const t of terms) folder.counts.set(t,(folder.counts.get(t)||0)+1);
  }
  for (const key of cache.keys()) if (!kept.has(key)) cache.delete(key);
  for (const f of folders.values()) {
    f.subjects = [...f.counts.keys()].filter(t=>f.counts.get(t)>=2 && ![...folders.values()].some(o=>o !== f && o.counts.has(t)))
      .sort((a,b)=>f.counts.get(b)-f.counts.get(a) || a.localeCompare(b)).slice(0,12);
    f.examples = f.members.map(m => ({id:m.id, overlap:m.terms.filter(t=>f.subjects.includes(t)).length}))
      .sort((a,b)=>b.overlap-a.overlap || a.id.localeCompare(b.id)).slice(0,3).map(m=>m.id);
    f.purpose = f.subjects.slice(0,4).join(", ");
    f.confidence = f.subjects.length >= 2 && f.members.length >= 2 ? "supported" : "sparse";
  }
  return { folders, evidence:entries, feedback:feedback.filter(f=>f.accountId === account) };
}

export function adaptiveMatch(library, note, profiles) {
  const input = { ...library, evidence:profiles.evidence, note };
  const result = matchExistingFolder(input);
  if (result.status !== "matched") return result;
  const terms = new Set(note.organization?.subjects || subjectTerms(note.title + " " + note.body));
  const veto = profiles.feedback.some(f => f.folderId === result.folderId && f.disposition === "undo" &&
    f.terms.filter(t => terms.has(t)).length >= 2);
  return veto ? {status:"abstain",folderId:null,reason:"previously-corrected",rankedCandidates:result.rankedCandidates} : result;
}
