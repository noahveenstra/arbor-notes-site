// Run before preferences, caches and any external scripts. Never put a
// collaboration key or an enrollment code in server-visible URL parameters.
(() => {
  "use strict";
  const url = new URL(location.href);
  const share = url.hash.startsWith("#arbor-share=");
  const fragment = share ? url.hash.slice("#arbor-share=".length) : "";
  if (share) history.replaceState(null, "", url.pathname + url.search);
  if (window.top !== window || url.searchParams.has("preview") || url.searchParams.get("cloud-library") !== "1") return;
  if (share && /^[A-Za-z0-9_-]{1,1024}$/.test(fragment)) {
    Object.defineProperty(window, "arborPendingCloudShare", {value:fragment,configurable:true,writable:true});
  }
  if (url.origin !== "https://notes.usearbor.app") return;
  // All users explicitly choose the separate destination. Fail visibly rather
  // than connect the wrong service if the browser blocks isolated storage.
  window.arborCloudEntry = "blocked";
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
  window.arborCloudEntry = "enabled";
})();
