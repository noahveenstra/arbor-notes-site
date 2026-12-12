import {signIn,signOut} from "./auth.mjs";
import {openReplica} from "./replica.mjs";
import {createDatabase} from "./database.mjs";
import {makeRecoveryKey,createEmptyLibrary} from "./client.mjs";

const base="https://arbor-beta-sync.noahveenstra.workers.dev";

function node(name, text) {
  const element=document.createElement(name);
  if(text) element.textContent=text;
  return element;
}

function field(labelText) {
  const label=node("label",labelText);
  const input=node("input");
  input.type="password";
  input.autocomplete="off";
  input.spellcheck=false;
  input.autocapitalize="off";
  label.append(input);
  return {label,input};
}

function describeAccount() {
  const settings=document.getElementById("settings-privacy");
  if(!settings) return;
  for(const p of settings.querySelectorAll("p")) p.remove();
  for(const text of [
    "Your Arbor account syncs through a hosted service. Importing from iCloud copies your private library. Your originals stay in iCloud, and later edits do not sync between the two.",
    "Your browser encrypts private notes, attachments and library metadata before upload. Arbor and its hosting provider can see account identifiers, object sizes, access times and network information. Anyone with your recovery key and the encrypted data can read it. This browser can retain readable drafts and caches.",
    "You need your passkey and recovery key to open this library. Store the key outside Arbor. Support cannot replace it. Your iCloud protection settings do not apply here.",
    "Shared copies use separate keys. Give an invitation only to the intended person. Anyone with the link and an Arbor account may be able to claim it first. Removing access cannot recall an earlier copy.",
    "Search, filing and transcription run on this device. Arbor never sends note content to remote AI. Encrypted backups are retained for at least seven days. Archived notes and historical versions may remain in encrypted storage."
  ]) settings.append(node("p",text));
  for(const s of document.querySelectorAll("#settings-modal .settings-description, #settings-modal small[data-setting-help], #settings-display-name-note")){
    if(!s.childElementCount) s.textContent=s.textContent.replaceAll("your Apple Account","your Arbor Cloud account").replaceAll("iCloud","Arbor Cloud");
  }
}

