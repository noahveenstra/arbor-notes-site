import { ArborShareAccessError, ArborShareInvitationPending, containerIdentifier, inspectArborShare, openArborShare } from "./cloudkit-share-reader.mjs";
import { CloudKitEncryptedWebServices } from "./cloudkit-encrypted-web-services.mjs?v=arb-441-fixed-length-upload-20261204";
import { createWebShareOwner, ownerAccessInterval, settleWithin, sharingFailureMessage } from "./cloudkit-share-owner.mjs";
import { bindSharedNoteEditor, paintSharedNoteBody } from "./shared-note-editor.mjs";
import { createSharedNoteOperations } from "./shared-note-operations.mjs";
import { createSharedNotePresence } from "./shared-note-presence.mjs";
import { bindOpeningEditor, openingProjection, stageOpeningDrafts } from "./shared-note-opening-editor.mjs";
import { readEditorDocument } from "./shared-note-document.mjs";
import { openSharedNoteReplica, prepareSharedNoteWorker, releaseSharedNoteWorker } from "./shared-note-engine.mjs";
import { ownerCheckpointCache } from "./shared-note-owner-cache.mjs";
import { createSharedNoteOutbox } from "./shared-note-outbox.mjs";
import { openSharedNoteSession } from "./shared-note-session.mjs";
import { bindSharedNoteProfiles } from "./shared-note-profiles.mjs";
import { createAccountProfilePhoto } from "./account-profile-photo.mjs";

const pollInterval = 2500;
const editSyncDelay = 250;
const accessCheckInterval = ownerAccessInterval;

