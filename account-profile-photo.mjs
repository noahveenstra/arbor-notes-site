import { withCloudKitReason } from "./cloudkit-encrypted-web-services.mjs";
import { profilePhotoURL, prepareProfilePhoto } from "./profile-photo.mjs";

const zone = { zoneName: "ArborNoteVersionsV1" };
const recordType = "ArborMetadataState";
const recordName = "account-profile-photo-v1";
const field = "payloadJSON";
const nativeZone = { zoneName: "ArborPrivateProfile-v1" };
const missingRecord = new Set(["UNKNOWN_ITEM", "RECORD_NOT_FOUND", "NOT_FOUND", "ZONE_NOT_FOUND"]);

export function createAccountProfilePhoto(client, current, accountID) {
  if (client.databaseScope !== "private" || typeof accountID !== "string" || !accountID) {
    throw new TypeError("A signed-in private account is required.");
  }
  function checkCurrent() {
    if (!current()) throw new Error("The Apple account changed.");
  }

  async function fetchRecord(name, keys, recordZone, type) {
    checkCurrent();
    let record;
    try {
      record = await client.lookupRecord(name, keys, recordZone);
    } catch (error) {
      checkCurrent();
      if (missingRecord.has(error.code)) return null;
      throw error;
    }
    checkCurrent();
    if (record.recordName !== name || record.recordType !== type || !record.recordChangeTag) {
      throw new Error("iCloud couldn’t read the profile photo.");
    }
    return record;
  }

  async function readPhotos() {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(accountID));
    const nativeName = "profile-photo-" + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
    const [web, native] = await Promise.all([
      fetchRecord(recordName, [field], zone, recordType),
      fetchRecord(nativeName, ["avatar"], nativeZone, "ArborCollaborativeProfile"),
    ]);
    checkCurrent();
    let bytes = null;
    if (native && (!web || (native.modified?.timestamp ?? 0) > (web.modified?.timestamp ?? 0))) {
      bytes = native.fields?.avatar?.value ?? null;
    } else if (web) {
      const payload = web.fields?.[field]?.value;
      if (typeof payload !== "string" || payload.length > 33_000) throw new Error("Invalid profile photo record.");
      const { version, avatar } = JSON.parse(payload);
      if (version !== 1) throw new Error("Invalid profile photo version.");
      bytes = avatar;
    }
    if (bytes !== null && !profilePhotoURL(bytes)) throw new Error("Invalid profile photo.");
    return { web, bytes };
  }

  return {
    async read() { return (await readPhotos()).bytes; },
    async save(bytes) {
      if (bytes !== null && !profilePhotoURL(bytes)) throw new TypeError("Invalid profile photo.");
      const { web, bytes: previous } = await readPhotos();
      if (bytes === null && previous === null) return;
      if (!web) await client.ensureRecordZone(zone);
      checkCurrent();
      // A timestamped removal also supersedes an older private iPhone upload.
      const payload = JSON.stringify({ version: 1, avatar: bytes });
      if (web) await client.updateEncryptedStringRecord(recordType, recordName, field, payload, web.recordChangeTag, zone);
      else await client.createEncryptedStringRecord(recordType, recordName, field, payload, zone);
      checkCurrent();
      if ((await readPhotos()).bytes !== bytes) throw new Error("iCloud couldn’t confirm the profile photo change.");
    },
  };
}

export function bindAccountProfilePhoto(row, getSession, storeFor, onPhoto) {
  const input = row.querySelector("input");
  const choose = row.querySelector("#settings-profile-photo-choose");
  const remove = row.querySelector("#settings-profile-photo-remove");
  const image = row.querySelector("img");
  const status = row.querySelector("#settings-profile-photo-status");
  let pending;
  let shownSession;
  let loaded = false;
  const readFailure = "Couldn’t load the photo from iCloud. Reopen Account to try again.";

  function showPhoto(bytes) {
    const url = profilePhotoURL(bytes);
    image.hidden = !url;
    if (url) image.src = url;
    else image.removeAttribute("src");
    remove.hidden = !url;
    choose.textContent = url ? "Change photo" : "Upload photo";
    onPhoto(url);
  }

  function busy(value) {
    choose.disabled = remove.disabled = value;
  }

  function clear() {
    pending = null;
    shownSession = null;
    loaded = false;
    input.value = "";
    status.textContent = "";
    showPhoto(null);
    busy(true);
  }

  async function run(operation, { write = false, oncePerSession = false } = {}) {
    const account = getSession();
    if (!account) {
      clear();
      status.textContent = "Sign in to upload a profile photo.";
      return;
    }
    if (oncePerSession && shownSession === account.id && loaded) return;
    // A file chosen while a refresh is reading still belongs to the user.
    // Replacing the read job makes its late response fail the current() check.
    if (pending?.session === account.id && (!write || pending.write)) return;
    if (shownSession !== account.id) {
      clear();
      shownSession = account.id;
    }
    busy(true);
    const job = { session: account.id, write };
    pending = job;
    const current = () => job === pending && getSession()?.id === job.session;
    try {
      await operation(storeFor(account, current), current);
    } catch (_) {
      if (current()) status.textContent = readFailure;
    } finally {
      if (current()) {
        pending = null;
        input.value = "";
        busy(false);
      }
    }
  }

  function update(file) {
    void run(async (store, current) => {
      status.textContent = file ? "Saving photo in iCloud…" : "Removing photo from iCloud…";
      let bytes = null;
      if (file) {
        try { bytes = await prepareProfilePhoto(file); }
        catch (error) { if (current()) status.textContent = error.message; return; }
      }
      if (!current()) return;
      try {
        await store.save(bytes);
        if (!current()) return;
        showPhoto(bytes);
        loaded = true;
        status.textContent = bytes ? "Profile photo saved." : "Profile photo removed.";
      } catch (error) {
        if (current()) status.textContent = withCloudKitReason("iCloud couldn’t confirm the change. Try again.", error);
      }
    }, { write: true });
  }

  choose.addEventListener("click", () => input.click());
  input.addEventListener("change", () => { if (input.files[0]) update(input.files[0]); });
  remove.addEventListener("click", () => update(null));

  return {
    clear,
    refresh: (oncePerSession) => run(async (store, current) => {
      const bytes = await store.read();
      if (current()) {
        showPhoto(bytes);
        if (status.textContent === readFailure) status.textContent = "";
        loaded = true;
      }
    }, { oncePerSession }),
  };
}
