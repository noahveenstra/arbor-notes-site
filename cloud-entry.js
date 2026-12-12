// Run before preferences, caches and any external scripts. Never put a
// collaboration key or an enrollment code in server-visible URL parameters.
(() => {
  "use strict";
  const url = new URL(location.href);
  const share = url.hash.startsWith("#arbor-share=");
  const fragment = share ? url.hash.slice("#arbor-share=".length) : "";
  if (share) history.replaceState(null, "", url.pathname + url.search);
  const production = url.origin === "https://notes.usearbor.app";
  const preview = url.searchParams.get("preview");
  if (["sample","large"].includes(preview) || (preview === "setup" && window.top !== window)) return;
  if (!production && url.searchParams.get("cloud-library") !== "1") return;
  if (share && /^[A-Za-z0-9_-]{1,1024}$/.test(fragment)) {
    Object.defineProperty(window, "arborPendingCloudShare", {value:fragment,configurable:true,writable:true});
  }
  if (!production) return;
  // Fail closed before loading any account preferences. No query or legacy
  // invitation selects the iCloud editor on the Notes origin.
  window.arborCloudEntry = "blocked";
  if (window.top !== window) return;
  if (url.hash === "#share" || url.hash.startsWith("#share=")) {
    history.replaceState(null, "", url.pathname + url.search);
    window.arborLegacyShare = true;
  }
  const prefix = "arborCloud.v1/";
  const stores = [window.localStorage,window.sessionStorage];
  function scoped(storage) {
    const keys = () => Object.keys(storage).filter(k=>k.startsWith(prefix)).map(k=>k.slice(prefix.length));
    const methods = {
      getItem: key => storage.getItem(prefix+key),
      setItem: (key,value) => storage.setItem(prefix+key,value),
      removeItem: key => storage.removeItem(prefix+key),
      clear: () => keys().forEach(key=>storage.removeItem(prefix+key)),
      key: index => keys()[index] ?? null
    };
    return new Proxy(Object.create(null), {
      get(_,key) {
        if (key==="length") return keys().length;
        if (typeof key==="symbol") return undefined;
        return Object.hasOwn(methods,key) ? methods[key] : methods.getItem(key) ?? undefined;
      },
      set(_,key,value) { methods.setItem(key,value); return true; },
      has(_,key) { return Object.hasOwn(methods,key) || methods.getItem(key)!==null; },
      deleteProperty(_,key) { methods.removeItem(key); return true; },
      ownKeys:keys,
      getOwnPropertyDescriptor(_,key) {
        if (methods.getItem(key)!==null) return {value:methods.getItem(key),enumerable:true,configurable:true,writable:true};
      }
    });
  }
  const db = window.indexedDB;
  const isolatedDB = {
    open:(name,...args)=>db.open(prefix+name,...args),
    deleteDatabase:name=>db.deleteDatabase(prefix+name),
    cmp:db.cmp.bind(db)
  };
  if (db.databases) isolatedDB.databases=async()=> (await db.databases())
    .filter(info=>info.name?.startsWith(prefix)).map(info=>({...info,name:info.name.slice(prefix.length)}));
  Object.defineProperties(window,{
    localStorage:{value:scoped(stores[0])},
    sessionStorage:{value:scoped(stores[1])},
    indexedDB:{value:isolatedDB}
  });
  window.addEventListener("storage",event=>{
    if (!event.key?.startsWith(prefix)) {event.stopImmediatePropagation(); return;}
    Object.defineProperty(event,"key",{value:event.key.slice(prefix.length)});
  },true);
  // The old profile remains untouched, including drafts in other tabs.
  // Expose only a conservative presence check to the explicit importer.
  const previousOwner = stores[0].getItem("arbor.web.account-id");
  window.arborLegacyProfileCurrent = () => stores[0].getItem("arbor.web.account-id") === previousOwner;
  window.arborLegacyDraftsPending = () => {
    try {
      const legacy = stores[0];
      for (const key of Object.keys(legacy)) {
        if (key.startsWith("arbor.web.pending-edit.") || key.startsWith("arbor.web.draft-journal.") || key.startsWith("arbor.web.draft.capture.")) return true;
        if (key.startsWith("arbor.web.draft.rich-v1.")) {
          const row = JSON.parse(legacy.getItem(key));
          if (row.sending || typeof row.base !== "string" || row.base !== row.draft) return true;
        }
      }
      const drafts = JSON.parse(legacy.getItem("arbor.web.drafts.v1") || "{}");
      return Object.values(drafts).some(bucket => bucket && Object.keys(bucket).length);
    } catch { return true; }
  };
  window.arborCloudEntry = "enabled";
})();
