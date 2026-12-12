// Run before any preference, account or draft reads. A setup sample uses
// the app's own renderers with a separate, disposable browsing context.
if (window.parent !== window && new URLSearchParams(location.search).get("preview") === "setup") {
  function temporaryStorage() {
    const data = new Map();
    return {
      get length() { return data.size; },
      key: index => [...data.keys()][index] ?? null,
      getItem: key => data.get(String(key)) ?? null,
      setItem: (key, value) => { data.set(String(key), String(value)); },
      removeItem: key => { data.delete(String(key)); },
      clear: () => data.clear()
    };
  }
  Object.defineProperties(window, {
    localStorage: { value: temporaryStorage() },
    sessionStorage: { value: temporaryStorage() },
    indexedDB: { value: undefined },
    BroadcastChannel: { value: undefined }
  });
  window.addEventListener("storage", event => event.stopImmediatePropagation(), true);
  window.arborSetupSample = true;
}

(function () {
  "use strict";

  var theme = "system";
  var uiScale = "100";
  var interfaceMaterial = "glass";
  try {
    var stored = JSON.parse(localStorage.getItem("arbor.web.appearance.v1") || "null");
    if (stored && (stored.theme === "light" || stored.theme === "dark" || stored.theme === "system")) theme = stored.theme;
    if (stored && stored.glass && stored.glass.enabled === false) interfaceMaterial = "classic";
    if (stored && Number(stored.uiScaleVersion) === 2 && ["80", "90", "100", "115"].includes(stored.uiScale)) {
      uiScale = stored.uiScale;
    } else if (stored) {
      uiScale = ({ "90": "80", "100": "100", "110": "100", "125": "115" })[stored.uiScale] || "100";
    }
  } catch (error) {}

  var root = document.documentElement;
  root.dataset.uiScale = uiScale;
  root.dataset.interfaceMaterial = interfaceMaterial;
  if (theme === "light" || theme === "dark") root.setAttribute("data-theme", theme);
  else root.removeAttribute("data-theme");
  if (theme === "system") return;

  var dark = theme === "dark" || window.matchMedia("(prefers-color-scheme: dark)").matches;
  var color = dark ? "#141414" : "#f4f4f4";
  ["theme-color-light", "theme-color-dark"].forEach(function (id) {
    var meta = document.getElementById(id);
    if (!meta) return;
    meta.setAttribute("content", color);
    meta.removeAttribute("media");
  });
})();

// The bootstrap itself cannot report a failed download.
document.addEventListener("DOMContentLoaded", function () {
  if (typeof startApp === "function") return;
  document.getElementById("shell-boot-error").hidden = false;
  document.getElementById("shell-boot-retry").addEventListener("click", function () { window.location.reload(); });
});