export function unlockWorkspace({onChange,onError}) {
  describeAccount();
  const css=node("link");
  css.rel="stylesheet";css.href=new URL("./workspace.css",import.meta.url).href;
  document.head.append(css);
  const dialog=node("dialog");
  dialog.id="cloud-library";
  dialog.setAttribute("aria-labelledby","cloud-library-label");
  const title=node("h2",window.arborPendingCloudShare?"Open a shared note":"One place for every draft.");
  title.id="cloud-library-label";
  title.tabIndex=-1;
  title.autofocus=true;
  const intro="Capture a thought, speak a note or pick up an earlier draft. Find it again with whatever you remember.";
  const warning=node("p",intro);
  const legacy=node("p","This iCloud sharing link can’t open here. Ask the owner for a new Arbor invitation.");
  legacy.hidden=!window.arborLegacyShare;
  const invite=field("Beta enrollment code");
  const generated=node("code");
  const {label,input:key}=field("Recovery key");
  const login=node("button","Unlock with a passkey");
  login.className="primary";
  const toggle=node("button","Start an empty library");
  const beginImport=node("button","Import from iCloud");
  const connect=node("button","Connect to iCloud");
  connect.className="primary";
  const cancel=node("button","Back");
  connect.hidden=cancel.hidden=true;
  const status=node("p");
  status.setAttribute("role","status");
  invite.label.hidden=generated.hidden=true;
  toggle.onclick=()=>{
    const create=generated.hidden;
    invite.label.hidden=generated.hidden=!create;
    beginImport.hidden=create;
    key.value=invite.input.value="";
    label.firstChild.textContent=create?"Re-enter your saved recovery key":"Recovery key";
    generated.textContent=create?makeRecoveryKey():"";
    title.textContent=create?"Start an empty library":"One place for every draft.";
    warning.textContent=create?"For new accounts only. To bring over your existing library, go back and choose Import from iCloud instead. Save this key outside Arbor. Without it you can lose access permanently.":intro;
    login.textContent=create?"Create with a passkey":"Unlock with a passkey";
    toggle.textContent=create?"Use my existing library":"Start an empty library";
    status.textContent="";
  };
  let importing, importFromICloud, verified=false;
  function importMode(active, message="") {
    title.textContent=active?"Import from iCloud":window.arborPendingCloudShare?"Open a shared note":"One place for every draft.";
    warning.textContent=active
      ? "Sign in to Apple in a separate window to read your private library. Arbor won’t edit your iCloud originals. Shared notes and unsynced drafts stay behind. You’ll choose an Arbor account and confirm before anything is copied."
      : intro;
    label.hidden=login.hidden=toggle.hidden=beginImport.hidden=active;
    connect.hidden=cancel.hidden=!active;
    connect.disabled=false;
    key.value="";
    status.textContent=message;
  }
  function finishImport() {
    const pending=importing;
    importing=null;
    pending?.abort();
    importMode(false,verified?"Import verified. Open your Arbor account with the key you saved.":"");
    verified=false;
    key.focus();
  }
  beginImport.onclick=async()=>{
    importMode(true);
    connect.disabled=true;
    // Resolve the local module first so opening the Apple window stays
    // synchronous with the user's second click, including in Safari.
    try {
      ({importFromICloud}=await import("./icloud-import.mjs"));
      if (!connect.hidden) {
        connect.disabled=false;
        connect.focus();
      }
    } catch {
      if (!connect.hidden) status.textContent="Couldn’t load the importer. Go back and try again.";
    }
  };
  cancel.onclick=finishImport;
  connect.onclick=async()=>{
    if(importing) return;
    const lifetime=importing=new AbortController();
    connect.disabled=true;
    status.textContent="Finish signing in with Apple in the new window.";
    try {
      await importFromICloud({signal:lifetime.signal,onClose:finishImport,onVerified:()=>{verified=true;}});
    } catch(error) {
      if(lifetime.signal.aborted) return;
      importing=null;
      lifetime.abort();
      connect.disabled=false;
      status.textContent=error.code==="SHELL"?"This browser needs Arbor’s installed app shell to receive Apple sign-in safely. Allow site storage and reload.":
        "Couldn’t connect to iCloud. Allow pop-ups and check your connection, then try again.";
    }
  };
  window.addEventListener("pagehide",()=>{ if(importing) finishImport(); });
  const mark=node("span");
  mark.className="account-mark";
  mark.setAttribute("aria-hidden","true");
  const privacy=node("small","Use a trusted browser. It can keep readable drafts and cached notes.");
  dialog.append(mark,title,warning,legacy,invite.label,generated,label,login,beginImport,toggle,connect,cancel,status,privacy);
  document.body.append(dialog);
  dialog.addEventListener("cancel",event=>event.preventDefault());
  dialog.addEventListener("keydown",event=>event.stopPropagation());
  dialog.showModal();
  return new Promise(resolve=>{
    login.onclick=async()=>{
      if(login.disabled) return;
      const recoveryKey=key.value.trim();
      const create=!generated.hidden;
      const inviteCode=invite.input.value.trim();
      if(create && (!/^[a-zA-Z0-9_-]{32,128}$/.test(inviteCode) || recoveryKey.replace(/[\s-]/g,"").toLowerCase()!==generated.textContent.replaceAll("-",""))){
        status.textContent="Enter your beta enrollment code and the exact recovery key you saved."; return;
      }
      if(!/^[a-f0-9]{64}$/i.test(recoveryKey.replace(/[\s-]/g,""))){
        status.textContent="Enter the recovery key you saved for this account."; return;
      }
      key.value="";
      login.disabled=toggle.disabled=beginImport.disabled=true;
      const lifetime=new AbortController();
      let account,replica,database;
      const close=async()=>{
        lifetime.abort();
        database?.close();
        replica?.close();
        if(account) await signOut({base,token:account.token,signal:AbortSignal.timeout(5000)}).catch(()=>{});
      };
      try {
        status.textContent="Checking your passkey…";
        const signal=lifetime.signal;
        if(create && localStorage.getItem("arbor.web.account-id")) throw Object.assign(new Error(),{code:"PROFILE"});
        account=await signIn({base,method:"passkey",signal,invite:create?inviteCode:undefined});
        const userRecordName="cloudflare-"+account.uid;
        const previous=localStorage.getItem("arbor.web.account-id");
        if(previous && previous!==userRecordName) {
          throw Object.assign(new Error(),{code:"PROFILE"});
        }
        status.textContent="Verifying your encrypted library…";
        const session={base,...account,signal,current:()=>!signal.aborted};
        if(create) await createEmptyLibrary({...session,recoveryKey,create});
        replica=await openReplica({...session,recoveryKey,onChange,onError});
        database=createDatabase(replica);
        invite.input.value=generated.textContent="";
        dialog.close();
        dialog.remove();
        resolve({session,database,userRecordName,sourceOwner:replica.owner,refresh:replica.refresh,close});
      } catch(error){
        await close();
        login.disabled=toggle.disabled=beginImport.disabled=false;
        status.textContent=error.code==="PROFILE" ? "This browser already has a different Arbor library. Open it and sign out, or use a separate browser profile." :
          error.code==="NO_COPY" ? "This account has no verified transfer." :
          "Couldn’t open this library. Check your passkey, recovery key and connection.";
      }
    };
  });
}
