// One account-scoped leader and one retry deadline for this browser.
// Messages carry operation families and a timestamp only.

const maxBackoff = 300_000;
const baseBackoff = 2_000;

function storageKey(accountKey) {
  return "arbor.web.sync-backoff.v1." + accountKey;
}

export function syncCoordination({
  accountKey,
  now = Date.now,
  random = Math.random,
  arm = setTimeout,
  disarm = clearTimeout,
  locks = null,
  channel = null,
  storage = null,
  visible = () => true,
  online = () => true,
  onLeader,
  onInvalidate,
  onClear,
  onDeadline,
} = {}) {
  if (typeof accountKey !== "string" || !accountKey) throw new TypeError("An account key is required.");
  let deadline = 0;
  let attempts = 0;
  let leading = false;
  let stopped = false;
  let waiting = false;
  let releaseLead = null;
  let abortLead = null;
  let clearTimer = null;
  let beatTimer = null;
  const beats = new Map();
  const tabId = Math.floor(Math.abs(random()) * 1e9).toString(36) || "tab";
  const lockName = "arbor.web.sync-leader.v1." + accountKey;

  function readStored() {
    try {
      const value = Number(storage?.getItem?.(storageKey(accountKey)));
      if (Number.isFinite(value)) deadline = Math.max(deadline, value);
    } catch { /* A blocked storage area only limits cross-tab memory of the deadline. */ }
  }

  function writeStored() {
    try {
      if (deadline > now()) storage?.setItem?.(storageKey(accountKey), String(deadline));
      else storage?.removeItem?.(storageKey(accountKey));
    } catch { /* Coordination still holds the in-memory deadline. */ }
  }

  function remaining() {
    return Math.max(0, deadline - now());
  }

  function armClear() {
    disarm(clearTimer);
    const wait = remaining();
    if (wait <= 0 || stopped) return;
    clearTimer = arm(() => {
      if (stopped || remaining() > 0) { armClear(); return; }
      attempts = 0;
      onClear?.();
    }, Math.min(2 ** 31 - 1, wait));
  }

  function extend(delayMs, { broadcast = true } = {}) {
    const until = now() + Math.max(0, delayMs);
    if (until <= deadline) return remaining();
    deadline = until;
    writeStored();
    onDeadline?.(deadline);
    if (broadcast) {
      try { channel?.postMessage({ v: 1, t: "backoff", until: deadline }); }
      catch { /* A missing channel keeps the deadline in this tab. */ }
    }
    armClear();
    return remaining();
  }

  function observeLimit({ delay = baseBackoff, hinted = false } = {}) {
    const base = hinted
      ? Math.max(250, delay)
      : Math.min(maxBackoff, baseBackoff * 2 ** attempts);
    const spread = hinted ? 0 : Math.floor(Math.abs(random()) * Math.min(base * 0.25, 15_000));
    attempts = Math.min(attempts + (hinted ? 0 : 1), 8);
    extend(base + spread);
    return base + spread;
  }

  function publishInvalidate(families = ["library"]) {
    const list = (Array.isArray(families) ? families : ["library"])
      .filter(item => typeof item === "string" && item.length < 40)
      .slice(0, 8);
    try { channel?.postMessage({ v: 1, t: "invalidate", families: list.length ? list : ["library"] }); }
    catch { /* Followers keep their last painted library. */ }
  }

  function setLeading(next) {
    if (leading === next) return;
    leading = next;
    onLeader?.(next);
  }

  function resign() {
    if (releaseLead) releaseLead();
    else if (abortLead) abortLead();
    setLeading(false);
    try { channel?.postMessage({ v: 1, t: "resign", id: tabId }); } catch { /* The lock release is the takeover signal. */ }
  }

  async function holdLock() {
    if (!locks?.request || stopped || waiting || leading) return;
    waiting = true;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    abortLead = controller ? () => controller.abort() : null;
    const callback = () => new Promise(resolve => {
      waiting = false;
      releaseLead = () => { releaseLead = null; setLeading(false); resolve(); };
      setLeading(true);
    });
    try {
      const options = controller ? { signal: controller.signal } : undefined;
      if (options) await locks.request(lockName, options, callback);
      else await locks.request(lockName, callback);
    } catch (error) {
      if (error?.name !== "AbortError" && controller) {
        try { await locks.request(lockName, callback); }
        catch { setLeading(visible() && online()); }
      }
    } finally {
      waiting = false;
      abortLead = null;
      if (!releaseLead) setLeading(false);
    }
  }

  function beat() {
    disarm(beatTimer);
    if (stopped) return;
    if (!visible() || !online()) { setLeading(false); return; }
    const time = now();
    try { channel?.postMessage({ v: 1, t: "beat", id: tabId, at: time }); }
    catch { /* Fall through to the local claim. */ }
    for (const [id, at] of beats) if (time - at > 8_000) beats.delete(id);
    const contested = [...beats].some(([id, at]) => id < tabId && time - at < 8_000);
    setLeading(!contested);
    beatTimer = arm(beat, 3_000);
  }

  function campaign() {
    if (stopped || !visible() || !online()) {
      if (leading || waiting) resign();
      return;
    }
    if (locks?.request) { void holdLock(); return; }
    if (channel) { beat(); return; }
    setLeading(true);
  }

  function onMessage(event) {
    const data = event?.data;
    if (!data || data.v !== 1) return;
    if (data.t === "backoff" && Number.isFinite(data.until) && data.until > deadline) {
      deadline = data.until;
      writeStored();
      onDeadline?.(deadline);
      armClear();
    } else if (data.t === "invalidate") onInvalidate?.(Array.isArray(data.families) ? data.families : ["library"]);
    else if (data.t === "beat" && data.id && data.id !== tabId && Number.isFinite(data.at)) beats.set(data.id, data.at);
    else if (data.t === "resign") campaign();
  }

  if (channel && "onmessage" in channel) channel.onmessage = onMessage;
  else if (channel?.addEventListener) channel.addEventListener("message", onMessage);

  readStored();
  if (deadline > now()) onDeadline?.(deadline);

  return {
    remaining,
    extend,
    observeLimit,
    clearAttempts() { attempts = 0; },
    publishInvalidate,
    isLeader: () => leading && visible() && online() && !stopped,
    start: campaign,
    visibilityChanged: campaign,
    stop() {
      stopped = true;
      disarm(clearTimer);
      disarm(beatTimer);
      resign();
    }
  };
}
