import { ArborShareAccessError, ArborShareInvitationPending, containerIdentifier, inspectArborShare, openArborShare } from "./cloudkit-share-reader.mjs";
import { CloudKitEncryptedWebServices } from "./cloudkit-encrypted-web-services.mjs";
import { createWebShareOwner, ownerAccessInterval } from "./cloudkit-share-owner.mjs";
import { bindSharedNoteEditor, paintSharedNoteBody } from "./shared-note-editor.mjs";
import { createSharedNoteOperations } from "./shared-note-operations.mjs";
import { createSharedNotePresence } from "./shared-note-presence.mjs";
import { ownerCheckpointCache } from "./shared-note-owner-cache.mjs";
import { createSharedNoteOutbox } from "./shared-note-outbox.mjs";
import { openSharedNoteSession } from "./shared-note-session.mjs";
import { bindSharedNoteProfiles } from "./shared-note-profiles.mjs";
import { createAccountProfilePhoto } from "./account-profile-photo.mjs";

const pollInterval = 2500;
const editSyncDelay = 250;
const accessCheckInterval = ownerAccessInterval;

export function createSharedNoteDialog({ currentSession, markdownHTML, enterInvitation, mount, onTitle }) {
  const dialog = document.getElementById("shared-note-dialog");
  const profiles = bindSharedNoteProfiles(dialog);
  const invitationHost = document.getElementById("icloud-invitation-host");
  const form = document.getElementById("shared-note-form");
  const inputRow = document.getElementById("shared-note-input-row");
  const input = document.getElementById("shared-note-url");
  const dialogStatus = document.getElementById("shared-note-status");
  const pageStatus = document.getElementById("shared-page-status");
  const feedback = document.getElementById("shared-page-feedback");
  const retry = document.getElementById("shared-page-retry");
  const title = document.getElementById("note-title");
  let page = false;
  let openingLink = false;
  let body;
  let binding;
  let flushOperations;
  function setStatus(text) {
    dialogStatus.textContent = text;
    if (page) {
      feedback.hidden = false;
      pageStatus.textContent = text;
    }
  }
  const cursors = document.getElementById("shared-note-cursors");
  const closeButton = document.getElementById("shared-note-close");
  const submitButton = document.getElementById("shared-note-submit");
  const refreshButton = document.getElementById("shared-note-refresh");
  const inviteButton = document.getElementById("shared-note-invite");
  const heading = document.getElementById("shared-note-heading");
  const viewActions = document.getElementById("shared-note-view-actions");
  const publishButton = document.getElementById("shared-note-publish-view");
  const viewLinkButton = document.getElementById("shared-note-get-view-link");
  let request = 0;
  let refreshing = false;
  let showingInvitations = false;
  let closeLive;
  let canCloseLive;
  let owned;

  function clearPreview(keepOwnerBody = false) {
    closeLive?.();
    profiles.clear();
    closeLive = canCloseLive = null;
    binding = null;
    flushOperations = null;
    retry.hidden = true;
    viewActions.hidden = true;
    if (page) {
      title.readOnly = true;
      if (body) {
        if (!keepOwnerBody) {
          title.value = "";
          body.replaceChildren();
        } else {
          body.querySelectorAll("input").forEach(control => { control.disabled = true; });
        }
        body.contentEditable = "false";
        body.setAttribute("aria-readonly", "true");
      }
    }
    body = null;
  }

  function clearDialog() {
    request += 1;
    openingLink = false;
    owned = null;
    invitationHost.close();
    heading.textContent = "Open shared note";
    clearPreview();
    refreshing = false;
    input.value = "";
    inputRow.hidden = false;
    submitButton.hidden = false;
    submitButton.disabled = false;
    refreshButton.hidden = true;
    refreshButton.disabled = false;
    inviteButton.hidden = true;
    viewActions.hidden = true;
    viewLinkButton.hidden = true;
    publishButton.disabled = false;
    setStatus("");
  }

  function close() {
    clearDialog();
    page = false;
    feedback.hidden = true;
    if (dialog.open) dialog.close();
  }

  function allowClose() {
    if ((!canCloseLive || canCloseLive()) && !publishButton.disabled) return true;
    setStatus("Keep this tab open while Arbor saves the last edit.");
    return false;
  }

  async function installLive(share, account, isCurrent, client) {
    const operations = createSharedNoteOperations({
      client,
      noteID: share.noteID,
      zoneID: share.zoneID,
      permission: share.permission,
      databaseScope: share.databaseScope,
      currentSession: isCurrent,
    });
    const editable = share.permission === "READ_WRITE";
    const presence = editable ? createSharedNotePresence({
      client, share, displayName: account.displayName, currentSession: isCurrent,
    }) : null;
    const outbox = editable ? createSharedNoteOutbox({
      indexedDB: window.indexedDB,
      accountID: account.accountID,
      ownerRecordName: share.zoneID.ownerRecordName,
      noteID: share.noteID,
      currentSession: isCurrent,
    }) : null;
    const cache = owned?.cache;
    const pointer = share.root?.fields.currentSnapshotRecordName.value;
    const live = await openSharedNoteSession({ share, operations, outbox, currentSession: isCurrent,
      saveCheckpoint: cache && (snapshot => cache.save(pointer, snapshot)),
    });
    if (!isCurrent()) { live.close(); return false; }

    let timer;
    let syncing = false;
    let dirty = false;
    let storageError = false;
    let lastAccessCheck = share.verifiedAt ?? Date.now();
    const initialSnapshot = await live.snapshot().catch(error => { live.close(); throw error; });
    if (!isCurrent()) { live.close(); return false; }
    body = mount(editable);
    body.contentEditable = "false";
    title.readOnly = true;
    const editor = bindSharedNoteEditor({
      element: body,
      title,
      cursors,
      session: live, onTitle,
      editable,
      onLocalChange() {
        dirty = true;
        setStatus("Saved here · syncing in iCloud");
        schedule(editSyncDelay);
      },
      onStorageError() {
        storageError = true;
        setStatus("An edit is waiting to be saved. Keep this tab open.");
        schedule(editSyncDelay);
      },
    });
    closeLive = () => {
      window.clearTimeout(timer);
      editor.close();
      live.close();
    };
    canCloseLive = editor.canClose;
    binding = editor;
    flushOperations = () => live.sync(editor);

    function schedule(delay) {
      window.clearTimeout(timer);
      if (isCurrent()) timer = window.setTimeout(sync, delay);
    }

    async function syncPresence() {
      if (!presence || !isCurrent()) return;
      try {
        const before = editor.localSelection();
        if (before) await presence.publish(await live.anchor(before)).catch(() => {});
        const peers = await presence.read();
        const resolved = [];
        for (const peer of peers) {
          if (!isCurrent()) return;
          try {
            const position = await live.resolve(peer.selection);
            if (position) resolved.push({ ...peer, position });
          } catch (_) {}
        }
        if (isCurrent()) editor.showPresence(resolved);
      } catch (_) {
        if (isCurrent()) editor.showPresence([]);
      }
    }

    async function sync() {
      if (!isCurrent() || syncing) return;
      if (document.hidden) { schedule(pollInterval); return; }
      syncing = true;
      const hadPending = dirty;
      dirty = false;
      try {
        if (Date.now() - lastAccessCheck >= accessCheckInterval) {
          const access = owned
            ? await owned.owner.findRoot(owned.prepared.noteID)
            : await inspectArborShare(account.container, input.value);
          if (!isCurrent()) return;
          if (!access || access.permission !== share.permission || access.noteID !== share.noteID
              || access.zoneID.ownerRecordName !== share.zoneID.ownerRecordName) {
            throw new ArborShareAccessError("Shared note access changed.");
          }
          lastAccessCheck = Date.now();
        }
        await live.sync(editor);
        if (!isCurrent()) return;
        storageError = false;
        editor.resumeStorage();
        if (!dirty) setStatus(editable ? "Synced in iCloud" : "View only");
        await syncPresence();
      } catch (error) {
        if (!isCurrent()) return;
        if (error instanceof ArborShareAccessError) {
          request += 1;
          clearPreview();
          inputRow.hidden = Boolean(owned);
          submitButton.hidden = Boolean(owned);
          refreshButton.hidden = !owned;
          inviteButton.hidden = true;
          retry.hidden = false;
          setStatus("Access changed. Reopen this shared note to check your permissions.");
          return;
        }
        dirty ||= hadPending;
        if (!storageError) setStatus("iCloud sync paused. Arbor will retry.");
      } finally {
        syncing = false;
        schedule(dirty && !hadPending ? editSyncDelay : pollInterval);
      }
    }

    try {
      editor.paint(initialSnapshot);
      body.contentEditable = editable ? "true" : "false";
      if (editable) body.setAttribute("role", "textbox");
      body.setAttribute("aria-readonly", String(!editable));
      title.readOnly = !editable;
      if (owned) {
        owned.snapshot = () => live.snapshot();
        owned.viewer ||= createWebShareOwner({
          client, privateDatabase: account.container.privateCloudDatabase, accountID: account.accountID,
          currentSession: () => sharedAccountIsCurrent(account),
          publishedView: true,
        });
        viewActions.hidden = false;
        viewLinkButton.hidden = !owned.viewPrepared;
        const context = owned;
        if (!context.viewPrepared) {
          context.viewer.findRoot(context.prepared.noteID).then(prepared => {
            if (isCurrent() && owned === context && !context.viewPrepared && prepared) {
              context.viewPrepared = prepared;
              viewLinkButton.hidden = false;
            }
          }).catch(() => {});
        }
      }
      setStatus(editable ? "Edit access" : "View only");
      schedule(0);
      return true;
    } catch (_) {
      if (isCurrent()) clearPreview();
      return false;
    }
  }

  function sharedAccountIsCurrent(account) {
    return currentSession()?.id === account.id;
  }

  function cloudKitClient(account, databaseScope) {
    return new CloudKitEncryptedWebServices({
      containerIdentifier,
      environment: "production",
      apiToken: account.apiToken,
      databaseScope,
      authTokenStore: account.transport.authTokenStore,
      fetchImpl: account.transport.fetch,
    });
  }

  async function read(accept) {
    const session = currentSession();
    if (!session || refreshing || (!openingLink && !page && !dialog.open) || !allowClose()) return;
    const attempt = ++request;
    const isCurrent = () => attempt === request && (openingLink || page || dialog.open) && currentSession()?.id === session.id;
    refreshing = true;
    clearPreview(Boolean(owned));
    submitButton.disabled = true;
    refreshButton.disabled = true;
    if (owned) {
      dialogStatus.textContent = "Opening sharing options…";
      feedback.hidden = true;
    } else setStatus("Checking access in iCloud…");
    try {
      let cached;
      if (owned) {
        owned.cache = ownerCheckpointCache(window.indexedDB, session.accountID, owned.prepared.noteID, isCurrent);
        cached = await owned.cache.read().catch(() => null);
        if (!isCurrent()) return;
        if (Array.isArray(cached?.snapshot?.bodyDelta)) {
          body = mount(false);
          title.value = cached.snapshot.title;
          onTitle(title.value);
          paintSharedNoteBody(body, cached.snapshot.bodyDelta);
          body.querySelectorAll("input").forEach(control => { control.disabled = true; });
        }
      }
      let result = owned
        ? await owned.owner.open(owned.prepared.noteID, cached)
        : await openArborShare(session.container, input.value, { accept });
      if (!isCurrent()) return;
      if (!result) throw new Error("iCloud could not load the owner’s shared note.");
      if (!page) {
        if (!await enterInvitation(input.value, result.snapshot.title) || !isCurrent()) return;
        page = true;
        openingLink = false;
        if (dialog.open) dialog.close();
      }
      if (owned) owned.prepared = result;
      let live = false;
      const client = !result.publishedView && session.transport?.hasToken()
        ? cloudKitClient(session, result.databaseScope || "shared") : null;
      if (client) {
        try { live = await installLive(result, session, isCurrent, client); } catch {}
        if (!live && isCurrent() && owned && cached && result.snapshot === cached.snapshot) {
          result = await owned.owner.open(owned.prepared.noteID);
          if (!isCurrent()) return;
          if (!result) throw new Error("iCloud could not confirm this note.");
          owned.prepared = result;
          try { live = await installLive(result, session, isCurrent, client); } catch {}
        }
      }
      if (!isCurrent()) return;
      if (!live) {
        body = mount(false);
        title.value = result.snapshot.title || "";
        onTitle(title.value);
        retry.hidden = false;
        if (result.publishedView || result.snapshot.bodyDelta.length || !result.snapshot.bodyMarkdown) paintSharedNoteBody(body, result.snapshot.bodyDelta);
        else body.innerHTML = markdownHTML(result.snapshot.bodyMarkdown, false);
        if (result.publishedView) {
          setStatus("View only · Latest published snapshot");
        } else {
          setStatus(result.permission === "READ_WRITE" ? "Edit permission · Saved snapshot" : "View only · Saved snapshot");
        }
        body.querySelectorAll("input").forEach(control => { control.disabled = true; });
        let checkingAccess = false;
        const timer = window.setInterval(async () => {
          if (!isCurrent() || document.hidden || checkingAccess) return;
          checkingAccess = true;
          try {
            const access = owned ? await owned.owner.findRoot(result.noteID)
              : await inspectArborShare(session.container, input.value);
            if (!access || access.noteID !== result.noteID || access.permission !== result.permission
                || access.zoneID.ownerRecordName !== result.zoneID.ownerRecordName) {
              throw new ArborShareAccessError("Shared access changed.");
            }
          } catch (error) {
            if (isCurrent() && error instanceof ArborShareAccessError) {
              request += 1;
              clearPreview();
              inviteButton.hidden = true;
              retry.hidden = false;
              setStatus("Access changed. Check your permissions to reopen this note.");
            }
          } finally { checkingAccess = false; }
        }, accessCheckInterval);
        closeLive = () => window.clearInterval(timer);
      }
      feedback.hidden = false;
      if (client) profiles.open({
        client, share: result, accountID: session.accountID, current: isCurrent, members: result.members || [],
        readProfilePhoto: () => createAccountProfilePhoto(
          client.databaseScope === "private" ? client : cloudKitClient(session, "private"), isCurrent, session.accountID
        ).read(),
      });
      inputRow.hidden = true;
      submitButton.hidden = true;
      refreshButton.hidden = false;
      inviteButton.hidden = !owned;
      if (accept && !dialog.open) body.focus({ preventScroll: true });
    } catch (error) {
      if (!isCurrent()) return;
      if (openingLink) {
        if (!dialog.open) dialog.showModal();
        openingLink = false;
        if (error instanceof ArborShareInvitationPending) {
          setStatus("Open the note to accept this invitation.");
          submitButton.focus();
          return;
        }
      }
      inputRow.hidden = Boolean(owned);
      submitButton.hidden = Boolean(owned);
      refreshButton.hidden = !owned;
      inviteButton.hidden = true;
      retry.hidden = !page;
      if (page && !body && (!owned || document.getElementById("note-body")?.dataset.opening)) body = mount(false);
      setStatus(owned ? "Couldn’t load this shared note from iCloud."
        : "Couldn’t open this note. Check the invitation and the Apple Account you’re using.");
    } finally {
      if (isCurrent()) {
        refreshing = false;
        submitButton.disabled = false;
        refreshButton.disabled = false;
      }
    }
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!inputRow.hidden) void read(true);
  });
  retry.addEventListener("click", () => void read(false));
  refreshButton.addEventListener("click", () => { void read(false); });
  async function showInvitations(owner, prepared, trigger) {
    if (!currentSession() || showingInvitations) return;
    const attempt = request;
    showingInvitations = true;
    try {
      invitationHost.showModal();
      await owner.showInvitations(prepared, invitationHost);
    } catch (_) {
      if (attempt === request) setStatus("Couldn’t open iCloud sharing. Try again.");
    } finally {
      invitationHost.close();
      showingInvitations = false;
      if (attempt === request) trigger.focus({ preventScroll: true });
    }
  }
  invitationHost.addEventListener("cancel", event => event.preventDefault());
  inviteButton.addEventListener("click", () => {
    if (owned) void showInvitations(owned.owner, owned.prepared, inviteButton);
  });
  publishButton.addEventListener("click", async () => {
    if (!owned?.snapshot || !owned.viewer || publishButton.disabled) return;
    const context = owned;
    const attempt = request;
    publishButton.disabled = true;
    setStatus("Publishing a view-only snapshot…");
    try {
      const snapshot = await context.snapshot();
      if (attempt !== request || owned !== context) return;
      context.viewPrepared = await context.viewer.prepare(context.prepared.noteID, {
        title: snapshot.title, bodyPlainText: snapshot.bodyPlainText,
        bodyMarkdown: snapshot.bodyPlainText, bodyDelta: snapshot.bodyDelta,
      });
      if (attempt !== request || owned !== context) return;
      viewLinkButton.hidden = false;
      setStatus("Snapshot published. Open iCloud to copy its view-only link.");
    } catch (_) {
      if (attempt === request) setStatus("Couldn’t publish the view-only snapshot. Try again.");
    } finally {
      if (attempt === request) publishButton.disabled = false;
    }
  });
  viewLinkButton.addEventListener("click", () => {
    if (owned?.viewPrepared) void showInvitations(owned.viewer, owned.viewPrepared, viewLinkButton);
  });
  closeButton.addEventListener("click", () => { if (!publishButton.disabled) dialog.close(); });
  dialog.addEventListener("cancel", event => { if (publishButton.disabled) event.preventDefault(); });
  dialog.addEventListener("close", () => { if (!dialog.open && !page) clearDialog(); });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && page && !binding && !refreshing) void read(false);
  });
  window.addEventListener("beforeunload", event => {
    if (canCloseLive && !canCloseLive()) {
      event.preventDefault();
      event.returnValue = true;
    }
  });
  window.addEventListener("pagehide", close);

  return {
    open(invite) {
      if (!allowClose()) return;
      clearDialog();
      input.value = invite;
      if (invite) {
        openingLink = true;
        void read(false);
      } else {
        if (!dialog.open) dialog.showModal();
        input.focus();
      }
    },
    cancelOpeningLink() { if (openingLink && !dialog.open) close(); },
    openAccepted(invite) {
      clearDialog();
      input.value = invite;
      openingLink = true;
      void read(false);
    },
    openOwned(owner, prepared) {
      if (!allowClose()) return;
      clearDialog();
      page = true;
      owned = { owner, prepared };
      heading.textContent = "Share note";
      inputRow.hidden = true;
      submitButton.hidden = true;
      void read(false);
    },
    showOptions() {
      if (!page) return;
      heading.textContent = owned ? "Share note" : "Sharing options";
      if (!dialog.open) dialog.showModal();
    },
    hasPage: () => page,
    change: () => binding?.change(),
    undoRedo: direction => binding?.undoRedo(direction),
    canLeave: allowClose,
    async prepareToLeave() {
      // Drain the worker and IndexedDB before releasing the editor. A durable
      // outbox can be reopened if iCloud is offline.
      for (let n = 0; canCloseLive && !canCloseLive() && n < 100; n++) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      if (!allowClose()) return false;
      if (flushOperations && navigator.onLine) {
        let timer;
        try {
          await Promise.race([flushOperations(), new Promise(resolve => { timer = setTimeout(resolve, 800); })]);
        } catch {} finally { clearTimeout(timer); }
      }
      return allowClose();
    },
    close,
  };
}
