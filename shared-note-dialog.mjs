import { ArborShareAccessError, containerIdentifier, inspectArborShare, openArborShare } from "./cloudkit-share-reader.mjs";
import { CloudKitEncryptedWebServices } from "./cloudkit-encrypted-web-services.mjs";
import { createWebShareOwner } from "./cloudkit-share-owner.mjs";
import { bindSharedNoteEditor, paintSharedNoteBody } from "./shared-note-editor.mjs";
import { createSharedNoteOperations } from "./shared-note-operations.mjs";
import { createSharedNotePresence } from "./shared-note-presence.mjs";
import { createSharedNoteOutbox } from "./shared-note-outbox.mjs";
import { openSharedNoteSession } from "./shared-note-session.mjs";
import { bindSharedNoteProfiles } from "./shared-note-profiles.mjs";
import { createAccountProfilePhoto } from "./account-profile-photo.mjs";

const pollInterval = 2500;
const editSyncDelay = 250;
const accessCheckInterval = 12_000;

export function createSharedNoteDialog({ currentSession, markdownHTML }) {
  const dialog = document.getElementById("shared-note-dialog");
  const profiles = bindSharedNoteProfiles(dialog);
  const invitationHost = document.getElementById("icloud-invitation-host");
  const form = document.getElementById("shared-note-form");
  const inputRow = document.getElementById("shared-note-input-row");
  const input = document.getElementById("shared-note-url");
  const status = document.getElementById("shared-note-status");
  const preview = document.getElementById("shared-note-preview");
  const title = document.getElementById("shared-note-title");
  const body = document.getElementById("shared-note-body");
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

  function clearPreview() {
    closeLive?.();
    profiles.clear();
    closeLive = canCloseLive = null;
    preview.hidden = true;
    viewActions.hidden = true;
    title.textContent = "";
    body.textContent = "";
    body.classList.remove("is-live");
  }

  function clearDialog() {
    request += 1;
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
    status.textContent = "";
  }

  function close() {
    clearDialog();
    if (dialog.open) dialog.close();
  }

  function allowClose() {
    if ((!canCloseLive || canCloseLive()) && !publishButton.disabled) return true;
    status.textContent = "Keep this tab open while Arbor saves the last edit.";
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
    const live = await openSharedNoteSession({ share, operations, outbox, currentSession: isCurrent });
    if (!isCurrent()) { live.close(); return false; }

    let timer;
    let syncing = false;
    let dirty = false;
    let storageError = false;
    let lastAccessCheck = Date.now();
    const editor = bindSharedNoteEditor({
      element: body,
      title,
      cursors,
      session: live,
      editable,
      onLocalChange() {
        dirty = true;
        status.textContent = "Saved here · syncing in iCloud";
        schedule(editSyncDelay);
      },
      onStorageError() {
        storageError = true;
        status.textContent = "An edit is waiting to be saved. Keep this tab open.";
        schedule(editSyncDelay);
      },
    });
    closeLive = () => {
      window.clearTimeout(timer);
      editor.close();
      live.close();
    };
    canCloseLive = editor.canClose;
    body.classList.add("is-live");

    function schedule(delay) {
      window.clearTimeout(timer);
      if (isCurrent()) timer = window.setTimeout(sync, delay);
    }

    async function syncPresence() {
      if (!presence || !isCurrent()) return;
      try {
        const before = editor.localSelection();
        if (before) await presence.publish(await live.anchor(before));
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
        if (!dirty) status.textContent = editable ? "Synced in iCloud" : "View only";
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
          status.textContent = "Access changed. Reopen this shared note to check your permissions.";
          return;
        }
        dirty ||= hadPending;
        if (!storageError) status.textContent = "iCloud sync paused. Arbor will retry.";
      } finally {
        syncing = false;
        schedule(dirty && !hadPending ? editSyncDelay : pollInterval);
      }
    }

    try {
      const snapshot = await live.snapshot();
      if (!isCurrent()) return false;
      editor.paint(snapshot);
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
      status.textContent = editable ? "Edit access" : "View only";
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
    if (!session || refreshing || !dialog.open || !allowClose()) return;
    const attempt = ++request;
    const isCurrent = () => attempt === request && dialog.open && currentSession()?.id === session.id;
    refreshing = true;
    clearPreview();
    submitButton.disabled = true;
    refreshButton.disabled = true;
    status.textContent = "Checking access in iCloud…";
    try {
      const result = owned
        ? await owned.owner.open(owned.prepared.noteID)
        : await openArborShare(session.container, input.value, { accept });
      if (!isCurrent()) return;
      if (!result) throw new Error("iCloud could not load the owner’s shared note.");
      if (owned) owned.prepared = result;
      let live = false;
      const client = !result.publishedView && session.transport?.hasToken()
        ? cloudKitClient(session, result.databaseScope || "shared") : null;
      if (client) {
        try { live = await installLive(result, session, isCurrent, client); } catch {}
      }
      if (!isCurrent()) return;
      if (!live) {
        title.textContent = result.snapshot.title || "Untitled";
        if (result.publishedView) {
          body.classList.add("is-live");
          paintSharedNoteBody(body, result.snapshot.bodyDelta);
          status.textContent = "View only · Latest published snapshot";
          let checkingAccess = false;
          const timer = window.setInterval(async () => {
            if (!isCurrent() || document.hidden || checkingAccess) return;
            checkingAccess = true;
            try {
              const access = await inspectArborShare(session.container, input.value);
              if (!access.publishedView || access.noteID !== result.noteID
                  || access.zoneID.ownerRecordName !== result.zoneID.ownerRecordName) {
                throw new ArborShareAccessError("Published view changed.");
              }
            } catch (error) {
              if (isCurrent() && error instanceof ArborShareAccessError) {
                request += 1;
                clearPreview();
                inputRow.hidden = false;
                submitButton.hidden = false;
                refreshButton.hidden = true;
                status.textContent = "This view-only link is no longer available.";
              }
            } finally {
              checkingAccess = false;
            }
          }, accessCheckInterval);
          closeLive = () => window.clearInterval(timer);
        } else {
          body.innerHTML = markdownHTML(result.snapshot.bodyMarkdown, false);
          status.textContent = result.permission === "READ_WRITE" ? "Edit permission · Saved snapshot" : "View only · Saved snapshot";
        }
      }
      preview.hidden = false;
      if (client) profiles.open({
        client, share: result, accountID: session.accountID, current: isCurrent, members: result.members || [],
        readProfilePhoto: () => createAccountProfilePhoto(
          client.databaseScope === "private" ? client : cloudKitClient(session, "private"), isCurrent
        ).read(),
      });
      inputRow.hidden = true;
      submitButton.hidden = true;
      refreshButton.hidden = false;
      inviteButton.hidden = !owned;
      if (accept) title.scrollIntoView({ block: "nearest" });
    } catch (_) {
      if (!isCurrent()) return;
      inputRow.hidden = Boolean(owned);
      submitButton.hidden = Boolean(owned);
      refreshButton.hidden = !owned;
      inviteButton.hidden = true;
      status.textContent = owned ? "Couldn’t load this shared note from iCloud."
        : "Couldn’t open this note. Check the invitation and the Apple Account you’re using.";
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
  refreshButton.addEventListener("click", () => { void read(false); });
  async function showInvitations(owner, prepared, trigger) {
    if (!currentSession() || showingInvitations) return;
    const attempt = request;
    showingInvitations = true;
    try {
      invitationHost.showModal();
      await owner.showInvitations(prepared, invitationHost);
    } catch (_) {
      if (attempt === request) status.textContent = "Couldn’t open iCloud sharing. Try again.";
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
    status.textContent = "Publishing a view-only snapshot…";
    try {
      const snapshot = await context.snapshot();
      if (attempt !== request || owned !== context) return;
      context.viewPrepared = await context.viewer.prepare(context.prepared.noteID, {
        title: snapshot.title, bodyPlainText: snapshot.bodyPlainText,
        bodyMarkdown: snapshot.bodyPlainText, bodyDelta: snapshot.bodyDelta,
      });
      if (attempt !== request || owned !== context) return;
      viewLinkButton.hidden = false;
      status.textContent = "Snapshot published. Open iCloud to copy its view-only link.";
    } catch (_) {
      if (attempt === request) status.textContent = "Couldn’t publish the view-only snapshot. Try again.";
    } finally {
      if (attempt === request) publishButton.disabled = false;
    }
  });
  viewLinkButton.addEventListener("click", () => {
    if (owned?.viewPrepared) void showInvitations(owned.viewer, owned.viewPrepared, viewLinkButton);
  });
  closeButton.addEventListener("click", () => { if (allowClose()) close(); });
  dialog.addEventListener("cancel", event => { if (!allowClose()) event.preventDefault(); });
  dialog.addEventListener("close", () => { if (!dialog.open) clearDialog(); });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && dialog.open && inputRow.hidden) void read(false);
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
      if (!dialog.open) dialog.showModal();
      input.focus();
    },
    openOwned(owner, prepared) {
      if (!allowClose()) return;
      clearDialog();
      owned = { owner, prepared };
      heading.textContent = "Share note";
      inputRow.hidden = true;
      submitButton.hidden = true;
      if (!dialog.open) dialog.showModal();
      void read(false);
    },
    close,
  };
}
