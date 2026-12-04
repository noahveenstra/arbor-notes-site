import { narrowerPurpose } from "./proposal-purpose.mjs";

const incidental = new Set(("above across around beside before after front back early late final first last new old near " +
  "inside outside side small large high low loose warm dry water big little clear hard red blue green white dark light print day sample count left right").split(" "));

function counts(members) {
  const result = new Map();
  for (const member of members) for (const term of member.terms) {
    if (!incidental.has(term)) result.set(term, (result.get(term) || 0) + 1);
  }
  return result;
}

export function reviewBoundary(items, raw, context, postings) {
  const index = new Map(items.map((item,i) => [item,i]));
  function scores(item, peers, matrix = raw) {
    const row = matrix[index.get(item)];
    return [...peers].filter(peer => peer !== item).map(peer => row[index.get(peer)]).sort((a,b) => b-a);
  }
  function group(members) {
    const terms = [...counts(members)].filter(([term,count]) =>
      count >= Math.max(2,Math.ceil(members.size*.25)) && count >= .5*postings.get(term).size)
      .sort(([a,n],[b,m]) => m-n || a.localeCompare(b)).map(([term]) => term);
    return {items: members, key: JSON.stringify([...members].map(n => n.note.id).sort()), terms};
  }
  function smallGroup() {
    if (!raw || items.length !== 3 || items.some(item => scores(item,items)[1] < .84)) return null;
    const candidate = group(new Set(items));
    return candidate.terms.length ? candidate : null;
  }

  // Notes about one subproject may use their own terms. Preserve them when a
  // shared purpose connects that subproject to the main topic through a peer.
  function alignWithTopic(members, topic, frequency) {
    if (members.size < 7 || !(frequency.get(topic) >= members.size*.68)) return;
    const anchored = [...postings.get(topic)], vocabulary = counts(anchored);
    const peripheral = [...members].filter(item => !item.terms.has(topic));
    const secondary = term => term !== topic && vocabulary.get(term) >= Math.max(2, anchored.length*.34);
    const weak = peripheral.filter(item => {
      const terms = [...item.terms].filter(t => !incidental.has(t));
      if (terms.some(secondary)) return false;
      const distantPeers = anchored.filter(peer => !terms.some(term => peer.terms.has(term)));
      return scores(item,distantPeers)[0] < .84 || peripheral.some(peer =>
        peer !== item && terms.some(term => peer.terms.has(term) && !vocabulary.has(term)));
    });
    const linked = new Set();
    if (weak.length) for (const [term,count] of frequency) {
      if (count < 3 || count > members.size/2) continue;
      const slice = [...members].filter(item => item.terms.has(term));
      const bridges = slice.filter(item => item.terms.has(topic)).length;
      if (bridges && bridges*2 < slice.length && slice.some(item => weak.includes(item)) &&
          narrowerPurpose(slice,[...members].filter(item => !item.terms.has(term)))) {
        for (const member of slice) linked.add(member);
      }
    }
    for (const item of weak) if (!linked.has(item)) members.delete(item);
    for (const item of anchored) if (!members.has(item) && scores(item,anchored)[1] >= .834) members.add(item);
  }

  // A small, tight group can have multiple unrelated neighbours, each sharing
  // a different word with it. Compare all neighbours against the same core.
  function agreedCore(members) {
    if (members.size < 4 || members.size > 6 || items.length < 8) return members;
    const terms = [...counts(members)].filter(([,n]) => n >= 3).map(([term]) => term);
    for (let i=0;i<terms.length;i++) for (const other of terms.slice(i+1)) {
      const core = [...members].filter(item => item.terms.has(terms[i]) && item.terms.has(other));
      if (core.length < 3 || core.length === members.size || core.length < members.size*.6) continue;
      const extra = [...members].filter(item => !core.includes(item));
      const floor = Math.min(...core.map(item => scores(item,core)[1]));
      if (floor >= .845 && extra.every(item => scores(item,core)[1] < floor-.024)) members = new Set(core);
    }
    return members;
  }

  // A shared activity can appear as a verb in one note and its result in
  // another (e.g. "close" / "closure"). Retain this corroboration when a
  // specialised topic otherwise supplies just one recurring subject term.
  const activityForms = new WeakMap();
  function hasRelatedActivity(item, peers) {
    function forms(note) {
      if (!activityForms.has(note)) {
        const entries = new Map();
        const words = (note.note.title + " " + note.note.body).toLowerCase().match(/[a-z]{4,}/g) || [];
        for (const word of words) {
          const root = word.replace(/(?:ures?|ions?|ments?|ing|ed|e)$/u, "");
          if (root.length >= 4) entries.set(root, word);
        }
        activityForms.set(note, entries);
      }
      return activityForms.get(note);
    }
    const mine = forms(item);
    return peers.some(peer => [...forms(peer)].some(([stem,word]) =>
      mine.has(stem) && mine.get(stem) !== word && (/(?:ure|ion|ment)s?$/u.test(word) || /(?:ure|ion|ment)s?$/u.test(mine.get(stem)))));
  }

  function removeIncidental(members, topic) {
    if (members.size < 4) return;
    const frequency = counts(members), narrow = members.size <= 6, remove = [];
    const outside = items.filter(n => !members.has(n));
    const neighbours = new Map([...members].map(item => [item,[...members].filter(n => n !== item)
      .sort((a,b) => raw[index.get(item)][index.get(b)] - raw[index.get(item)][index.get(a)])]));
    for (const item of members) {
      const peers = neighbours.get(item), words = [...item.terms].filter(t => frequency.get(t) > 1);
      const repeated = words.filter(t => frequency.get(t) > 2);
      if (words.length > 2 || repeated.length > 1) continue;
      // A secondary subject attested only by members adds context even if it
      // appears in just one peer. This matters in small, varied projects.
      const specific = words.some(t => t !== topic && frequency.get(t) === postings.get(t).size);
      if (repeated.includes(topic) && (specific || hasRelatedActivity(item,peers))) continue;
      const runnerUp = raw[index.get(item)][index.get(peers[1])];
      const peerScores = peers.map(peer => {
        const nearest = neighbours.get(peer);
        return raw[index.get(peer)][index.get(nearest[nearest[0] === item ? 1 : 0])];
      }).sort((a,b) => a-b);
      const gap = peerScores[Math.floor(peers.length/2)] - runnerUp;
      const alternate = scores(item,peers,context)[1] < (scores(item,outside,context)[0] || 0);
      const lacksCoreTerm = [...frequency].some(([t,n]) => n === peers.length && !item.terms.has(t));
      const secondaryIsAmbiguous = item.terms.has(topic) && frequency.get(topic) >= members.size*.9 &&
        words.length === 2 && words.some(t => frequency.get(t)-1 < (postings.get(t).size-1)*.6);
      if (narrow ? runnerUp < .85 && gap > .023 && (alternate || !repeated.length) :
        (lacksCoreTerm || secondaryIsAmbiguous) && alternate && gap > .022 && runnerUp < .855) remove.push(item);
    }
    if (members.size-remove.length >= 3) for (const item of remove) members.delete(item);
  }

  function addRelated(members, original) {
    if (members.size > 7) return;
    for (let pass=0;pass<2;pass++) {
      const before = members.size;
      for (const item of items) {
        if (members.has(item) || original.items.has(item)) continue;
        const terms = counts(members);
        const common = [...terms].filter(([,count]) => count === members.size);
        if (common.length >= 2 && !common.some(([term]) => item.terms.has(term))) continue;
        const shared = [...item.terms].filter(t => terms.has(t));
        if (!shared.length) continue;
        const outside = items.filter(n => !members.has(n));
        const inside = scores(item,members), alternative = scores(item,outside)[0] || 0;
        const contextMargin = scores(item,members,context)[0] - (scores(item,outside,context)[0] || 0);
        if (inside[0] >= .835 && inside[1] >= .815 && inside[0]-alternative >= (shared.length >= 2 ? .008 : .018) &&
            inside[1] > alternative+.007 && (contextMargin > .008 || shared.length >= 2 && shared.some(t => terms.get(t) >= 2))) members.add(item);
      }
      if (members.size === before) break;
    }
  }

  function refine(original) {
    if (!raw || !context || original.items.size < 3) return original;
    let members = new Set(original.items);
    const topic = original.terms.find(t => !incidental.has(t));
    alignWithTopic(members,topic,counts(members));
    members = agreedCore(members);
    removeIncidental(members,topic);
    addRelated(members,original);
    if (members.size === original.items.size && [...members].every(item => original.items.has(item))) return original;
    const reviewed = group(members);
    return reviewed.terms.length ? reviewed : original;
  }
  return {smallGroup,refine};
}
