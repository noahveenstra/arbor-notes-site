import { withCloudKitReason } from "./cloudkit-encrypted-web-services.mjs";
import { collaborationZoneName } from "./cloudkit-share-reader.mjs";
import { profilePhotoURL, prepareProfilePhoto } from "./profile-photo.mjs";

const recordType = "ArborCollaborativeProfile";
const photoSize = 96;
const missingRecord = new Set(["NOT_FOUND", "UNKNOWN_ITEM"]);

export function renderCollaboratorList(list, members) {
  list.replaceChildren();
  for (const { name, photo } of members) {
    const item = document.createElement("li");
    const avatar = document.createElement("span");
    avatar.className = "about-user-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = Array.from(name)[0]?.toLocaleUpperCase() || "";
    if (photo) {
      const image = document.createElement("img");
      image.alt = "";
      image.decoding = "async";
      image.src = photo;
      void image.decode().then(() => {
        if (avatar.isConnected && image.naturalWidth === photoSize && image.naturalHeight === photoSize) avatar.replaceChildren(image);
      }).catch(() => {});
    }
    item.append(avatar, document.createTextNode(name));
    list.appendChild(item);
  }
}

async function profileRecordName(noteID, accountID) {
  const bytes = new TextEncoder().encode(JSON.stringify([noteID, accountID]));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return "profile-" + Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function createSharedNoteProfiles({ client, share, accountID, currentSession }) {
  const { noteID, zoneID } = share;
  if (!accountID || zoneID?.zoneName !== collaborationZoneName || client.environment !== "production"
      || client.databaseScope !== (share.databaseScope || "shared")) {
    throw new TypeError("A private Production note share is required for profile photos.");
  }

  function checkCurrent() {
    if (!currentSession()) throw new Error("The shared note changed.");
  }

  function belongsTo(record, userID, name) {
    return record?.recordType === recordType && record.recordName === name && !record.deleted
      && !record.serverErrorCode && record.parent?.recordName === noteID
      && record.created?.userRecordName === userID;
  }

  function photoFor(record, userID, name) {
    if (!belongsTo(record, userID, name) || record.modified?.userRecordName !== userID) return "";
    return profilePhotoURL(record.fields?.avatar?.value);
  }

  return {
    async read(accountIDs) {
      const users = [...new Set(accountIDs.filter(Boolean))];
      const photos = new Map();
      for (let index = 0; index < users.length; index += 100) {
        const group = await Promise.all(users.slice(index, index + 100).map(async id => [await profileRecordName(noteID, id), id]));
        checkCurrent();
        const { records } = await client.lookupRecords(group.map(([name]) => name), zoneID, ["avatar"]);
        checkCurrent();
        const recordsByName = new Map((records || []).map(record => [record.recordName, record]));
        for (const [name, id] of group) {
          const photo = photoFor(recordsByName.get(name), id, name);
          if (photo) photos.set(id, photo);
        }
      }
      return photos;
    },

    async save(bytes) {
      if (share.permission !== "READ_WRITE") throw new Error("Edit access is required to share a profile photo.");
      if (bytes !== null && !profilePhotoURL(bytes)) throw new Error("Arbor couldn’t prepare that photo.");
      const name = await profileRecordName(noteID, accountID);
      checkCurrent();
      const { records } = await client.lookupRecords([name], zoneID, []);
      checkCurrent();
      const previous = records?.[0];
      const create = previous?.recordName === name && (missingRecord.has(previous.serverErrorCode) || previous.deleted);
      if (create && bytes === null) return;
      if (!create && (!belongsTo(previous, accountID, name) || !previous.recordChangeTag)) {
        throw new Error("iCloud couldn’t confirm your profile photo. Refresh and try again.");
      }
      const record = {
        recordName: name,
        recordType,
        ...(!create && { recordChangeTag: previous.recordChangeTag }),
        ...(bytes !== null && {
          parent: { recordName: noteID },
          fields: { avatar: { type: "BYTES", isEncrypted: true, value: bytes } },
        }),
      };
      const operationType = bytes === null ? "delete" : create ? "create" : "update";
      const result = (await client.modifyRecords([{ operationType, record }], zoneID, true)).records?.[0];
      checkCurrent();
      if (result?.recordName !== name || result.serverErrorCode) {
        throw Object.assign(new Error(withCloudKitReason("iCloud couldn’t save your profile photo (" + (result?.serverErrorCode || "BAD_REQUEST") + "). Refresh and try again.", result)), {
          code: result?.serverErrorCode, reason: result?.reason,
        });
      }
      const confirmed = (await client.lookupRecords([name], zoneID, ["avatar"])).records?.[0];
      checkCurrent();
      const matches = bytes === null
        ? confirmed?.recordName === name && (missingRecord.has(confirmed.serverErrorCode) || confirmed.deleted)
        : photoFor(confirmed, accountID, name) === profilePhotoURL(bytes);
      if (!matches) throw new Error("iCloud couldn’t confirm your photo change. Refresh to check it.");
    },
  };
}

export function bindSharedNoteProfiles(dialog) {
  const users = dialog.querySelector("#shared-note-users");
  const list = dialog.querySelector("#shared-note-user-list");
  const details = dialog.querySelector("#shared-note-photo");
  const use = dialog.querySelector("#shared-note-use-profile-photo");
  const input = dialog.querySelector("#shared-note-photo-file");
  const remove = dialog.querySelector("#shared-note-photo-remove");
  const status = dialog.querySelector("#shared-note-photo-status");
  let active;

  async function refresh(entry) {
    const photos = await entry.store.read([entry.accountID, ...entry.members.map(member => member.accountID)]).catch(() => new Map());
    if (active !== entry || !entry.current()) return;
    renderCollaboratorList(list, entry.members.map(member => ({ ...member, photo: photos.get(member.accountID) })));
    remove.hidden = !photos.has(entry.accountID);
  }

  async function save(getBytes, mode) {
    const entry = active;
    if (!entry?.editable || !entry.current() || input.disabled) return;
    input.disabled = remove.disabled = use.disabled = true;
    status.textContent = mode === "remove" ? "Removing photo from this note…" : "Saving photo in iCloud…";
    try {
      const bytes = await getBytes(entry);
      if (active !== entry || !entry.current()) return;
      if (mode === "profile" && !bytes) {
        status.textContent = "Upload a photo in Settings → Account first.";
        return;
      }
      await entry.store.save(bytes);
      if (active !== entry || !entry.current()) return;
      status.textContent = bytes ? "Photo saved." : "Photo removed.";
      await refresh(entry);
    } catch (error) {
      if (active === entry && entry.current()) {
        status.textContent = error?.operation === "records/modify" || !error?.message
          ? withCloudKitReason("iCloud couldn’t save your photo. Try again.", error) : withCloudKitReason(error.message, error);
      }
    } finally {
      if (active === entry) {
        input.value = "";
        input.disabled = remove.disabled = use.disabled = false;
      }
    }
  }

  input.addEventListener("change", () => {
    const file = input.files[0];
    if (file) void save(() => prepareProfilePhoto(file), "upload");
  });
  use.addEventListener("click", () => { void save(entry => entry.readProfilePhoto(), "profile"); });
  remove.addEventListener("click", () => { void save(() => null, "remove"); });
  return {
    open({ client, share, accountID, current, members, readProfilePhoto }) {
      const store = createSharedNoteProfiles({ client, share, accountID, currentSession: current });
      const entry = { store, accountID, members, current, readProfilePhoto, editable: share.permission === "READ_WRITE" };
      active = entry;
      users.hidden = members.length === 0;
      details.hidden = !entry.editable;
      renderCollaboratorList(list, members);
      void refresh(entry);
    },
    clear() {
      active = undefined;
      details.hidden = users.hidden = remove.hidden = true;
      details.open = false;
      input.value = "";
      input.disabled = remove.disabled = use.disabled = false;
      status.textContent = "";
      list.replaceChildren();
    },
  };
}
