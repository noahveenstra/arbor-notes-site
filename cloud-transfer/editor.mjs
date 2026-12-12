import { phoneInventory } from "../attachments/cloud.mjs";
import * as rooms from "./collaboration.mjs";
import { roomDirectory, replayRoom, startingDocument, bindRoom } from "./editor-session.mjs";
import { readEditorDocument } from "../shared-note-document.mjs";
import { downloadFile } from "../markdown-export.mjs";

const roles = { owner:"Owner", edit:"Editor", view:"Viewer" };
const states = {
  connecting:"Connecting…", live:"Live", offline:"Offline · Reconnecting…", revoked:"Access removed",
  expired:"Sign in again to sync.", rotated:"Refreshing access…", blocked:"Sync stopped. Download your edits before closing.",
  storage:"Couldn’t save this edit. Retry before closing.",
};
function node(tag, text = "", className = "") {
  const value = document.createElement(tag);
  value.className = className;
  value.textContent = text;
  return value;
}
function button(text, run, className = "") {
  const value = node("button",text,className);
  value.type = "button";
  value.addEventListener("click",run);
  return value;
}
function message(error) {
  if (error?.code === "FILES") return "This note has attachments. Sharing files isn’t supported here yet. Your original stays private.";
  if (error?.code === "FORMAT") return "This formatting can’t be preserved in a shared note. Your original stays private.";
  if (error?.code === "SIZE" || error?.status === 413) return "This note is too large to share.";
  if (error?.status === 401) return "Sign in again to continue.";
  if (error?.status === 403) return "This invitation or note is no longer available to this account.";
  if (error?.status === 409) return "The note or its members changed. Reopen Shared notes to try again.";
  return "Couldn’t confirm this change. Check your connection and try again.";
}

