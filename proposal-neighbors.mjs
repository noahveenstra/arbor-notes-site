// Average linkage prevents a single note that mentions two subjects from
// joining their clusters. Similarity alone cannot name or approve a group.
export function semanticGroups(items, similarities, postings) {
  if (!similarities) return [];
  const n = items.length;
  const distances = Array.from({length:2*n},()=>new Float64Array(2*n));
  similarities.forEach((row, i) => distances[i].set(row));
  const baseline = items.map((_,i)=>{
    const sorted = [...distances[i].slice(0,n)].filter((_,j)=>j !== i).sort((a,b)=>a-b);
    return Math.min(.78,sorted[Math.floor(sorted.length*.22)]);
  });
  const active = new Map(items.map((_,i)=>[i,[i]])), groups = [];
  let next = n;
  while (active.size > 1) {
    let first, second, best = -Infinity;
    for (const i of active.keys()) for (const j of active.keys()) {
      if (j<i && distances[i][j]>best) { best = distances[i][j]; first=i; second=j; }
    }
    if (best < .815) break;
    const a = active.get(first), b = active.get(second), union = [...a,...b];
    active.delete(first); active.delete(second);
    for (const j of active.keys()) {
      distances[j][next] = distances[next][j] = (a.length*distances[first][j]+b.length*distances[second][j])/union.length;
    }
    active.set(next++,union);
    if (union.length < 3) continue;
    const counts = new Map();
    for (const i of union) for (const term of items[i].terms) counts.set(term,(counts.get(term)||0)+1);
    // Leave the candidate out of its own evidence. One incidental word in
    // two notes cannot attach a distractor to an otherwise coherent topic.
    const core = union.filter(i => {
      const peerScores = union.filter(j=>j!==i).map(j=>distances[i][j]).sort((a,b)=>b-a);
      const mean = peerScores.reduce((total,value)=>total+value,0) / peerScores.length;
      const words = [...items[i].terms].filter(t=>counts.get(t)>1 && counts.get(t)/postings.get(t).size>=.55);
      const lexical = words.length>=2 || words.some(t=>counts.get(t)>=3);
      const conceptual = peerScores[1]>=.87 && mean>=baseline[i]+.085;
      return (lexical || conceptual) && peerScores[1]>=.805 && mean>=baseline[i]+.033;
    });
    if (core.length<3 || core.length<union.length*.7) continue;
    // A member may describe one aspect of a diverse topic. Admit it only
    // when two different terms and two different members corroborate it.
    const original = [...core];
    const members = new Set(core);
    for (let pass=0;pass<2;pass++) {
      const joined = [];
      for (const [i,item] of items.entries()) {
        if (members.has(i)) continue;
        const matches = new Set(), neighbours = new Set();
        const values = [...members].map(j=>distances[i][j]).sort((a,b)=>b-a);
        const mean = values.reduce((sum,v)=>sum+v,0)/values.length;
        if (values[1]<.82 || mean<baseline[i]+.045) continue;
        for (const j of members) {
          if (distances[i][j]<.8) continue;
          for (const term of item.terms) {
            if (!items[j].terms.has(term)) continue;
            const others=postings.get(term);
            const support=[...members].filter(k=>others.has(items[k])).length;
            if (support/(others.size-1)<.6) continue;
            matches.add(term); neighbours.add(j);
          }
        }
        if (matches.size>=2 && neighbours.size>=2) joined.push(i);
      }
      if (!joined.length) break;
      for (const i of joined) members.add(i);
    }
    for (const cohort of members.size > original.length ? [original,[...members]] : [original]) {
    const termsByCore = new Map();
    for (const i of cohort) for (const t of items[i].terms) termsByCore.set(t,(termsByCore.get(t)||0)+1);
    const terms = [...termsByCore].filter(([t,c])=>c>=Math.max(2,Math.ceil(cohort.length*.25)) && c/postings.get(t).size>=.55)
      .sort(([t,a],[s,b])=>b-a || postings.get(t).size-postings.get(s).size || t.localeCompare(s)).map(([t])=>t);
    if (!terms.length) continue;
    groups.push({items:new Set(cohort.map(i=>items[i])),terms,key:JSON.stringify(cohort.map(i=>items[i].note.id).sort()),affinity:cohort.length === original.length ? best : Math.min(best,.82)});
    }
  }
  return groups;
}