export function createSharedNoteDialog({ currentSession, markdownHTML, enterInvitation, hasOpenInvitation, mount, onTitle }) {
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
  let resumingTab = false;
  let cacheOnLeave;
  let body;
  let binding;
  let attachments;
  let flushOnLeave;
  let opening;
  let retryOpen;
  const inviteSessions = new Map();
  let invitationTimer;
  function scheduleInvitationChecks() {
    clearTimeout(invitationTimer);
    if (inviteSessions.size && !document.hidden) invitationTimer = setTimeout(checkParkedInvitations, accessCheckInterval / 2);
  }
  function checkParkedInvitations() {
    const account = currentSession();
    if (account && !document.hidden) for (const [invite, previous] of inviteSessions) {
      if (invite === input.value && (page || openingLink)) continue;
      if (!hasOpenInvitation(invite) || previous.session !== account.id) {
        inviteSessions.delete(invite);
        continue;
      }
      if (previous.checking || Date.now() - previous.checkedAt < accessCheckInterval / 2) continue;
      previous.checking = true;
      inspectArborShare(account.container, invite).then(access => {
        if (inviteSessions.get(invite) !== previous) return;
        const share = previous.share;
        if (access.permission !== share.permission || access.noteID !== share.noteID ||
            access.zoneID.ownerRecordName !== share.zoneID.ownerRecordName) inviteSessions.delete(invite);
        else previous.checkedAt = Date.now();
      }).catch(error => {
        if (inviteSessions.get(invite) === previous && (error instanceof ArborShareAccessError || error instanceof ArborShareInvitationPending)) {
          inviteSessions.delete(invite);
        }
      }).finally(() => { previous.checking = false; });
    }
    scheduleInvitationChecks();
  }
  document.addEventListener("visibilitychange", checkParkedInvitations);
  function setPageStatus(text) {
    if (pageStatus.textContent !== text) pageStatus.textContent = text;
    feedback.hidden = !text;
  }

  function setStatus(text) {
    dialogStatus.textContent = text;
    if (page) setPageStatus(text);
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
  const viewLinkRow = document.getElementById("shared-note-view-link");
  const viewLinkInput = document.getElementById("shared-note-view-link-url");
  const copyViewLinkButton = document.getElementById("shared-note-copy-view-link");
  const shareUIWait = 20_000;
  let request = 0;
  let refreshing = false;
  let showingInvitations = false;
  let closeLive;
  let canCloseLive;
  let owned;

  function clearPreview(keepOwnerBody = false) {
    if (keepOwnerBody && opening) {
      clearTimeout(retryOpen);
      retry.hidden = true;
      return;
    }
    attachments?.close();
    attachments = null;
    closeLive?.();
    profiles.clear();
    closeLive = canCloseLive = null;
    binding = null;
    flushOnLeave = cacheOnLeave = null;
    clearTimeout(retryOpen);
    if (!keepOwnerBody) { opening?.close(); opening = null; }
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
    openingLink = resumingTab = false;
    owned = null;
    dismissSharingHost();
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
    viewLinkButton.disabled = false;
    viewLinkRow.hidden = true;
    viewLinkInput.value = "";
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
    if ((!opening || opening.ready()) && (!canCloseLive || canCloseLive()) && !publishButton.disabled) return true;
    const message = "Keep this tab open while Arbor saves the last edit.";
    if (page) setPageStatus(message);
    else dialogStatus.textContent = message;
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
    const invitation = !owned && inviteSessions.get(input.value);
    const saveCheckpoint = cache ? snapshot => cache.save(pointer, snapshot)
      : invitation && (snapshot => { invitation.share = { ...share, snapshot }; });
    let live, initialSnapshot;
    for (;;) {
      if (!isCurrent()) return false;
      const version = opening?.revision;
      if (opening) {
        await opening.settle();
        if (!isCurrent()) return false;
        if (!opening.ready()) { await new Promise(resolve => setTimeout(resolve, 30)); continue; }
        const drafts = await outbox.drafts();
        share.snapshot = await stageOpeningDrafts(share, outbox, drafts, isCurrent, operations);
      }
      if (!isCurrent()) return false;
      live = await openSharedNoteSession({ share, operations, outbox, currentSession: isCurrent, saveCheckpoint });
      initialSnapshot = await live.snapshot().catch(error => { live.close(); throw error; });
      if (!isCurrent()) { live.close(); return false; }
      if (!opening || (version === opening.revision && opening.ready())) break;
      live.close();
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    const reuseBody = Boolean(opening);
    const handoff = opening?.handoff(initialSnapshot);
    opening?.close();
    opening = null;
    let timer;
    let syncing = false;
    let dirty = false;
    let storageError = false;
    let lastAccessCheck = share.verifiedAt ?? Date.now();
    if (!reuseBody) body = mount(editable);
    const editor = bindSharedNoteEditor({
      element: body,
      title,
      cursors,
      session: live, onTitle, undoAttachment: () => attachments?.undoIfLatest(),
      editable,
      onLocalChange() {
        attachments?.textChanged();
        dirty = true;
        schedule(editSyncDelay);
      },
      onStorageError() {
        storageError = true;
        setPageStatus("An edit is waiting to be saved. Keep this tab open.");
        schedule(editSyncDelay);
      },
    });
    closeLive = () => {
      window.clearTimeout(timer);
      editor.close();
      live.close();
    };
    canCloseLive = () => editor.canClose() && (!attachments || attachments.canLeave());
    binding = editor;
    const owner = owned?.owner;
    const invite = input.value;
    const verifyAccess = () => owner ? owner.findRoot(share.noteID) : inspectArborShare(account.container, invite);
    if (window.ARBOR_CLOUDKIT_CONFIG?.sharedNoteAttachments === true) {
      const [{ sharedAttachments }, { bindSharedAttachments }] = await Promise.all([
        import("./attachments/shared.mjs"), import("./attachments/shared-editor.mjs"),
      ]);
      if (!isCurrent()) return false;
      // Guard requests even if they wait behind an earlier account's request.
      const assetClient = new CloudKitEncryptedWebServices({
        containerIdentifier, environment: "production", databaseScope: client.databaseScope, apiToken: account.apiToken,
        authTokenStore: account.transport.authTokenStore,
        fetchImpl: (url, init) => account.transport.fetchForSession(url, init, isCurrent),
      });
      const store = sharedAttachments({ client: assetClient, share, account: account.accountID, current: isCurrent, verifyAccess });
      attachments = bindSharedAttachments({ body, share, account: account.accountID, store, live, current: isCurrent, notice: setPageStatus });
    }
    cacheOnLeave = live.saveCheckpoint;
    flushOnLeave = editable ? () => queueDelivery(account, share, owner, invite) : null;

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
          if (invitation) invitation.checkedAt = lastAccessCheck;
        }
        await live.sync(editor);
        if (!isCurrent()) return;
        storageError = false;
        editor.resumeStorage();
        if (!dirty) setPageStatus(editable ? "" : "View only");
        void attachments?.refresh();
        await syncPresence();
      } catch (error) {
        if (!isCurrent()) return;
        if (error instanceof ArborShareAccessError) {
          inviteSessions.delete(input.value);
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
        if (!storageError) setPageStatus("iCloud sync paused. Arbor will retry.");
      } finally {
        syncing = false;
        schedule(dirty && !hadPending ? editSyncDelay : pollInterval);
      }
    }

    try {
      if (handoff?.body) body.focus({ preventScroll: true });
      editor.paint(initialSnapshot, handoff?.body);
      if (handoff?.title) { title.focus({ preventScroll: true }); title.setSelectionRange(...handoff.title); }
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
      prepareSharedNoteWorker();
      setStatus(editable ? "" : "View only");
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

  const deliveries = new Map();
  function queueDelivery(account, share, owner, invite) {
    const key = JSON.stringify([account.id, share.zoneID.ownerRecordName, share.noteID]);
    const previous = deliveries.get(key);
    if (previous) { previous.again = true; return; }
    const slot = { again: true };
    deliveries.set(key, slot);
    const current = () => sharedAccountIsCurrent(account) && deliveries.get(key) === slot;
    async function drain() {
      try {
        const outbox = createSharedNoteOutbox({ indexedDB, accountID: account.accountID,
          ownerRecordName: share.zoneID.ownerRecordName, noteID: share.noteID, currentSession: current });
        while (current() && slot.again) {
          slot.again = false;
          const drafts = owner ? await outbox.drafts() : [];
          if (!drafts.length && !(await outbox.list()).length) continue;
          const cache = owner && ownerCheckpointCache(indexedDB, account.accountID, share.noteID, current);
          const cached = cache && await cache.read().catch(() => null);
          const verified = owner ? await owner.open(share.noteID, cached) : await inspectArborShare(account.container, invite);
          if (!current() || !verified || verified.permission !== "READ_WRITE" || verified.noteID !== share.noteID ||
              verified.zoneID.ownerRecordName !== share.zoneID.ownerRecordName) break;
          const operations = createSharedNoteOperations({ ...verified, client: cloudKitClient(account, verified.databaseScope || "shared"), currentSession: current });
          if (drafts.length) {
            const snapshot = await stageOpeningDrafts(verified, outbox, drafts, current, operations);
            await cache.save(verified.root.fields.currentSnapshotRecordName.value, snapshot);
          }
          for (const edit of await outbox.list()) {
            if (await operations.append(edit) === edit.id) await outbox.acknowledge(edit);
          }
        }
      } catch (error) {
        if (current() && !(error instanceof ArborShareAccessError)) {
          slot.again = true;
          slot.timer = setTimeout(drain, 15000);
          return;
        }
      }
      if (deliveries.get(key) === slot) deliveries.delete(key);
    }
    void drain();
  }

  async function openOwnerDraft(context, session, cached, isCurrent) {
    const current = () => owned === context && page && sharedAccountIsCurrent(session);
    const outbox = createSharedNoteOutbox({ indexedDB, accountID: session.accountID,
      ownerRecordName: session.accountID, noteID: context.prepared.noteID, currentSession: current });
    const drafts = await outbox.drafts();
    if (!isCurrent()) return;
    let snapshot = cached?.snapshot || context.source || drafts[0]?.base;
    if (!snapshot) return;
    if (cached?.snapshot?.stateUpdate) {
      const pending = await outbox.list();
      if (pending.length) {
        const replica = await openSharedNoteReplica({ noteID: context.prepared.noteID, checkpoint: snapshot.stateUpdate,
          replay: pending.map(edit => edit.update) });
        try { snapshot = await replica.snapshot(); } finally { replica.close(); }
      }
    }
    if (!isCurrent()) return;
    if (drafts.length) snapshot = openingProjection(snapshot, drafts);
    body = mount(true);
    title.value = snapshot.title;
    onTitle(title.value);
    paintSharedNoteBody(body, snapshot.bodyDelta);
    opening = bindOpeningEditor(body, title, outbox, () => setStatus("This browser couldn’t save your edit. Keep this tab open."));
    flushOnLeave = () => queueDelivery(session, { noteID: context.prepared.noteID,
      zoneID: { ownerRecordName: session.accountID } }, context.owner, "");
  }

  async function read(accept) {
    const session = currentSession();
    if (!session || refreshing || (!openingLink && !page && !dialog.open) || (!opening && !allowClose())) return;
    const attempt = ++request;
    const isCurrent = () => attempt === request && (openingLink || page || dialog.open) && currentSession()?.id === session.id;
    refreshing = true;
    clearPreview(Boolean(owned));
    submitButton.disabled = true;
    refreshButton.disabled = true;
    if (owned) {
      dialogStatus.textContent = "Opening sharing options…";
      setPageStatus("");
    } else setStatus("Checking access in iCloud…");
    try {
      let cached;
      if (owned) {
        owned.cache = ownerCheckpointCache(window.indexedDB, session.accountID, owned.prepared.noteID, isCurrent);
        cached = await owned.cache.read().catch(() => null);
        if (!isCurrent()) return;
        if (!opening) await openOwnerDraft(owned, session, cached, isCurrent).catch(() => {});
        if (!isCurrent()) return;
      }
      const previous = !owned && inviteSessions.get(input.value);
      const warm = resumingTab && previous && previous.session === session.id && Date.now() - previous.checkedAt < accessCheckInterval;
      const returning = resumingTab;
      resumingTab = false;
      let invitationPointer;
      let result = owned
        ? await owned.owner.open(owned.prepared.noteID, cached)
        : warm ? { ...previous.share, verifiedAt: previous.checkedAt }
        : await openArborShare(session.container, input.value, {
          accept, cached: returning && previous?.session === session.id ? previous : null,
          onCheckpoint(pointer) { invitationPointer = pointer; },
        });
      if (!isCurrent()) return;
      if (!result) throw new Error("iCloud could not load the owner’s shared note.");
      if (!page) {
        if (!await enterInvitation(input.value, result.snapshot.title) || !isCurrent()) return;
        page = true;
        openingLink = false;
        if (dialog.open) dialog.close();
      }
      if (owned) {
        owned.prepared = result;
        const pointer = result.root.fields.currentSnapshotRecordName.value;
        if (pointer !== cached?.pointer) await owned.cache.save(pointer, result.snapshot).catch(() => {});
        if (!isCurrent()) return;
      } else if (!warm && !result.publishedView) {
        inviteSessions.set(input.value, { share: result, pointer: invitationPointer, session: session.id, checkedAt: Date.now() });
        scheduleInvitationChecks();
      }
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
      if (!live && opening) throw new Error("Waiting for the shared replica.");
      if (!live) {
        body = mount(false);
        title.value = result.snapshot.title || "";
        onTitle(title.value);
        retry.hidden = false;
        if (result.publishedView || result.snapshot.bodyDelta.length || !result.snapshot.bodyMarkdown) paintSharedNoteBody(body, result.snapshot.bodyDelta);
        else body.innerHTML = markdownHTML(result.snapshot.bodyMarkdown, false);
        if (result.publishedView) {
          if (result.snapshot.publishedFiles?.length) {
            const [{ publishedAttachments }, { bindSharedAttachments }] = await Promise.all([
              import("./attachments/published.mjs"), import("./attachments/shared-editor.mjs"),
            ]);
            if (!isCurrent()) return;
            const store = publishedAttachments({ database: session.container.sharedCloudDatabase, share: result, current: isCurrent,
              verifyAccess: () => inspectArborShare(session.container, input.value) });
            attachments = bindSharedAttachments({ body, share: result, account: session.accountID, store,
              live: { resolve: async position => position }, current: isCurrent, notice: setPageStatus });
            void attachments.refresh();
          }
          setStatus("View only · Latest published snapshot");
        } else {
          setStatus(result.permission === "READ_WRITE" ? "Editing is temporarily unavailable. Showing a saved copy." : "View only · Saved snapshot");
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
      if (error instanceof ArborShareAccessError || error instanceof ArborShareInvitationPending) inviteSessions.delete(input.value);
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
      if (opening) {
        setStatus("Editing locally · waiting for iCloud");
        retryOpen = setTimeout(() => { if (isCurrent()) void read(false); }, pollInterval);
      } else setStatus(owned ? "Couldn’t load this shared note from iCloud."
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
  function openSharingHost() {
    invitationHost.hidden = false;
    invitationHost.style.display = "";
    if (!invitationHost.open) invitationHost.showModal();
  }
  function dismissSharingHost() {
    invitationHost.replaceChildren();
    document.querySelectorAll(".cloudkit-sharing-ui").forEach(node => node.remove());
    invitationHost.style.display = "none";
    try { if (invitationHost.open) invitationHost.close(); } catch { /* The top layer can keep a closed dialog. */ }
    invitationHost.removeAttribute("open");
    invitationHost.hidden = true;
  }
  function shareUITimeout() {
    const error = new Error("The iCloud sharing window did not open.");
    error.code = "SHARE_UI_TIMEOUT";
    error.ckErrorCode = "SHARE_UI_TIMEOUT";
    error.reason = "The iCloud sharing window did not open.";
    return error;
  }
  async function writeClipboard(value) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      return false;
    }
  }
  function showViewLink(url) {
    viewLinkRow.hidden = false;
    viewLinkInput.value = url;
  }
  async function publishSnapshot(context, attempt) {
    const snapshot = await context.snapshot();
    const publication = await attachments?.publication();
    if (attempt !== request || owned !== context) return null;
    context.viewPrepared = await context.viewer.prepare(context.prepared.noteID, {
      title: snapshot.title, bodyPlainText: snapshot.bodyPlainText,
      bodyMarkdown: snapshot.bodyPlainText, bodyDelta: snapshot.bodyDelta,
    }, publication);
    if (attempt !== request || owned !== context) return null;
    viewLinkButton.hidden = false;
    return context.viewPrepared;
  }
  async function showInvitations(owner, prepared, trigger) {
    if (!currentSession() || showingInvitations || !prepared) return;
    const attempt = request;
    showingInvitations = true;
    try {
      const ready = await owner.prepareInvitation(prepared);
      if (attempt !== request) return;
      openSharingHost();
      await settleWithin(owner.showInvitations(ready, invitationHost), shareUIWait, shareUITimeout);
    } catch (error) {
      if (attempt === request) dialogStatus.textContent = sharingFailureMessage("Couldn’t open iCloud sharing", error);
    } finally {
      showingInvitations = false;
      dismissSharingHost();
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
    viewLinkButton.disabled = true;
    dialogStatus.textContent = "Publishing a view-only snapshot…";
    try {
      const prepared = await publishSnapshot(context, attempt);
      if (prepared && attempt === request && owned === context) {
        dialogStatus.textContent = "Snapshot published. Get the view-only link to copy it.";
      }
    } catch (error) {
      if (attempt === request) dialogStatus.textContent = sharingFailureMessage("Couldn’t publish the view-only snapshot", error);
    } finally {
      if (attempt === request) {
        publishButton.disabled = false;
        viewLinkButton.disabled = false;
      }
    }
  });
  viewLinkButton.addEventListener("click", async () => {
    const context = owned;
    if (!context?.viewer || viewLinkButton.disabled || publishButton.disabled) return;
    const attempt = request;
    viewLinkButton.disabled = true;
    publishButton.disabled = true;
    dialogStatus.textContent = "Getting the view-only link…";
    try {
      if (!context.viewPrepared) {
        if (!context.snapshot) throw new Error("Publish a view-only snapshot first.");
        const prepared = await publishSnapshot(context, attempt);
        if (!prepared) return;
      }
      const url = await context.viewer.viewOnlyLink(context.viewPrepared);
      if (attempt !== request || owned !== context) return;
      showViewLink(url);
      const copied = await writeClipboard(url);
      if (attempt !== request || owned !== context) return;
      dialogStatus.textContent = copied
        ? "View-only link copied."
        : "View-only link ready. Copy it if the clipboard is blocked.";
    } catch (error) {
      if (attempt === request) dialogStatus.textContent = sharingFailureMessage("Couldn’t open iCloud sharing", error);
    } finally {
      if (attempt === request) {
        viewLinkButton.disabled = false;
        publishButton.disabled = false;
      }
    }
  });
  copyViewLinkButton.addEventListener("click", async () => {
    const url = viewLinkInput.value;
    if (!url) return;
    const copied = await writeClipboard(url);
    dialogStatus.textContent = copied
      ? "View-only link copied."
      : "View-only link ready. Copy it if the clipboard is blocked.";
  });
  viewLinkInput.addEventListener("focus", () => viewLinkInput.select());
  closeButton.addEventListener("click", () => { if (!publishButton.disabled) dialog.close(); });
  dialog.addEventListener("cancel", event => { if (publishButton.disabled) event.preventDefault(); });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    if (page) dialogStatus.textContent = "";
    else clearDialog();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && page && !binding && !refreshing) void read(false);
  });
  window.addEventListener("beforeunload", event => {
    if ((canCloseLive && !canCloseLive()) || (opening && !opening.ready())) {
      event.preventDefault();
      event.returnValue = true;
    }
  });
  window.addEventListener("pagehide", () => { close(); releaseSharedNoteWorker(); });

  return {
    open(invite) {
      if (!allowClose()) return;
      clearDialog();
      input.value = invite;
      if (invite) {
        openingLink = true;
        return read(false);
      } else {
        if (!dialog.open) dialog.showModal();
        input.focus();
      }
    },
    cancelOpeningLink() { if (openingLink && !dialog.open) close(); },
    openAccepted(invite) {
      clearDialog();
      resumingTab = true;
      input.value = invite;
      openingLink = true;
      void read(false);
    },
    openOwned(owner, prepared) {
      if (!allowClose()) return;
      clearDialog();
      page = true;
      const selected = document.getElementById("note-body");
      const source = selected?.dataset.ownerFull === "true"
        ? { title: title.value, bodyDelta: readEditorDocument(selected).delta.ops } : null;
      owned = { owner, prepared, source };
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
    renderAttachmentIndex: host => attachments?.renderIndex(host),
    change: () => (opening || binding)?.change(),
    undoRedo: direction => opening ? document.execCommand(direction) : binding?.undoRedo(direction),
    canLeave: allowClose,
    async prepareToLeave() {
      // Drain the worker and IndexedDB before releasing the editor. A durable
      // outbox can be reopened if iCloud is offline.
      if (opening) await opening.settle().catch(() => {});
      for (let n = 0; canCloseLive && !canCloseLive() && n < 100; n++) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      if (!allowClose()) return false;
      await cacheOnLeave?.().catch(() => {});
      if (!allowClose()) return false;
      flushOnLeave?.();
      return allowClose();
    },
    reset() {
      close();
      releaseSharedNoteWorker();
      inviteSessions.clear();
      clearTimeout(invitationTimer);
      for (const slot of deliveries.values()) clearTimeout(slot.timer);
      deliveries.clear();
    },
    close,
  };
}