export function installCollaboration({ session, database, current, grant }) {
  const directory = roomDirectory(database,session.uid);
  const styles = node("link");
  styles.rel = "stylesheet";
  styles.href = new URL("./editor.css",import.meta.url).href;
  document.head.append(styles);
  const dialog = node("dialog");
  dialog.id = "cloud-shared-note";
  dialog.setAttribute("aria-labelledby","cloud-shared-heading");
  const header = node("header");
  const heading = node("h2");
  heading.id = "cloud-shared-heading";
  heading.tabIndex = -1;
  const close = button("Done",dismiss);
  header.append(heading,close);
  const body = node("section");
  const notice = node("p","","room-notice");
  notice.setAttribute("role","status");
  dialog.append(header,body,notice);
  document.body.append(dialog);
  const sidebar = button("",() => openList(),"all-notes-link nav-row");
  sidebar.id = "cloud-shared-list";
  sidebar.setAttribute("aria-haspopup","dialog");
  sidebar.setAttribute("aria-controls",dialog.id);
  sidebar.title = "Shared notes";
  sidebar.innerHTML = '<svg class="search-nav-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="8" r="3"/><path d="M2 19a6 6 0 0 1 12 0m0-14a3 3 0 1 1 0 6m2 2a6 6 0 0 1 6 6"/></svg><span>Shared notes</span>';
  document.getElementById("archive-notes-button").before(sidebar);

  const lifetime = new AbortController();
  const options = {signal:lifetime.signal};
  let active, busy = false, sharing, terminal = false, rotating = false;
  const valid = () => !lifetime.signal.aborted && current() && session.current();
  function hasPending() { return busy || !!sharing?.hasPending(); }

  function reset() {
    active?.abort();
    sharing = undefined;
    busy = rotating = terminal = false;
    close.textContent = "Done";
    dialog.classList.remove("room-open");
    body.replaceChildren();
    notice.textContent = "";
  }
  function dismiss() {
    if (terminal && hasPending() && close.textContent !== "Leave anyway") {
      notice.textContent = "Some edits haven’t synced. Download a text copy before leaving or you could lose them.";
      close.textContent = "Leave anyway";
      return;
    }
    if (!terminal && hasPending()) {
      notice.textContent = "Wait for changes to sync before closing. Keep this tab open if you’re offline.";
      return;
    }
    dialog.close();
    reset();
  }
  function page(text) {
    reset();
    active = new AbortController();
    heading.textContent = text;
    if (!dialog.open) dialog.showModal();
    heading.focus({preventScroll:true});
    const signal = active.signal;
    const live = () => !signal.aborted && valid();
    return {signal, live, auth:{...session, signal, current:live}};
  }

  function action(label, task, className = "") {
    const controller = active;
    const buttonNode = button(label,async () => {
      if (busy || controller.signal.aborted || !valid()) return;
      busy = buttonNode.disabled = true;
      notice.textContent = "";
      try { await task(); }
      catch (error) {
        if (!controller.signal.aborted && valid()) notice.textContent = message(error);
      } finally {
        if (!controller.signal.aborted) busy = buttonNode.disabled = false;
      }
    },className);
    return buttonNode;
  }

  function inviteFromHash(hash) {
    const invitation = rooms.parseSharedNoteInvite(hash);
    const context = page("Shared note invitation");
    if (!invitation) {
      notice.textContent = "This invitation is incomplete. Ask the owner for a new link.";
      return;
    }
    body.append(node("p", "Join as " + (invitation.role === "edit" ? "an editor" : "a viewer") +
      " with Arbor account …" + session.uid.slice(-6) + "?"),
      node("p","The owner will see your account ID. Others can see when you’re here and where your cursor is. Your access key will be saved in your encrypted library."),
      action("Join shared note",async () => {
        const access = await rooms.acceptSharedNote(context.auth,invitation,access => directory.save({access}));
        if (context.live()) await openRoom({access});
      },"primary"));
  }

  async function openList(source = "", getSource) {
    const context = page("Shared notes");
    try {
      const entries = await directory.list();
      if (!context.live()) return;
      const existing = source && entries.find(row => row.source === source);
      if (existing) return openRoom(existing);
      if (source) return consent(source,getSource);
      for (const entry of entries) {
        const row = button("",() => openRoom(entry),"room-list-item");
        row.append(node("span",entry.label || "Untitled"),node("small",roles[entry.access.role]));
        body.append(row);
      }
      if (!entries.length) body.append(node("p","Start a note here or open Sharing options in a private note."));
      body.append(button("New shared note",() => consent("",async () => ({title:"",body:""})),"primary"));
    } catch (error) { if (context.live()) notice.textContent = message(error); }
  }

  function consent(source, getSource) {
    const context = page(source ? "Create a shared copy?" : "New shared note");
    if (source) body.append(node("p","Everyone edits this copy together. Your original stays private and won’t receive edits from the copy. Legacy Markdown appears as text. Files aren’t included."));
    body.append(node("p","Your browser encrypts the note, edits and cursors before sending them to Arbor’s hosting provider. The service sees account IDs, membership, activity and sizes. People you invite can read and copy the note and see who’s here. Earlier edits may be visible."),
      node("p","No one else has access until you send an invitation."));
    let prepared, entry;
    body.append(action(source ? "Create shared copy" : "Create shared note",async () => {
      if (!prepared) {
        const sourceValue = await getSource();
        if (sourceValue.id && (await phoneInventory(database,session.uid,sourceValue.id,context.live)).length) {
          throw Object.assign(new Error(), {code:"FILES"});
        }
        const id = crypto.randomUUID();
        const {checkpoint,label} = await startingDocument(sourceValue,id);
        if (!context.live()) return;
        prepared = await rooms.prepareSharedNote(context.auth,checkpoint,{id});
        entry = {access:prepared.access, source, label};
      }
      await directory.save(entry);
      await prepared.commit();
      if (context.live()) await openRoom(entry);
    },"primary"));
  }

  async function openRoom(entry) {
    const context = page("Opening shared note…");
    let doc;
    try {
      let note = await rooms.openSharedNote(context.auth,entry.access);
      const access = await note.refreshAccess();
      if (!context.live()) return;
      note = await rooms.openSharedNote(context.auth,access);
      doc = await replayRoom(note,access.id,context.signal);
      if (doc.role !== access.role || !context.live()) throw new Error();
      const label = doc.snapshot.title || doc.snapshot.bodyPlainText.split("\n",1)[0];
      entry = { ...entry, access, label:label.slice(0,120) };
      renderRoom(context,entry,note,doc);
      directory.save(entry).catch(() => {
        if (context.live()) notice.textContent = "Couldn’t refresh this shortcut. Keep your original invitation.";
      });
    } catch (error) {
      doc?.replica.close();
      if (!context.live()) return;
      page("Shared note unavailable");
      notice.textContent = message(error);
      body.append(button("Retry",() => openRoom(entry)),button("All shared notes",() => openList()));
    }
  }

  function renderRoom(context,entry,note,doc) {
    const { role } = doc;
    dialog.classList.add("room-open");
    heading.textContent = "Shared note";
    const status = node("small","Connecting…");
    status.setAttribute("role","status");
    const peers = node("small");
    const bar = node("div","","room-toolbar");
    bar.append(node("small",roles[role]),status,peers);
    const tools = node("div","","room-tools");
    const title = node("input");
    title.placeholder = "Untitled";
    title.setAttribute("aria-label","Shared title");
    title.autocomplete = "off";
    title.spellcheck = false;
    const surface = node("div","","room-surface");
    const editor = node("div","","room-body");
    editor.setAttribute("aria-label","Shared note body");
    editor.setAttribute("aria-multiline","true");
    editor.setAttribute("role","textbox");
    editor.spellcheck = false;
    const cursors = node("div","","shared-note-cursors");
    cursors.setAttribute("aria-hidden","true");
    surface.append(editor,cursors);
    const access = node("div","","room-access");
    access.hidden = true;
    const recovery = node("div","","room-recovery");
    recovery.hidden = true;
    const exportText = button("Download text",() => {
      const text = title.value + "\n\n" + readEditorDocument(editor).delta.ops.map(op => op.insert).join("");
      downloadFile("Shared note.txt",new Blob([text],{type:"text/plain;charset=utf-8"}));
    });
    const retry = action("Retry sync",async () => { await sharing.retry(); });
    recovery.append(exportText,retry);
    body.append(bar,access,tools,title,surface,recovery);
    const rememberLabel = () => {
      if (!context.live()) return;
      const label = (title.value || editor.innerText.split("\n",1)[0]).slice(0,120);
      if (label && label !== entry.label) void directory.save({...entry,label}).catch(() => {});
    };
    close.addEventListener("click",rememberLabel,{capture:true,signal:context.signal});
    const setWritable = enabled => {
      const allowed = role !== "view" && enabled && !doc.locked;
      title.readOnly = !allowed;
      if (editor.contentEditable !== String(allowed)) editor.contentEditable = String(allowed);
      editor.setAttribute("aria-readonly",String(!allowed));
      tools.hidden = !allowed;
      editor.querySelectorAll("input").forEach(control => { control.disabled = !allowed; });
    };
    setWritable(false);
    let seenLive = false;
    function update({state,pending}) {
      if (!context.live()) return;
      if (state === "live") seenLive = true;
      terminal = ["revoked","expired","blocked"].includes(state);
      setWritable(!terminal && seenLive && !rotating && ["live","offline","connecting"].includes(state));
      recovery.hidden = !terminal && state !== "storage" && state !== "offline";
      retry.hidden = terminal;
      status.textContent = doc.locked ? "Read only · Too large to rotate safely. Earlier edits remain available." :
        states[state] + (pending ? " · " + pending + " pending" : "");
      if (state === "rotated" && !rotating) {
        rotating = true;
        // Reopen only when the editor has durably staged every local job.
        // The new epoch replays those encrypted pending updates.
        queueMicrotask(() => {
          if (!context.live()) return;
          if (sharing?.staged()) void openRoom(entry);
          else {
            terminal = true;
            recovery.hidden = false;
            status.textContent = "Access changed while editing. Download your text before reopening.";
          }
        });
      }
      if (terminal && !pending && state === "revoked" && sharing?.staged()) {
        page("Access removed");
        notice.textContent = "You no longer have access to this shared note.";
      }
    }
    sharing = bindRoom({ ...doc,note,uid:session.uid,title,element:editor,cursors,signal:context.signal,
      status:update,people:ids => { peers.textContent = ids.length ? ids.length + (ids.length === 1 ? " other here" : " others here") : ""; } });
    for (const [label,command] of [["Bold","bold"],["Italic","italic"],["Underline","underline"],["Strike","strikeThrough"]]) {
      const tool = button(label,() => {
        if (!editor.isContentEditable) return;
        editor.focus();
        document.execCommand(command);
        sharing.change();
      });
      tool.addEventListener("mousedown",event => event.preventDefault());
      tools.append(tool);
    }
    editor.addEventListener("paste", event => {
      event.preventDefault();
      if (!editor.isContentEditable) return;
      if (event.clipboardData.files.length) { notice.textContent = "Files can’t be pasted into a shared note."; return; }
      const text = event.clipboardData.getData("text/plain");
      if (!text) return;
      if (event.clipboardData.types.includes("text/html")) notice.textContent = "Pasted as plain text.";
      document.execCommand("insertText",false,text);
    });
    editor.addEventListener("drop",event => event.preventDefault());
    if (role !== "owner") return;

    const manage = button("Invite & manage",() => {
      if (busy) return;
      access.hidden = !access.hidden;
      access.replaceChildren();
      if (!access.hidden) showAccess();
    });
    bar.append(manage);
    function showAccess() {
      const roster = node("div","","room-roster");
      const link = node("div","","room-link");
      const mode = node("select");
      mode.setAttribute("aria-label","Invitation permission");
      mode.append(new Option("Can view","view"),new Option("Can edit","edit"));
      const create = action("Create link",async () => {
        const result = await note.invite(null,mode.value);
        if (!context.live()) return;
        const input = node("input");
        input.type = "password";
        input.readOnly = true;
        input.autocomplete = "off";
        input.value = result.url;
        input.setAttribute("aria-label","Invitation link");
        const copy = action("Copy link",async () => {
          await navigator.clipboard.writeText(input.value);
          notice.textContent = "Invitation copied. Send it privately.";
        });
        const reveal = button("Show",() => {
          input.type = input.type === "password" ? "text" : "password";
          reveal.textContent = input.type === "password" ? "Show" : "Hide";
          if (input.type === "text") input.select();
        });
        link.replaceChildren(input,reveal,copy);
        await members();
      },"primary");
      const controls = node("div","","room-invite");
      controls.append(mode,create);
      if (!doc.locked) access.append(node("p","Only send this link privately. The first account to claim it gets access. It expires in 15 minutes."),controls,link);
      access.append(roster);
      async function members() {
        const list = await note.members();
        if (!context.live() || !roster.isConnected) return;
        roster.replaceChildren();
        for (const person of [...list.members,...list.pending]) {
          if (person.uid === session.uid) continue;
          const target = person.uid || person.grant;
          const caption = person.uid ? "Guest " + person.uid.slice(-6) : "Unused link " + person.grant.slice(-5);
          const row = node("div");
          row.append(node("span",caption + " · " + roles[person.role]),button(person.uid ? "Remove" : "Cancel link",() => {
            if (busy) return;
            const confirm = action("Confirm removal",async () => {
              rotating = true;
              setWritable(false);
              try {
                const next = await sharing.revoke(target);
                if (context.live()) await openRoom({...entry,access:next});
              } finally {
                rotating = false;
                if (context.live()) setWritable(!terminal);
              }
            },"primary");
            access.replaceChildren(node("p","Remove " + caption + "? This also cancels unused links. Previously viewed copies can’t be recalled."),confirm);
          }));
          roster.append(row);
        }
      }
      void members().catch(error => { if (context.live()) notice.textContent = message(error); });
    }
  }

  function hashChanged() {
    if (!location.hash.startsWith("#arbor-share=")) return;
    const hash = location.hash;
    history.replaceState(history.state,"",location.pathname + location.search);
    if (hasPending()) { notice.textContent = "Finish syncing before opening another invitation."; return; }
    inviteFromHash(hash);
  }
  window.addEventListener("hashchange",hashChanged,options);
  window.addEventListener("beforeunload",event => {
    if (hasPending()) { event.preventDefault(); event.returnValue = ""; }
  },options);
  dialog.addEventListener("keydown",event => event.stopPropagation());
  dialog.addEventListener("cancel",event => { event.preventDefault(); dismiss(); });
  function dispose() {
    lifetime.abort();
    reset();
    dialog.close();
    dialog.remove();
    sidebar.remove();
    styles.remove();
    session.signal?.removeEventListener("abort",dispose);
  }
  session.signal?.addEventListener("abort",dispose,{once:true});
  if (grant) inviteFromHash("#arbor-share=" + grant);
  else hashChanged();
  return {dispose,hasPending,share:openList};
}
