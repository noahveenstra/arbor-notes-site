import { stagePreview } from "./preview.mjs";
import {describeInventory,inspectSource} from "./inventory.mjs";
import { authOptions, signIn, signOut } from "./auth.mjs";
import { makeRecoveryKey, restoreLibrary, transferLibrary } from "./client.mjs";

const base = "https://arbor-beta-sync.noahveenstra.workers.dev";
const stages = {
  reading: "Reading iCloud", uploading: "Copying encrypted data", verifying: "Checking the saved copy",
  checking: "Checking for changes", complete: "Finishing",
};
const messages = {
  unavailable: "That sign-in option isn’t available here.",
  denied: "Check your sign-in method and invitation. Returning users can leave the invitation blank.",
  cancelled: "Sign-in canceled. If you chose Apple, allow pop-ups and try again.",
  limited: "Too many attempts. Wait a few minutes and try again.",
  network: "Couldn’t connect to Arbor Cloud. Check your connection and retry.",
  MISSING_ORIGINAL: "A file is missing from iCloud. Sync it from the device that has the original, then retry.",
  HISTORY_INCOMPLETE: "Arbor couldn’t verify saved versions. Keep your iCloud originals and check again.",
  NO_COPY: "No saved copy was found for this account.",
  EMPTY: "No private records were found to transfer. Check your iCloud account.",
  NEW_KEY_REQUIRED: "Choose Create a new key to start your first transfer.",
  RECOVERY_KEY: "Use the original recovery key for this Arbor Cloud account.",
  SOURCE_CHANGED: "Your iCloud library changed. Wait for all devices to finish syncing and retry.",
  CONFLICT: "Another transfer changed the copy. Check the saved copy before retrying.",
  WRONG_LIBRARY: "This Arbor Cloud account belongs to a different library. Use the matching account.",
  SESSION: "Your session expired. Sign in again to continue.",
  TOO_LARGE: "This library exceeds the beta transfer limit.",
  INTEGRITY: "Arbor couldn’t verify the saved copy. Keep your iCloud originals and retry.",
};

function failureMessage(error, fallback) {
  if (error?.code !== "HISTORY_INCOMPLETE") return messages[error?.code] || fallback;
  const reason = {
    lookup: "iCloud couldn’t confirm the saved versions. Reconnect to iCloud and check again.",
    manifest: "iCloud returned version data without its index. Keep the original device and its local data.",
    part: "A required part of a saved version is still missing after a second read. Keep the original device and its local data.",
    digest: "The saved versions still don’t match their checksum. Pause edits on other devices and check again.",
    format: "Arbor doesn’t recognize one of the saved history formats. Keep your originals.",
    decode: "Arbor couldn’t read the contents of a saved version. Keep your originals.",
    attachments: "A saved version’s file list could not be verified. Keep the original files.",
    browser: "This browser can’t open compressed versions. Try a current browser.",
    changed: "The history changed during the check. Pause edits on other devices and check again.",
    deletion: "iCloud couldn’t confirm a permanent deletion. Stop edits on other devices and check again."
  }[error.reason];
  return (reason || messages.HISTORY_INCOMPLETE) + " Your iCloud notes haven’t been changed.";
}

function showHistory(body, history) {
  if (!history) return;
  if (history.rechecked) body.append(element("p",
    "Arbor rechecked saved versions directly with iCloud. Only pieces in the verified version index are included."));
  if (history.retired) body.append(element("p",
    "Old versions of permanently deleted notes were left in iCloud. No deleted text was imported."));
}

