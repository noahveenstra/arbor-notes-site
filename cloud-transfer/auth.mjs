// Transfer credentials are independent of the current CloudKit owner and stay in memory.
const service = "https://arbor-beta-sync.noahveenstra.workers.dev";
const issuer = "https://appleid.apple.com";

function failure(code) {
  return Object.assign(new Error(code), { code });
}

async function request({ base, signal, token }, path, body) {
  if (base?.replace(/\/$/, "") !== service) throw failure("unavailable");
  const headers = {};
  if (body) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  let response;
  try {
    response = await fetch(`${service}/auth/${path}`, {
      method: body ? "POST" : "GET", headers, signal, credentials: "omit",
      redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
      body: body && JSON.stringify(body)
    });
  } catch {
    throw failure(signal?.aborted ? "cancelled" : "network");
  }
  if (!response.ok) {
    if (response.status === 429) throw failure("limited");
    throw failure(response.status >= 500 ? "unavailable" : "denied");
  }
  try { return await response.json(); } catch { throw failure("network"); }
}

export function authOptions({ base, signal }) {
  return request({ base, signal }, "options");
}

export function signOut({ base, token, signal }) {
  return request({ base, token, signal }, "logout", {});
}

function appleCode(popup, { url, state }, signal) {
  if (signal?.aborted || popup.closed) throw failure("cancelled");
  const target = new URL(url);
  if (target.origin !== issuer || target.pathname !== "/auth/authorize" ||
      target.searchParams.get("state") !== state) throw failure("denied");
  return new Promise((resolve, reject) => {
    const expiry = Date.now() + 300_000;
    const watch = setInterval(() => {
      if (popup.closed || Date.now() >= expiry) cancel();
    }, 500);
    function finish(code) {
      clearInterval(watch);
      window.removeEventListener("message", receive);
      signal?.removeEventListener("abort", cancel);
      if (code) resolve(code);
      else reject(failure("cancelled"));
    }
    function cancel() { finish(null); }
    function receive({ origin, source, data }) {
      if (source === popup && origin === service && data?.state === state) finish(data.code);
    }
    window.addEventListener("message", receive);
    signal?.addEventListener("abort", cancel, { once: true });
    try { popup.location.replace(url); } catch { cancel(); }
  });
}

// Invite + passkey explicitly creates a discoverable credential. Without an
// invite, users choose an existing credential. No provider links by email.
export async function signIn({ base, method, invite, email, signal, requestCode }) {
  if (signal?.aborted) throw failure("cancelled");
  if (!["passkey", "apple", "email"].includes(method)) throw failure("unavailable");
  const popup = method === "apple" ? window.open("about:blank", "_blank", "popup,width=520,height=680") : null;
  if (method === "apple" && !popup) throw failure("cancelled");
  try {
    const args = { base, signal };
    const { state, options, url } = await request(args, `${method}/start`, {
      invite: invite?.trim() || undefined, email: method === "email" ? email : undefined
    });
    const proof = { state };
    if (method === "apple") {
      proof.code = await appleCode(popup, { url, state }, signal);
    } else if (method === "email") {
      proof.code = (await requestCode())?.trim();
      if (!proof.code) throw failure("cancelled");
    } else {
      const api = globalThis.PublicKeyCredential;
      const register = Boolean(options.user);
      const parse = register ? api?.parseCreationOptionsFromJSON : api?.parseRequestOptionsFromJSON;
      if (!parse || !api.prototype.toJSON) throw failure("unavailable");
      try {
        const publicKey = parse.call(api, options);
        const action = register ? "create" : "get";
        const credential = await navigator.credentials[action]({ publicKey, signal });
        proof.response = credential.toJSON();
      } catch {
        throw failure("cancelled");
      }
    }
    return await request(args, `${method}/finish`, proof);
  } finally {
    popup?.close();
  }
}
