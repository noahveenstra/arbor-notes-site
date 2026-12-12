import { filingSnapshot } from "./filing-snapshot.mjs";
import {folderProfiles} from "./filing-profiles.mjs";
import { proposalFingerprint, wasDismissed } from "./folder-proposals.mjs";
import { prepareProposal, commitProposal, undoProposal } from "./proposal-operations.mjs";
import { cloudKitRetryDelay } from "./cloudkit-encrypted-web-services.mjs";

function el(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}
function action(label, fn) {
  const node = el("button",label);
  node.type = "button"; node.onclick = fn;
  return node;
}
export function proposalReview({ host, contextFor, enabled, owner, viewing, canScan = () => true }) {
  let generation = 0, last, timer, cancelDetection, busy = false;
  function detect(library, profiles) {
    const worker = new Worker(new URL("./folder-proposal-worker.mjs",import.meta.url),{type:"module"});
    return new Promise((resolve,reject) => {
      const end = () => { worker.terminate(); cancelDetection = null; };
      cancelDetection = () => { end(); resolve([]); };
      worker.onerror = () => { end(); reject(Error("Folder suggestions could not be evaluated.")); };
      worker.onmessage = ({data}) => { end(); resolve(data); };
      const sources = new Map([...library.sources].filter(([,s])=>!s.folderId).map(([id,{projection}])=>
        [id,{projection:{...projection,body:projection.body.slice(0,12000),title:projection.title.slice(0,12000)},folderId:""}]));
      const examples = library.evidence.map(e=>({...e,text:e.text.slice(0,4000),title:e.title.slice(0,4000)}));
      const folders = library.folders.map(({id,path,name,accountId})=>({id,path,name,accountId}));
      worker.postMessage({snapshot:library.snapshot, sources, folders, evidence:examples, profiles:[...profiles.folders.values()]});
    });
  }
  const key = (account, kind) => "arbor.web.folder-proposal.v1." + encodeURIComponent(account) + "." + kind;
  function dismissals(account) {
    const prefix = key(account,"ignore.");
    return Object.keys(localStorage).filter(k=>k.startsWith(prefix)).map(k=>JSON.parse(localStorage.getItem(k)));
  }
  function persist(op) {
    if (owner() !== op.account) throw Error("Account changed.");
    localStorage.setItem(key(op.account,"operation"),JSON.stringify(op));
  }
  function reset() {
    ++generation; clearTimeout(timer); cancelDetection?.(); last = undefined;
    host.replaceChildren(); host.hidden = true;
  }
  function show(signature, force = false) {
    if (!viewing() || !owner()) { reset(); return; }
    if (busy) {
      if (!enabled()) ++generation;
      return;
    }
    if (!force && signature === last) return;
    last = signature;
    cancelDetection?.();
    clearTimeout(timer);
    const account = owner(), version = ++generation;
    const visible = () => viewing() && owner() === account && generation === version;
    const allowed = () => visible() && enabled();
    const scanAllowed = () => allowed() && canScan();
    host.replaceChildren(); host.hidden = true;
    async function run(op, undo = false) {
      if (busy || !visible() || !undo && !allowed()) return;
      busy = true;
      const notice = el("p",undo ? "Restoring placements…" : "Filing selected notes…");
      host.replaceChildren(notice); host.hidden = false;
      let message;
      try {
        await navigator.locks.request(key(account,"commit"),async () => {
          const c = await contextFor();
          if (!c?.current() || !visible()) throw Error("Reconnect to review current placements.");
          const prior = JSON.parse(localStorage.getItem(key(account,"operation")));
          if (op.tree) {
            if (!allowed() || prior && !prior.finished) throw Error("Finish the previous review first.");
            op = await prepareProposal(c,op,op.selection,allowed);
            if (!allowed()) return;
            persist(op);
          } else {
            if (prior?.id !== op.id) throw Error("The review changed in another tab.");
            op = prior;
          }
          const result = undo ? await undoProposal(c,op,persist) : await commitProposal(c,op,persist,allowed);
          op.finished = undo ? result.moved === 0 : result.moved === result.selected;
          persist(op);
          message = undo ? result.moved + " placements remain to verify or restore. Created folders were kept." +
            (result.superseded ? " Preserved " + result.superseded + " later placements." : "") :
            result.moved + " of " + result.selected + " selected notes filed.";
          if (undo && !result.moved) localStorage.removeItem(key(account,"operation"));
        });
      } catch (error) { message = error.message || "Couldn’t finish. Review the current placements."; }
      finally {
        busy = false;
        show("",true);
        if (viewing() && owner() === account && message) { host.prepend(el("p",message)); host.hidden = false; }
      }
    }
    function card(tree, library, titleFor) {
      const article = el("section");
      article.className = "folder-proposal-card";
      article.append(el("strong","Suggested folder"));
      const names = [], checks = [];
      for (const [i,node] of [tree,...tree.children].entries()) {
        const name = el("input"); name.value = node.name;
        name.setAttribute("aria-label",i ? "Subfolder name" : "Folder name");
        names.push(name);
        const path = el("strong");
        const directChecks = [];
        const updatePath = () => path.textContent = names.slice(0,i+1).map(input=>input.value).join(" / ") + " · " + directChecks.filter(input=>input.checked).length + " selected";
        names.slice(0,i+1).forEach(input=>input.addEventListener("input",updatePath)); updatePath();
        article.append(name,path,el("small",node.reason));
        for (const member of node.members) {
          const label = el("label"), checkbox = el("input");
          checkbox.type = "checkbox"; checkbox.checked = true;
          directChecks.push(checkbox); checkbox.addEventListener("change",updatePath);
          checks.push({checkbox,id:member.id}); label.append(checkbox,titleFor?.(member.id) || member.title); article.append(label);
        }
        updatePath();
      }
      article.append(action("Create Folder",()=>run({tree,library,selection:{ names:names.map(n=>n.value),ids:new Set(checks.filter(c=>c.checkbox.checked).map(c=>c.id)) }})),
        action("Ignore",()=> {
          if (!allowed()) return;
          try {
            localStorage.setItem(key(account,"ignore." + crypto.randomUUID()),JSON.stringify(proposalFingerprint(tree)));
            article.remove();
          } catch { article.append(el("p","Couldn’t remember this dismissal in this browser.")); }
        }));
      host.append(article); host.hidden = false;
    }
    timer = setTimeout(async () => {
      try {
        if (!visible()) return;
        const op = JSON.parse(localStorage.getItem(key(account,"operation")));
        if (op) {
          const panel = el("section");
          const moved = op.members.filter(m=>m.saved && !m.undone && !m.superseded).length;
          panel.append(el("p",moved + " of " + op.members.length + " selected notes filed."));
          const uncertain = op.members.filter(m=>m.uncertain && !m.saved).length;
          if (uncertain) panel.append(el("p",uncertain + " already in the reviewed folder. Move ownership could not be verified."));
          if (moved) panel.append(action("Undo filing",()=>run(op,true)));
          if (!op.finished && allowed()) panel.append(action("Retry approved filing",()=>run(op)));
          panel.append(action("Done",async () => {
            await navigator.locks.request(key(account,"commit"),() => {
            const saved = JSON.parse(localStorage.getItem(key(account,"operation")));
            if (visible() && saved?.id === op.id) { localStorage.removeItem(key(account,"operation")); show("",true); }
            });
          }));
          host.append(panel); host.hidden = false;
          return;
        }
        if (!scanAllowed()) return;
        const c = await contextFor();
        if (!c?.current() || !scanAllowed()) return;
        const localSnapshot = c.localFilingSnapshot ? await c.localFilingSnapshot() : null;
        if (c.localFilingSnapshot && !localSnapshot || !c.current() || !scanAllowed()) return;
        const read = () => filingSnapshot({...c,localSnapshot,includeUnfiled:true,current:()=>scanAllowed() && c.current()});
        let library;
        try { library = await read(); }
        catch (error) {
          if (error.code !== "FILING_SNAPSHOT_CHANGED" || !scanAllowed() || !c.current()) throw error;
          library = await read();
        }

        if (!scanAllowed()) return;
        const approvals = await c.markers.read(library.evidence);
        const profiles = await c.learnedProfiles?.(library,approvals,[]) ??
          folderProfiles(library,approvals,c.profileCache);
        if (!scanAllowed()) return;
        const proposals = await detect(library,profiles);
        const ignored = dismissals(account);
        if (scanAllowed()) for (const tree of proposals) if (!wasDismissed(tree,ignored)) card(tree,library,c.titleFor);
      } catch (error) {
        if (!scanAllowed()) return;
        const delay = cloudKitRetryDelay(error);
        if (delay !== null) {
          timer = setTimeout(() => { if (scanAllowed()) show(signature,true); }, Math.min(2 ** 31 - 1, delay));
          return;
        }
        host.append(el("p","Folder suggestions couldn’t be checked."),action("Retry",()=>show(signature,true)));
        host.hidden = false;
      }
    },350);
  }
  return {show,reset};
}
