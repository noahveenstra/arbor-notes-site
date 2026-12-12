import { sourcePassages } from "./check-0465f1cb0036707d-note-intelligence.mjs";
import { recallQueryCues } from "./check-0465f1cb0036707d-recall-ranking.mjs";
import { requestedValueEvidence } from "./check-0465f1cb0036707d-recall-source-support.mjs";

const stop = new Set(
  "about after again also and are around been before being both but can could did does entry entries find for from had has have how into its just like mention mentions might more much note notes one our out over really remember should some something than that the their them then there these they think this those through until use want was were what when where whether which while who why will with would write wrote you your".split(
    " ",
  ),
);

function terms(text) {
  const tokens =
    String(text)
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) || [];
  return new Set(
    tokens
      .filter((t) => t.length >= 3 && !stop.has(t))
      .map((t) => (t.length > 4 ? t.replace(/(?:ing|ed|s)$/u, "") : t)),
  );
}

// Before dense vectors are ready, return only passages that independently
// support the cue in their authored text. The full ranker takes over when ready.
export async function firstPassRecall(query, notes, exactIDs = [], current = () => true) {
  const expanded = recallQueryCues(query, 2);
  const cues = expanded.map((text) => ({
    words: terms(text), value: requestedValueEvidence(expanded.length > 1 ? text : query),
  })).filter((cue) => cue.words.size >= 2);
  if (!cues.length) return [];
  const wanted = new Set(cues.flatMap((cue) => [...cue.words]));
  const excluded = new Set(exactIDs),
    frequencies = new Map(),
    sources = [];
  let nextYield = performance.now() + 8;
  let eligible = 0;
  for (const note of notes) {
    if (performance.now() >= nextYield) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (!current()) return [];
      nextYield = performance.now() + 8;
    }
    if (note.complete === false || note.revoked || note.archived || note.deleted || !note.body) continue;
    eligible++;
    const inNote = new Set();
    for (const passage of sourcePassages(note)) {
      if (passage.code || passage.isHeading) continue;
      const hits = [...terms(passage.text)].filter((term) => wanted.has(term));
      for (const term of hits) inNote.add(term);
      if (hits.length >= 2 && !excluded.has(note.id)) sources.push({ note, passage, hits });
    }
    for (const term of inNote) frequencies.set(term, (frequencies.get(term) || 0) + 1);
  }
  if (!current()) return [];
  const weight = (term) => Math.log1p(eligible / (1 + (frequencies.get(term) || 0)));
  const best = new Map();
  for (const {words: cue, value} of cues) {
    const total = [...cue].reduce((sum, term) => sum + weight(term), 0);
    for (const { note, passage, hits } of sources) {
      if (value && !value(passage.text)) continue;
      const matched = hits.filter((term) => cue.has(term));
      if (matched.length < 2) continue;
      const evidence = matched.reduce((sum, term) => sum + weight(term), 0);
      const coverage = evidence / total;
      if (coverage < 0.64) continue;
      const score = coverage * evidence;
      if (score <= (best.get(note.id)?.score ?? -1)) continue;
      best.set(note.id, {
        id: note.id,
        sourceRevision: note.sourceRevision,
        range: { start: passage.start, end: passage.end },
        score,
      });
    }
  }
  return [...best.values()]
    .sort((a, b) => b.score - a.score || String(a.id).localeCompare(String(b.id)))
    .slice(0, 5);
}

let quickWorker, preloadExpiry, sequence=0, epoch=0;
let revisions=new Map();
const requests=new Map();

export function releaseFirstPass() {
  clearTimeout(preloadExpiry);
  quickWorker?.terminate();
  quickWorker=null; revisions.clear(); epoch++;
  for (const task of requests.values()) { clearTimeout(task.timer); task.reject(Error("First pass ended")); }
  requests.clear();
}

export function prepareFirstPass() {
  if (!quickWorker) {
    quickWorker=new Worker(new URL("./check-0465f1cb0036707d-recall-first-pass-worker.mjs",import.meta.url),{type:"module"});
    quickWorker.onmessage=({data})=>{
      const task=requests.get(data.id);
      if(!task) return;
      clearTimeout(task.timer);
      requests.delete(data.id);
      if(data.error) task.reject(Error("First-pass model unavailable"));
      else task.resolve(data);
    };
    quickWorker.onerror=releaseFirstPass;
  }
  return quickWorker;
}

export function preloadFirstPass() {
  prepareFirstPass();
  clearTimeout(preloadExpiry);
  preloadExpiry=setTimeout(()=>{ if(!revisions.size && !requests.size) releaseFirstPass(); },120000);
}

export function localSimilarities(source, phrases) {
  const worker = prepareFirstPass(), id = ++sequence;
  preloadFirstPass();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      requests.delete(id);
      reject(Error("Local scoring timed out"));
    }, 8000);
    requests.set(id, { resolve: result => resolve(result.scores), reject, timer });
    worker.postMessage({ type: "similarity", id, source, phrases });
  });
}

function boundedNotes(notes) {
  const selected=[];
  let characters=0;
  for(const note of notes) {
    if(note.complete===false || note.revoked || note.archived || note.deleted || !note.body || note.body.length>30000) continue;
    if(characters+note.body.length>600000 || selected.length>=800) break;
    characters+=note.body.length;
    selected.push(note);
  }
  return selected;
}

// Send only changed sources, and explicitly revoke anything absent. The
// snapshot lives for one search interaction and has no cross-account storage.
function syncQuickCorpus(selected) {
  const worker=prepareFirstPass(), next=new Map(),changed=[];
  for(const note of selected) {
    next.set(note.id,note.sourceRevision);
    if(!note.sourceRevision || revisions.get(note.id)!==note.sourceRevision) {
      const {id,title,authoredTitle,body,sourceRevision,sourceBlocks,createdAt,updatedAt}=note;
      changed.push({id,title,authoredTitle,body,sourceRevision,sourceBlocks,createdAt,updatedAt});
    }
  }
  if(changed.length || next.size!==revisions.size) {
    revisions=next;
    worker.postMessage({type:"sync",ids:[...next.keys()],changed,epoch:++epoch});
  }
  return worker;
}

export function prepareQuickCorpus(notes) {
  const selected=boundedNotes(notes);
  if(selected.length>=10) syncQuickCorpus(selected);
  else if(quickWorker) releaseFirstPass();
}

export function refreshQuickCorpus(notes) {
  if(revisions.size) prepareQuickCorpus(notes());
}

export async function quickRecall(query, notes, current) {
  const selected=boundedNotes(notes);
  if (!current()) return null;
  if(selected.length>=10) {
    try {
      const worker=syncQuickCorpus(selected),id=++sequence, started=epoch;
      const result=await new Promise((resolve,reject)=>{
        const timer=setTimeout(releaseFirstPass,3000);
        requests.set(id,{resolve,reject,timer});
        worker.postMessage({type:"query",id,query,epoch});
      });
      return current() && epoch===started ? result : null;
    } catch { if(!current()) return null; }
  }
  return {rows:await firstPassRecall(query,selected,[],current),checked:selected.length,wordsOnly:true};
}