function element(tag, text = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function button(label, click, primary = false) {
  const node = element("button", label, primary ? "primary" : "");
  node.type = "button";
  node.addEventListener("click", click);
  return node;
}

function field(parent, label, type = "password") {
  const wrapper = element("label", label);
  const input = element("input");
  input.type = type;
  input.autocomplete = "off";
  input.spellcheck = false;
  input.autocapitalize = "off";
  wrapper.append(input);
  parent.append(wrapper);
  return input;
}

function normalize(key) {
  return key.replace(/[\s-]/g, "").toLowerCase();
}

function receipt({ items, bytes }) {
  return items.toLocaleString() + " parts · " + bytes.toLocaleString() + " bytes";
}

export function installTransfer({ current, verified, verifiedCopy, blocker, sourceName, ownerRecordName, client, onDismiss }) {
  const styles = element("link");
  styles.rel = "stylesheet";
  styles.href = new URL("./dialog.css", import.meta.url).href;
  document.head.append(styles);
  const prompt = button("Transfer library…", open);
  prompt.id = "cloud-transfer-prompt";
  prompt.hidden = verified;
  prompt.setAttribute("aria-haspopup", "dialog");
  if (!onDismiss) document.querySelector("#sidebar .sidebar-bottom").before(prompt);
  const settings = element("div", "", "settings-setting-row");
  settings.dataset.settingLabel = "Arbor Cloud beta";
  const copy = element("div", "Arbor Cloud beta", "settings-setting-copy");
  copy.append(element("small", "Copy your private iCloud library or check a saved copy. Your originals stay in place."));
  const actions = element("div", "", "settings-actions");
  const review = button("Review transfer…", open);
  review.setAttribute("aria-haspopup", "dialog");
  actions.append(review);
  settings.append(copy, actions);
  if (!onDismiss) document.querySelector("#settings-connection-line").closest(".settings-setting-row").after(settings);

  const dialog = element("dialog");
  dialog.id = "cloud-transfer";
  dialog.setAttribute("aria-labelledby", "cloud-transfer-title");
  const title = element("h2");
  title.id = "cloud-transfer-title";
  title.tabIndex = -1;
  const body = element("div");
  const status = element("p");
  status.setAttribute("role", "status");
  const close = button("Not now", () => dialog.close());
  dialog.append(element("small", "Arbor Cloud · Beta"), title, body, status, close);
  document.body.append(dialog);
  dialog.addEventListener("keydown", event => event.stopPropagation());
  dialog.addEventListener("close", reset);
  window.addEventListener("pagehide", dismiss);
  window.addEventListener("storage", checkOwner);
  let run, session, watch, fromSidebar;

  function checkOwner() {
    if (!current()) dismiss();
  }

  function dismiss() {
    dialog.close();
    reset();
  }

  function revoke(auth) {
    if (auth?.token) void signOut({ base, token: auth.token }).catch(() => {});
  }

  function reset() {
    clearInterval(watch);
    const dismissed = Boolean(run);
    if (run && fromSidebar && current()) document.getElementById("settings-open").focus({ preventScroll: true });
    run?.abort();
    run = null;
    revoke(session);
    session = null;
    body.replaceChildren();
    status.textContent = "";
    if (dismissed) onDismiss?.();
  }

  function page(heading, cancel = "Not now") {
    title.textContent = heading;
    body.replaceChildren();
    status.textContent = "";
    close.textContent = cancel;
    dialog.scrollTop = 0;
    title.focus({ preventScroll: true });
  }

  function open(event) {
    if (run) return;
    fromSidebar = event?.currentTarget === prompt;
    prompt.hidden = true;
    run = new AbortController();
    dialog.showModal();
    if (!current()) {
      page("Reconnect to iCloud", "Close");
      status.textContent = "Reload Arbor and sign in to the account that owns this library.";
      return;
    }
    watch = setInterval(checkOwner, 1000);
    const { signal } = run;
    const active = () => dialog.open && !signal.aborted && current();
    void login(signal, active);
  }

  async function login(signal, active, error) {
    page("Copy your iCloud library");
    body.append(element("p", "Make a one-time copy of private notes, folders, attachments and related records in Arbor. Shared content and unsynced edits are excluded. Your iCloud originals stay in place. Later edits in Arbor won’t sync back to iCloud."));
    const privacy = element("details");
    privacy.append(element("summary", "What leaves this browser"),
      element("p", "Your browser reads your library and encrypts the copy before upload. Arbor and its hosting provider can see account and network information, transfer times, sizes and counts. Anyone with the saved data and your recovery key can read it. Browser caches and drafts remain unencrypted."),
      element("p", "Signing in sends account details to Arbor Cloud. Only Transfer sends library content to Arbor’s hosted storage. Backups remain for at least seven days. Canceling can leave encrypted parts on the server."));
    body.append(privacy);
    const inspect=button("Check iCloud before transfer",async()=>{
      if (!active() || inspect.disabled) return;
      const blocked=blocker();
      if (blocked) { status.textContent=blocked; return; }
      page("Checking iCloud","Cancel");
      body.append(element("p","Reading private records and checking files. Nothing is being uploaded to Arbor Cloud."));
      try {
        const report=await inspectSource({client,ownerRecordName,current:active,signal,
          onProgress:value=>{if(active()) status.textContent=receipt(value);}});
        if(!active()) return;
        page("Private library checked");
        showHistory(body, report.history);
        body.append(element("p",describeInventory(report.counts)),
          element("p",receipt(report)),
          element("p",(report.sharedZones?"Sharing data was detected. ":"")+
            "Shared notes, invitations and device-only changes are outside this check. Keep iCloud while these are reconciled."));
      } catch(error) {
        if(!active()) return;
        page("Check incomplete");
        status.textContent=failureMessage(error, "Couldn’t verify all private records and files. Keep your originals and try again.") +
          " This check didn’t upload anything.";
      }
      body.append(button("Back to transfer",()=>login(signal,active)));
    });
    inspect.disabled=true;
    body.append(inspect);
    status.textContent = "Checking sign-in options…";
    try {
      const options = await authOptions({ base, signal });
      if (!active()) return;
      inspect.disabled=false;
      status.textContent = error || "";
      const invite = field(body, "Invitation code for a new account");
      body.append(element("small", "Returning? Leave this blank and use your original sign-in method. Each method creates a separate account."));
      const providers = element("div", "", "providers");
      body.append(providers);
      const api = globalThis.PublicKeyCredential;
      if (options.passkey && api?.parseCreationOptionsFromJSON && api?.parseRequestOptionsFromJSON && api.prototype.toJSON) {
        const passkey = button("Sign in with a passkey", () => authenticate("passkey"), true);
        invite.oninput = () => { passkey.textContent = invite.value.trim() ? "Create a passkey" : "Sign in with a passkey"; };
        providers.append(passkey);
      }
      if (options.apple) providers.append(button("Sign in with Apple", () => authenticate("apple")));
      if (options.email) providers.append(button("Continue with email", () => {
        page("Sign in with email");
        const email = field(body, "Email address", "email");
        email.required = true;
        body.append(button("Send code", () => {
          if (email.reportValidity()) authenticate("email", email.value.trim());
        }, true));
        email.focus();
      }));
      if (!providers.childElementCount) throw Object.assign(new Error(), { code: "unavailable" });
      if (!options.apple || !options.email) {
        body.append(element("small", [!options.apple && "Apple", !options.email && "Email"].filter(Boolean).join(" and ") + " sign-in unavailable in this beta."));
      }

      async function authenticate(method, email) {
        if (!active()) return;
        const code = invite.value.trim();
        page("Signing in…", "Cancel");
        try {
          const auth = await signIn({ base, method, invite: code, email, signal, requestCode: () => {
            if (!active()) return null;
            page("Check your email", "Cancel");
            const input = field(body, "Eight-digit code · expires in five minutes", "text");
            input.inputMode = "numeric";
            input.autocomplete = "one-time-code";
            input.required = true;
            input.pattern = "[0-9]{8}";
            return new Promise(resolve => {
              signal.addEventListener("abort", () => resolve(null), { once: true });
              body.append(button("Verify code", () => {
                if (!input.reportValidity()) return;
                resolve(input.value);
                page("Signing in…", "Cancel");
              }, true));
              input.focus();
            });
          } });
          if (!active()) return revoke(auth);
          if (!auth?.uid || !auth.token) throw Object.assign(new Error(), { code: "denied" });
          session = auth;
          keys(signal, active, Boolean(code));
        } catch (failure) {
          if (active()) void login(signal, active, messages[failure.code] || "Couldn’t sign in. Try again.");
        }
      }
    } catch (failure) {
      if (!active()) return;
      inspect.disabled=false;
      status.textContent = failure.code === "unavailable" ? "No supported sign-in method is available in this browser." : messages.network;
      body.append(button("Retry", () => login(signal, active)));
    }
  }

  function keys(signal, active, create, error) {
    page(create ? "Save your recovery key" : "Use your recovery key");
    body.append(element("p", "From iCloud · " + sourceName()), element("p", "To Arbor Cloud · " + session.uid));
    const generated = create ? makeRecoveryKey() : "";
    if (create) {
      body.append(element("p", "Store this key outside Arbor, then enter it below. If you lose it, Arbor can’t recover the encrypted copy."));
      const output = element("code", generated);
      body.append(output);
    } else {
      body.append(element("p", "Use the same key for retries. Checking the saved copy decrypts it in this browser without changing either library."));
    }
    const input = field(body, create ? "Re-enter the key you saved" : "Recovery key");
    body.append(element("small", "Before transferring, let all devices sync and pause editing. A transfer updates your saved copy. Future changes in iCloud won’t follow. Canceling can leave encrypted data on the server."));
    body.append(button("Transfer", () => start(false), true));
    if (!create) body.append(button("Check saved copy", () => start(true)));
    body.append(button(create ? "Use an existing key" : "Create a new key", () => keys(signal, active, !create)));
    status.textContent = error || "";

    async function start(check) {
      if (!active()) return;
      const key = normalize(input.value);
      if (!/^[a-f0-9]{64}$/.test(key) || (create && key !== normalize(generated))) {
        status.textContent = create ? "Enter the exact key shown above." : "Enter all 64 characters of your recovery key.";
        input.focus();
        return;
      }
      const blocked = !check && blocker();
      if (blocked) { status.textContent = blocked; return; }
      input.value = "";
      page(check ? "Checking your copy" : "Transferring your library", "Cancel");
      const progress = element("progress");
      progress.setAttribute("aria-label", "Working");
      body.append(progress, element("p", "Keep this tab open. iCloud originals stay in place."));
      const onProgress = value => {
        if (active()) status.textContent = (stages[value.stage] || "Working") + " · " + receipt(value);
      };
      const preview = stagePreview(signal);
      try {
        const options = { base, uid: session.uid, token: session.token, signal, current: active,
          recoveryKey: key, onProgress, ownerRecordName, onItem: preview.onItem };
        const result = check ? await restoreLibrary(options) : await transferLibrary({ ...options, client, create });
        if (!active()) return;
        if (!result?.verified) throw Object.assign(new Error(), { code: "INTEGRITY" });
        if (!check) verifiedCopy();
        page(check ? "Saved copy verified" : "Transfer verified", "Done");
        showHistory(body, result.history);
        if(result.counts) body.append(element("p",describeInventory(result.counts)));
        body.append(element("p", receipt(result)), element("p", "Arbor read back and decrypted this copy. Your originals stay in iCloud. Choose Done and sign in with your Arbor passkey and recovery key."));
        if (check) {
          const compare=button("Compare with current iCloud",async()=>{
            if (!active() || compare.disabled) return;
            const pending=blocker();
            if(pending) { status.textContent=pending; return; }
            compare.disabled=true;
            status.textContent="Checking current private records and files…";
            try {
              const {compareWithSource}=await import("./client.mjs");
              const diff=await compareWithSource({...options,client});
              if (!active()) return;
              status.textContent=(diff.unchanged
                ? "All "+diff.matched+" private parts match the saved copy."
                : "Private parts in iCloud since transfer: "+diff.added+" new, "+diff.changed+" changed, "+diff.removed+" no longer present.")+
                " Shared notes and unsynced changes are excluded. Both libraries are unchanged.";
            } catch (error) {
              if(active()) status.textContent=failureMessage(error, "Comparison incomplete. Both libraries are unchanged.");
            } finally { compare.disabled=false; }
          });
          body.append(compare);
        }
        try { preview.publish(body, active); }
        catch {
          preview.clear();
          status.textContent = "This browser couldn’t display a preview of the verified copy.";
        }
      } catch (failure) {
        preview.clear();
        if (!active()) return;
        const message = failureMessage(failure, "Couldn’t verify the copy. Check your connection and try again with the same key.");
        if (failure.code === "SESSION") {
          revoke(session);
          session = null;
          return login(signal, active, message);
        }
        keys(signal, active, false, message);
      }
    }
  }

  return { open, dispose() {
    dismiss();
    window.removeEventListener("pagehide", dismiss);
    window.removeEventListener("storage", checkOwner);
    for (const node of [styles, prompt, settings, dialog]) node.remove();
  } };
}
