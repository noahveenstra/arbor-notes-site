import {signIn,signOut} from "./auth.mjs";
const base="https://arbor-beta-sync.noahveenstra.workers.dev";
const params=new URLSearchParams(location.search);
const valid=s=>typeof s==="string" && /^[a-zA-Z0-9_-]{43}$/.test(s);
const state=params.get("state"), challenge=params.get("challenge");
const invite=document.querySelector("#invite"), button=document.querySelector("#continue"), status=document.querySelector("#status");
history.replaceState(null,"",location.pathname);
if(window.top===window && location.origin==="https://notes.usearbor.app" && valid(challenge) && valid(state) &&
   params.getAll("state").length===1 && params.getAll("challenge").length===1) {
  invite.disabled=button.disabled=false;
  status.textContent="";
  invite.oninput=()=>{button.textContent=invite.value.trim()?"Create a passkey":"Use my passkey";};
  button.onclick=async()=>{
    if(button.disabled)return;
    const enrollment=invite.value.trim();
    if(enrollment && !/^[a-zA-Z0-9_-]{32,128}$/.test(enrollment)){
      status.textContent="Check the enrollment code and try again.";return;
    }
    button.disabled=invite.disabled=true;
    let session,code;
    const timeout=AbortSignal.timeout(180000);
    try {
      status.textContent="Confirm the passkey on your device.";
      session=await signIn({base,method:"passkey",invite:enrollment,signal:timeout});
      invite.value="";
      const response=await fetch(base+"/auth/device/authorize",{
        method:"POST",cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",
        headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.token},
        body:JSON.stringify({state,challenge}),signal:timeout
      });
      if(response.ok) code=(await response.json()).code;
    } catch { /* No account, verifier or provider error details in this page. */ }
    finally {if(session) await signOut({base,token:session.token,signal:AbortSignal.timeout(5000)}).catch(()=>{});}
    if(!valid(code)){
      button.disabled=invite.disabled=false;
      status.textContent=session?"Return to Arbor and sign in again using your new passkey.":"Sign-in didn’t finish. Check your passkey or enrollment code.";
      return;
    }
    status.textContent="Returning to Arbor…";
    location.replace("arbortransfer://callback?"+new URLSearchParams({state,code}));
  };
}
