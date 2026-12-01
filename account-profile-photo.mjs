import { profilePhotoURL, prepareProfilePhoto } from "./profile-photo.mjs";

const zone = { zoneName: "ArborNoteVersionsV1" };
const recordType = "ArborMetadataState";
const recordName = "account-profile-photo-v1";
const field = "payloadJSON";
const missingRecord = new Set(["UNKNOWN_ITEM", "RECORD_NOT_FOUND", "NOT_FOUND"]);

export function createAccountProfilePhoto(client, current) {
  function checkCurrent() {
    if (!current()) throw new Error("The Apple account changed.");
  }

  async function lookup() {
    checkCurrent();
    let record;
    try {
      record = await client.lookupRecord(recordName, [field], zone);
    } catch (error) {
      checkCurrent();
      if (missingRecord.has(error.code) || error.code === "ZONE_NOT_FOUND") return { bytes: null, record: null };
      throw error;
    }
    checkCurrent();
    const payload = record.fields?.[field]?.value;
    if (record.recordName !== recordName || record.recordType !== recordType || !record.recordChangeTag
        || typeof payload !== "string" || payload.length > 33_000) {
      throw new Error("iCloud couldn’t read the profile photo.");
    }
    const { version, avatar } = JSON.parse(payload);
    if (version !== 1 || !profilePhotoURL(avatar)) throw new Error("iCloud couldn’t read the profile photo.");
    return { bytes: avatar, record };
  }

  return {
    async read() { return (await lookup()).bytes; },
    async save(bytes) {
      if (bytes !== null && !profilePhotoURL(bytes)) throw new TypeError("Invalid profile photo.");
      if (bytes !== null) {
        checkCurrent();
        await client.ensureRecordZone(zone);
      }
      const { record } = await lookup();
      if (bytes === null && !record) return;
      if (bytes === null) {
        const { records } = await client.modifyRecords([{
          operationType: "delete",
          record: { recordName, recordChangeTag: record.recordChangeTag },
        }], zone, true);
        if (records?.[0]?.recordName !== recordName || records[0].serverErrorCode) throw new Error("iCloud couldn’t remove the profile photo.");
      } else {
        const payload = JSON.stringify({ version: 1, avatar: bytes });
        if (record) await client.updateEncryptedStringRecord(recordType, recordName, field, payload, record.recordChangeTag, zone);
        else await client.createEncryptedStringRecord(recordType, recordName, field, payload, zone);
      }
      checkCurrent();
      if ((await lookup()).bytes !== bytes) throw new Error("iCloud couldn’t confirm the profile photo change.");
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

  async function run(operation, oncePerSession = false) {
    const account = getSession();
    if (!account) {
      clear();
      status.textContent = "Sign in to upload a profile photo.";
      return;
    }
    if (pending?.session === account.id || (oncePerSession && shownSession === account.id && loaded)) return;
    if (shownSession !== account.id) {
      clear();
      shownSession = account.id;
    }
    status.textContent = "";
    busy(true);
    const job = { session: account.id };
    pending = job;
    const current = () => job === pending && getSession()?.id === job.session;
    try {
      await operation(storeFor(account, current), current);
    } catch (_) {
      if (current()) status.textContent = "Couldn’t load the photo from iCloud. Reopen Account to try again.";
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
      } catch (_) {
        if (current()) status.textContent = "iCloud couldn’t confirm the change. Try again.";
      }
    });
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
        loaded = true;
      }
    }, oncePerSession),
  };
}
