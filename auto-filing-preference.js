(function attachArborAutoFilingPreference(root, factory) {
  const api = factory("arbor.web.auto-filing.v1.");
  const suggestions = factory("arbor.web.suggest-folders.v1.");
  if (typeof module === "object" && module.exports) module.exports = api;
  else {
    root.ArborAutoFilingPreference = api;
    root.ArborFolderSuggestionPreference = suggestions;
  }
})(globalThis, function createArborAutoFilingPreference(STORAGE_PREFIX) {
  "use strict";

  const DEFAULT_ENABLED = true;

  function keyForAccount(accountID) {
    const account = String(accountID || "").trim();
    if (!account || account.length > 256) return "";
    return STORAGE_PREFIX + encodeURIComponent(account);
  }

  function read(storage, accountID) {
    const key = keyForAccount(accountID);
    if (!key || !storage || typeof storage.getItem !== "function") {
      return { available: false, enabled: false, source: "unavailable" };
    }
    try {
      const raw = storage.getItem(key);
      if (raw === null) return { available: true, enabled: DEFAULT_ENABLED, source: "default" };
      let value;
      try { value = JSON.parse(raw); }
      catch (_) { return { available: true, enabled: false, source: "invalid" }; }
      if (typeof value !== "boolean") return { available: true, enabled: false, source: "invalid" };
      return { available: true, enabled: value, source: "saved" };
    } catch (_) {
      return { available: false, enabled: false, source: "unavailable" };
    }
  }

  function write(storage, accountID, enabled) {
    const key = keyForAccount(accountID);
    if (!key || !storage || typeof storage.setItem !== "function" || typeof enabled !== "boolean") return false;
    try {
      storage.setItem(key, JSON.stringify(enabled));
      return true;
    } catch (_) {
      return false;
    }
  }

  return Object.freeze({
    contract: Object.freeze({
      storagePrefix: STORAGE_PREFIX,
      defaultEnabled: DEFAULT_ENABLED,
      version: 1
    }),
    keyForAccount: keyForAccount,
    read: read,
    write: write,
    isEnabledForAccount: function (storage, accountID) {
      const result = read(storage, accountID);
      return result.available && result.enabled;
    }
  });
});
