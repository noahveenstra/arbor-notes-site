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
    "Arbor Cloud keeps a separate library on Cloudflare. Editing here does not change your original iCloud library. Leave the original intact until you have compared the two.",
    "Your browser encrypts private notes, attachments and library metadata before upload. Cloudflare handles account identifiers, object sizes, access times and network information. This browser can retain readable drafts and caches.",
    "This beta uses a passkey and a separate recovery key. You need both to reopen this library. Keep your key outside Arbor. Support cannot replace it. This is not Advanced Data Security enrollment.",
    "Shared copies use separate keys. Give an invitation only to the intended person. Anyone with the link and a beta account may be able to claim it first. Removing access cannot recall an earlier copy.",
    "There is no assistant access. Backups are held for at least seven days. Archived notes and historical versions may remain in encrypted storage."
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
  const title=node("h2",window.arborPendingCloudShare?"Open a shared note":"Open Arbor Cloud");
  title.id="cloud-library-label";
  const warning=node("p","Use your passkey and the recovery key you saved. Changes here stay separate from iCloud. This browser can keep readable drafts and cached notes.");
  const invite=field("Beta enrollment code");
  const generated=node("code");
  const {label,input:key}=field("Transfer recovery key");
  const login=node("button","Unlock with a passkey");
  login.className="primary";
  const toggle=node("button","Start an empty library");
  const back=node("a","Return to iCloud");
  back.href="./";
  const status=node("p");
  status.setAttribute("role","status");
  invite.label.hidden=generated.hidden=true;
  toggle.onclick=()=>{
    const create=generated.hidden;
    invite.label.hidden=generated.hidden=!create;
    key.value=invite.input.value="";
    label.firstChild.textContent=create?"Re-enter your saved recovery key":"Transfer recovery key";
    generated.textContent=create?makeRecoveryKey():"";
    title.textContent=create?"Start an empty library":"Open Arbor Cloud";
    warning.textContent=create?"For new beta accounts only. To bring over existing notes, use Transfer on your iPhone instead. Save this recovery key outside Arbor first. Without it you can lose access permanently.":"Enter the recovery key from your transfer. Your iCloud library stays separate.";
    login.textContent=create?"Create with a passkey":"Unlock with a passkey";
    toggle.textContent=create?"Use my existing library":"Start an empty library";
    status.textContent="";
  };
  dialog.append(node("small","Arbor Cloud · Beta"),title,warning,invite.label,generated,label,login,toggle,status,back);
  document.body.append(dialog);
  dialog.addEventListener("cancel",event=>event.preventDefault());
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
        status.textContent="Enter the recovery key saved during transfer."; return;
      }
      key.value="";
      login.disabled=toggle.disabled=true;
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
        login.disabled=toggle.disabled=false;
        status.textContent=error.code==="PROFILE" ? "Use a fresh browser profile. Another library is saved here." :
          error.code==="NO_COPY" ? "This account has no verified transfer." :
          "Couldn’t open this library. Check your passkey, recovery key and connection.";
      }
    };
  });
}
