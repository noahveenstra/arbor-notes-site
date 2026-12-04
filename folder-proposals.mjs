import { reviewBoundary } from "./proposal-boundaries.mjs";
// Production callers supply complete, account-verified authored text projections.
// No CloudKit, editor, storage, or network operations belong in this detector.
import { cohesiveCandidates, proposalSimilarities } from "./proposal-cohesion.mjs";
import { narrowerPurpose } from "./proposal-purpose.mjs";
import {semanticGroups} from "./proposal-neighbors.mjs";
import { subjectTerms, matchExistingFolder } from "./folder-matcher.mjs";

const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const intersection = (a, b) => [...a].filter(value => b.has(value)).length;
const overlap = (a, b) => intersection(a, b) / Math.max(1, Math.min(a.size, b.size));
const commonWords = new Set("able across along another around better brief can clear come different done during early end example few find follow form found general good great help here important include information initial keep kind like look main many material most much new number one other our particular part point possible process project put really recent regarding related section see session set several should simple some something specific still subject support take thing thought together topic two using various way well work would".split(" "));

export function detectFolderProposals({ snapshot, sources, folders, evidence, vectors, contextVectors, profiles = [] }) {
  if (!snapshot?.complete || !snapshot.accountId || !snapshot.id || sources.size > 600 || folders.length > 200) return [];
  const items = [];
  for (const { projection: note, folderId } of sources.values()) {
    if (note.accountId !== snapshot.accountId || !note.id || !note.revision) return [];
    if (folderId || !note.body?.trim() && !note.title?.trim()) continue;
    const terms = (note.organization?.subjects || subjectTerms(note.title + " " + note.body)).filter(t => !commonWords.has(t)).slice(0, 40);
    if (terms.length >= 3) items.push({ note, terms: new Set(terms) });
  }
  items.sort((a,b) => compare(a.note.id,b.note.id));
  const postings = new Map();
  for (const item of items) {
    for (const term of item.terms) {
      if (!postings.has(term)) postings.set(term, new Set());
      postings.get(term).add(item);
    }
  }
  const groups = new Map();
  const studied = new Set();
  for (const item of items) {
    const repeated = [...item.terms].filter(t => postings.get(t).size >= 2);
    for (let i = 0; i < repeated.length; i++) for (const b of repeated.slice(i+1)) {
      const a = repeated[i];
      const pair = [a,b].sort().join(" ");
      if (studied.has(pair)) continue;
      studied.add(pair);
      const both = [...postings.get(a)].filter(other => postings.get(b).has(other));
      if (both.length < 2) continue;
      const key = JSON.stringify(both.map(m => m.note.id));
      if (groups.has(key)) continue;
      const terms = [...both[0].terms].filter(t => both.every(m => m.terms.has(t)))
        .sort((x,y) => postings.get(x).size-postings.get(y).size || compare(x,y));
      if (both.length === 2 && (terms.length < 4 || overlap(both[0].terms,both[1].terms) < .45)) continue;
      if (new Set(both.map(m => [...m.terms].sort().join(" "))).size < 2) continue;
      if (groups.size >= 1000) return [];
      groups.set(key, { items: new Set(both), terms, key });
    }
  }
  // Two corroborating neighbours can express the same topic using different
  // terms. A single bridge note cannot pull its unrelated neighbours along.
  const originalSeeds = [...groups.values()];
  function prevalence(members) {
    const counts = new Map();
    for (const m of members) for (const t of m.terms) counts.set(t,(counts.get(t) || 0)+1);
    return counts;
  }
  for (const seed of originalSeeds) {
    if (seed.items.size < 3) continue;
    const members = new Set(seed.items);
    const counts = prevalence(members);
    const topics = new Set([...counts].filter(([t,n]) =>
      n >= 2 && n / postings.get(t).size >= 0.35).map(([t])=>t));
    for (const item of items) {
      if (members.has(item)) continue;
      const supported = [...item.terms].filter(t=>topics.has(t));
      if (supported.length < 2) continue;
      const neighbours = [...seed.items].filter(m => supported.filter(t=>m.terms.has(t)).length >= 2);
      if (neighbours.length >= 2 && (supported.length >= 3 ||
          supported.some(t=>seed.terms.includes(t)) && neighbours.length >= Math.ceil(seed.items.size/2))) members.add(item);
    }
    if (members.size === seed.items.size) continue;
    const key = JSON.stringify([...members].map(m=>m.note.id).sort(compare));
    const all = prevalence(members);
    const terms = [...all].filter(([t,n])=>n>=Math.ceil(members.size*.6)).sort(([a,n],[b,m])=>
      m-n || postings.get(a).size-postings.get(b).size || compare(a,b)).map(([t])=>t);
    if (terms.length && !groups.has(key)) groups.set(key,{items:members,terms,key});
  }
  const similarities = proposalSimilarities(items, vectors);
  for (const semantic of semanticGroups(items, similarities, postings)) {
    const existing = groups.get(semantic.key);
    if (!(existing?.affinity >= semantic.affinity)) groups.set(semantic.key,semantic);
  }
  const candidates = cohesiveCandidates(items, groups, similarities, postings, profiles).sort((a,b) => b.items.size-a.items.size || b.terms.length-a.terms.length || compare(a.key,b.key));
  const review = reviewBoundary(items,similarities,proposalSimilarities(items,contextVectors),postings);
  if (!candidates.length) {
    const small = review.smallGroup();
    if (small) candidates.push(small);
  }
  const childPool = [...new Map([...candidates,...groups.values()].map(g=>[g.key,g])).values()]
    .sort((a,b)=>b.items.size-a.items.size || b.terms.length-a.terms.length || compare(a.key,b.key));
  const covered = new Set(), proposals = [];
  const matchCache = new Map();
  function fitsExisting(item) {
    if (!folders.length) return false;
    if (!matchCache.has(item)) {
      const confirmedFit = profiles.some(profile => profile.confidence === "supported" &&
        profile.subjects.filter(t=>item.terms.has(t)).length >= 2 &&
        profile.members.filter(example=>profile.examples.includes(example.id) &&
          example.terms.some(t=>item.terms.has(t) && profile.subjects.includes(t))).length >= 2);
      matchCache.set(item,confirmedFit || matchExistingFolder({snapshot,folders,evidence,note:item.note}).status === "matched");
    }
    return matchCache.get(item);
  }
  function node(group, direct, parentTerms = []) {
    const terms = group.terms.filter(t => !parentTerms.includes(t)).slice(0,3);
    const name = terms.slice(0,2).map(t => t[0].toLocaleUpperCase() + t.slice(1)).join(" ");
    return { name, terms, reason: "These notes share " + terms.join(", ") + ".",
      members: [...direct].map(({note}) => ({ id:note.id, revision:note.revision, title:note.title || note.body.split("\n")[0].slice(0,120) })), children:[] };
  }
  for (const original of candidates) {
    if ([...original.items].some(item=>covered.has(item))) continue;
    const group = review.refine(original);
    if ([...group.items].some(item => covered.has(item))) continue;
    const established = [...group.items].filter(fitsExisting);
    const groupFit = established.length >= 2 && profiles.some(profile =>
      profile.confidence === "supported" && profile.subjects.filter(term => group.terms.includes(term)).length >= 2);
    const representativeFit = profiles.some(profile => {
      const supported = new Set(), matchedExamples = profile.members.filter(example => {
        const terms = example.terms.filter(term => group.terms.includes(term));
        if (terms.length < 2) return false;
        for (const term of terms) supported.add(term);
        return true;
      });
      return matchedExamples.length >= 2 && supported.size >= 3;
    });
    if (representativeFit || groupFit || established.length >= Math.ceil(group.items.size / 2)) {
      // A smaller subset of an already-served topic is still that topic.
      // Keep the whole reviewed group out of further proposed roots.
      for (const member of group.items) covered.add(member);
      continue;
    }
    // Partially overlapping alternatives cannot assign the same note to two topics.
    const conflict = !similarities && candidates.some(other => {
      const shared = intersection(group.items,other.items);
      return shared > 0 && shared < Math.min(group.items.size, other.items.size) &&
        other.items.size >= group.items.size * .7 && shared >= group.items.size * .5;
    });
    if (conflict) continue;
    const purposes = new Map();
    const children = childPool.filter(other => {
      if (other.items.size < 3 || other.items.size > group.items.size / 2 ||
          ![...other.items].every(item => group.items.has(item))) return false;
      const outside = [...group.items].filter(item=>!other.items.has(item));
      const distinguishing = other.terms.filter(t => outside.every(item=>!item.terms.has(t)) &&
        [...other.items].filter(item=>item.terms.has(t)).length >= Math.max(2,Math.ceil(other.items.size*2/3)));
      if (other.affinity && group.affinity && other.affinity - group.affinity < .028) return false;
      const distinct = distinguishing.length >= 2 || distinguishing.length === 1 &&
        other.affinity && group.affinity && other.affinity-group.affinity >= .05;
      if (!distinct) return false;
      const purpose = narrowerPurpose(other.items, outside);
      if (!purpose) return false;
      purposes.set(other, purpose);
      return true;
    });
    const child = children[0];
    const distinctChild = child && !children.slice(1).some(other => overlap(child.items,other.items) < .7 && other.items.size >= child.items.size*.7);
    const direct = [...group.items].filter(item=>!distinctChild || !child.items.has(item));
    const parentTerms = group.terms.filter(t=>direct.some(item=>item.terms.has(t)));
    if (!parentTerms.length) continue;
    const tree = node({...group,terms:parentTerms},direct);
    if (distinctChild) {
      const narrower = child.terms.filter(t=>direct.every(item=>!item.terms.has(t)));
      if (narrower.length) {
        const subfolder = node({...child,terms:narrower},child.items);
        const purpose = purposes.get(child);
        subfolder.reason = "These notes share a purpose (" + purpose + ") and discuss " + narrower.slice(0,2).join(", ") + ".";
        subfolder.terms = [...new Set([...subfolder.terms,purpose])];
        tree.children.push(subfolder);
      }
      else tree.members = node(group,group.items).members;
    }
    proposals.push(tree);
    for (const item of group.items) covered.add(item);
  }
  return proposals;
}

export function proposalFingerprint(tree) {
  const nodes = [tree,...tree.children];
  return { terms:[...new Set(nodes.flatMap(n=>n.terms || subjectTerms(n.name)))].sort(), ids:nodes.flatMap(n=>n.members.map(m=>m.id)).sort() };
}
export function wasDismissed(tree, dismissed) {
  const { terms, ids } = proposalFingerprint(tree), current = new Set(ids);
  return dismissed.some(old => {
    const count = intersection(current,new Set(old.ids));
    return count > 0 && (count / Math.max(ids.length,old.ids.length) >= .65 ||
      count >= Math.min(ids.length,old.ids.length)*.5 && overlap(new Set(terms),new Set(old.terms)) >= .5);
  });
}
