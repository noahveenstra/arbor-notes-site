// The editor never receives this token or an Apple database. The callback
// window is separate so importing never navigates away from the account page.
import { appleChallenge } from "../apple-handoff.mjs";
import { CloudKitEncryptedWebServices } from "../cloudkit-encrypted-web-services.mjs";
import { installTransfer } from "./dialog.mjs";

const container = "iCloud.com.noahveenstra.arbor";
const allowed = new Map([
  ["users/current", "GET"], ["zones/list", "GET"],
  ["records/lookup", "POST"], ["changes/zone", "POST"]
]);

async function authorize(config, signal) {
  const callback = new URL("./auth-callback.html", document.baseURI);
  const popup = window.open("about:blank", "_blank", "popup,width=540,height=720");
  if (!popup) throw new Error("Popup unavailable");
  let watch;
  try {
    // The callback navigation's token must be scrubbed by Arbor's active
    // worker rather than forwarded to the static site.
    const registration = await navigator.serviceWorker?.getRegistration(callback.href);
    if (registration?.active?.scriptURL !== new URL("./sw.js", document.baseURI).href) {
      throw Object.assign(new Error("Callback unavailable"), { code: "SHELL" });
    }
    const url = await appleChallenge(config, signal);
    signal.throwIfAborted();
    return await new Promise((resolve, reject) => {
      const deadline = Date.now() + 600_000;
      watch = setInterval(() => {
        if (popup.closed || Date.now() > deadline) cancel();
      }, 500);
      function cancel() { reject(new Error("Sign-in canceled")); }
      signal.addEventListener("abort", cancel, { once: true });
      function finish(source, token) {
        if (signal.aborted || Date.now() > deadline || source !== popup || source.closed ||
            source.top !== source || source.opener !== window || source.location.href !== callback.href ||
            typeof token !== "string" || !token || token.length > 4096 || /[\s\u0000-\u001f\u007f]/u.test(token)) return false;
        resolve(token);
        return true;
      }
      window.arborFinishReconnect = finish;
      popup.location.replace(url);
    });
  } finally {
    clearInterval(watch);
    delete window.arborFinishReconnect;
    if (!popup.closed) popup.close();
  }
}

export async function importFromICloud({ signal, onClose, onVerified }) {
  const config = window.arborImportConfig;
  if (location.origin !== "https://notes.usearbor.app" || window.top !== window ||
      config?.environment !== "production" || config.containerIdentifier !== container || !config.apiToken) {
    throw new Error("Import unavailable");
  }
  let token = await authorize(config, signal);
  const current = () => !signal.aborted && Boolean(token) && window.arborLegacyProfileCurrent();
  signal.addEventListener("abort", () => { token = null; }, { once: true });
  const source = new CloudKitEncryptedWebServices({
    containerIdentifier: container, environment: "production", apiToken: config.apiToken,
    databaseScope: "private", authorizeAssetRelay: false,
    authTokenStore: {
      getToken: id => current() && id === container ? token : null,
      putToken: (id, next) => { if (current() && id === container) token = next; }
    },
    fetchImpl(url, init) {
      const target = new URL(url);
      const prefix = "/database/1/" + container + "/production/private/";
      if (!current() || target.origin !== "https://api.apple-cloudkit.com" || !target.pathname.startsWith(prefix) ||
          allowed.get(target.pathname.slice(prefix.length)) !== init.method) throw new Error("Read-only source");
      return fetch(url, { ...init, signal, credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" });
    }
  });
  const { userRecordName: owner } = await source.request("users/current", undefined, "GET");
  if (!current() || typeof owner !== "string" || !owner.trim() || owner === "_defaultOwner") throw new Error("Missing owner");
  const client = Object.freeze({
    databaseScope: "private",
    lookupRecords: source.lookupRecords.bind(source),
    listRecordZones: source.listRecordZones.bind(source),
    fetchRecordZoneChanges: source.fetchRecordZoneChanges.bind(source)
  });
  const transfer = installTransfer({
    current, client, ownerRecordName: owner, sourceName: () => owner, verifiedCopy: onVerified,
    blocker: () => window.arborLegacyDraftsPending()
      ? "Unsynced iCloud drafts remain in this browser. They are safe here but aren’t included in an import. Preserve those edits before importing from another browser."
      : "",
    onDismiss: onClose
  });
  signal.addEventListener("abort", () => transfer.dispose(), { once: true });
  transfer.open();
}
