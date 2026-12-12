// Only the Notes worker serves Apple's callback without forwarding the query
// to the static host. Never start a redirect from a frame or a different scope.
const pendingKey = "arbor.web.apple-redirect-pending";
const returnKey = "arbor.web.apple-redirect-return";
const resumeKey = "arbor.web.apple-resume.v1";
const lifetime = 10 * 60_000;

export function canRedirect() {
  try {
    return window.top === window && navigator.serviceWorker?.controller?.scriptURL ===
      new URL("sw.js", document.baseURI).href;
  } catch { return false; }
}

export async function appleChallenge(config, signal) {
  const environment = config.environment === "production" ? "production" : "development";
  const endpoint = new URL("https://api.apple-cloudkit.com/database/1/" +
    encodeURIComponent(config.containerIdentifier) + "/" + environment + "/private/users/current");
  endpoint.searchParams.set("ckAPIToken", config.apiToken);
  const response = await fetch(endpoint, {
    credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", signal
  });
  const result = await response.json();
  if (![421, 401].includes(response.status) || result.serverErrorCode !== "AUTHENTICATION_REQUIRED") throw Error();
  const url = new URL(result.redirectURL);
  if (url.origin !== "https://idmsa.apple.com" || url.pathname !== "/IDMSWebAuth/auth" ||
      url.username || url.password || url.hash || url.searchParams.getAll("oauth_token").length !== 1 ||
      !url.searchParams.get("oauth_token")?.trim()) throw Error();
  return url.href;
}

export function clearAttempt() {
  try {
    for (const key of [pendingKey, returnKey, resumeKey, "arbor.web.apple-redirect-popup"]) sessionStorage.removeItem(key);
  } catch { /* No usable handoff without session storage. */ }
}

export function depart(url, resume) {
  if (!canRedirect()) throw Error();
  const startedAt = Date.now();
  const data = JSON.stringify({ ...resume, startedAt });
  try {
    sessionStorage.setItem(resumeKey, data);
    sessionStorage.setItem(pendingKey, String(startedAt));
    if (sessionStorage.getItem(resumeKey) !== data ||
        sessionStorage.getItem(pendingKey) !== String(startedAt)) throw Error();
    location.assign(url);
  } catch (error) { clearAttempt(); throw error; }
}

// The callback scrubs the URL and consumes pendingKey. A browser Back may
// instead load a new document with the unconsumed marker still present.
export function consumeAttempt() {
  try {
    const raw = sessionStorage.getItem(returnKey);
    const pending = sessionStorage.getItem(pendingKey);
    const resume = JSON.parse(sessionStorage.getItem(resumeKey) || "null");
    const now = Date.now();
    if (resume && (!Number.isFinite(resume.startedAt) || now < resume.startedAt ||
        now - resume.startedAt > lifetime + 60_000)) return { interrupted: true };
    if (!raw || pending) return { interrupted: !!(pending || resume) };
    const result = JSON.parse(raw);
    if (!Number.isFinite(result.receivedAt) || now < result.receivedAt || now - result.receivedAt > 60_000 ||
        (resume && result.startedAt !== resume.startedAt) ||
        (result.expectedOwner != null && (!resume?.owner || resume.owner !== result.expectedOwner)) ||
        typeof result.token !== "string" || !result.token || result.token.length > 4096 ||
        /[\s\u0000-\u001f\u007f]/.test(result.token)) return { interrupted: true };
    return { token: result.token, resume };
  } catch { return {}; }
  finally { clearAttempt(); }
}

// CloudKit can rotate the returned token while verifying users/current.
// Keep that chain private to this tab until identity and cache owner agree.
export function isolateReturn(store, container, token) {
  let phase = "verifying";
  return {
    getToken(key) {
      if (phase === "connected") return store.getToken(key);
      return key === container ? token : null;
    },
    putToken(key, value) {
      if (phase === "connected") store.putToken(key, value);
      else if (phase === "verifying" && key === container) token = value;
    },
    resolve(accept) {
      if (phase !== "verifying") return false;
      const verified = accept && token && !store.getToken(container);
      // A delayed SDK response after a timeout must never publish the
      // rejected session. A fresh same-tab attempt gets its own transport.
      phase = verified ? "connected" : "discarded";
      if (verified) store.putToken(container, token);
      token = null;
      return Boolean(verified);
    }
  };
}
