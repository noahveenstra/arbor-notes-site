// The fragment is consumed locally. The Worker receives a single-use claim
// proof, never the key that unlocks the invitation or any note content.
import { connectSharedNote } from "./collaboration-outbox.mjs";
export { clearSharedNoteOutbox } from "./collaboration-outbox.mjs";
const service = "https://arbor-beta-sync.noahveenstra.workers.dev";
const protocol = "arbor-v1";
const utf8 = value => new TextEncoder().encode(value);
const validID = value => typeof value === "string" && /^[a-zA-Z0-9_-]{43}$/.test(value);
const random = size => crypto.getRandomValues(new Uint8Array(size));
function encode(bytes) {
  let result = "";
  for (let i = 0; i < bytes.length; i += 16384) result += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(result).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
function decode(text) {
  return Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));
}
const id = () => encode(random(32));
function requireValid(condition, status = 400) {
  if (!condition) throw Object.assign(new Error("Shared note unavailable"), { status });
}

function transport({ base, uid, token, signal, current }, room) {
  requireValid(base === service && validID(token) && validID(room) && typeof current === "function" && uid);
  const url = service + "/v1/collaboration/" + room;
  function check() {
    signal?.throwIfAborted();
    requireValid(current(), 401);
  }
  async function request(action, body) {
    check();
    const result = await fetch(url + "/" + action, {
      method: "POST", signal, cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    check();
    requireValid(result.ok, result.status);
    const data = await result.json();
    check();
    return data;
  }
  return { request, check, url };
}

async function cipher({ room, epoch, key }) {
  requireValid(validID(key) && validID(room) && Number.isSafeInteger(epoch) && epoch > 0);
  const secret = await crypto.subtle.importKey("raw", decode(key), "AES-GCM", false, ["encrypt", "decrypt"]);
  const config = (iv, type, sender, op) => ({
    name: "AES-GCM", iv, additionalData: utf8(JSON.stringify(["Arbor shared note v1", room, epoch, type, sender, op]))
  });
  return {
    async seal(sender, type, value) {
      requireValid(typeof value === "string" && value.length > 0);
      requireValid(value.length <= (type === "checkpoint" ? 1_200_000 : 294_000), 413);
      const op = id(), iv = random(12);
      const data = await crypto.subtle.encrypt(config(iv, type, sender, op), secret, utf8(value));
      const blob = new Uint8Array(12 + data.byteLength);
      blob.set(iv);
      blob.set(new Uint8Array(data), 12);
      return { op, payload: encode(blob) };
    },
    async open(type, frame) {
      requireValid(frame.epoch === epoch && validID(frame.op) && typeof frame.sender === "string");
      const blob = decode(frame.payload);
      const plain = await crypto.subtle.decrypt(config(blob.subarray(0, 12), type, frame.sender, frame.op), secret, blob.subarray(12));
      return new TextDecoder("utf-8", { fatal: true }).decode(plain);
    }
  };
}

const validUUID = value => typeof value === "string" &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);

async function derive(secret, room, purpose) {
  const material = await crypto.subtle.importKey("raw", decode(secret), "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "HKDF", hash: "SHA-256", salt: decode(room), info: utf8("Arbor collaboration v1 " + purpose)
  }, material, 256);
  return encode(new Uint8Array(bits));
}

// Only the owner stores the independent grant derivation secret. Neither a
// viewer nor another editor can derive the remaining users' wrapping keys.
const wrappingKey = (access, grant) => derive(access.ownerKey, access.room, "grant " + grant);
async function wrapAccess(access, grant, role) {
  const key = await wrappingKey(access, grant);
  const box = await cipher({ ...access, key });
  return box.seal(grant, "access " + role, JSON.stringify({ id: access.id, key: access.key }));
}

async function unwrapAccess(access, result) {
  const { room, grant, memberKey, ownerKey } = access;
  const { role, epoch, wrap } = result;
  requireValid(result.grant === grant && role === access.role && epoch >= access.epoch);
  const key = ownerKey ? await wrappingKey(access, grant) : memberKey;
  const box = await cipher({ room, epoch, key });
  const plain = JSON.parse(await box.open("access " + role, { ...wrap, epoch, sender: grant }));
  requireValid(validID(plain.key) && validUUID(plain.id) && (!access.id || plain.id === access.id));
  return { room, grant, epoch, role, locked: Boolean(result.locked), id: plain.id, key: plain.key, ...(ownerKey ? { ownerKey } : { memberKey }) };
}

export function parseSharedNoteInvite(hash) {
  try {
    const match = /^#arbor-share=([a-zA-Z0-9_-]{1,1024})$/.exec(hash);
    if (!match) return null;
    const { room, epoch, grant, secret, memberKey, role } = JSON.parse(new TextDecoder().decode(decode(match[1])));
    if (![room, grant, secret, memberKey].every(validID) || !Number.isSafeInteger(epoch) ||
        epoch < 1 || !["edit", "view"].includes(role)) return null;
    return { room, epoch, grant, secret, memberKey, role };
  } catch { return null; }
}

// Persist the returned access descriptor in the encrypted workspace before
// publishing. Retain it if completion is ambiguous and retry the same commit.
export async function prepareSharedNote(session, checkpoint, { id: noteID = crypto.randomUUID() } = {}) {
  requireValid(validUUID(noteID));
  requireValid(checkpoint.length <= 294_000, 413);
  const access = { room: id(), grant: id(), ownerKey: id(), key: id(), epoch: 1, id: noteID, role: "owner" };
  const { request } = transport(session, access.room);
  const packet = await (await cipher(access)).seal(session.uid, "checkpoint", checkpoint);
  const wrap = await wrapAccess(access, access.grant, "owner");
  return { access, commit: () => request("create", { ...packet, epoch: 1, grant: access.grant, wrap }) };
}

export async function acceptSharedNote(session, invite, persist) {
  const { room, epoch, grant, secret, memberKey, role } = invite;
  requireValid([room, grant, secret, memberKey].every(validID) && ["view", "edit"].includes(role));
  const result = await transport(session, room).request("accept", { epoch, grant, secret });
  const access = await unwrapAccess({ room, epoch, grant, memberKey, role }, result);
  await persist?.(access);
  return access;
}

export async function openSharedNote(session, access) {
  const { room, epoch } = access;
  const { request, check, url } = transport(session, room);
  const { open, seal } = await cipher(access);
  const { uid, token, signal } = session;
  const members = () => request("members", { epoch });
  const refreshAccess = async () => unwrapAccess(access, await request("access", {}));

  async function invite(target, role) {
    requireValid(access.role === "owner", 403);
    const secret = id(), grant = id();
    const digest = encode(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(secret))));
    const memberKey = await wrappingKey(access, grant);
    const wrap = await wrapAccess(access, grant, role);
    const { expires } = await request("invite", { epoch, target, role, digest, grant, wrap });
    const invitation = { room, epoch, grant, secret, memberKey, role };
    const fragment = encode(utf8(JSON.stringify(invitation)));
    return { ...invitation, expires, url: "https://notes.usearbor.app/?cloud-library=1#arbor-share=" + fragment };
  }

  async function prepareRevocation(target, after, checkpoint) {
    if (checkpoint.length > 1_200_000 || access.locked) {
      const op = id();
      return { access: { ...access, locked: true }, commit: () => request("revoke", { op, lock: true, target, epoch }) };
    }
    const next = { ...access, epoch: epoch + 1, key: id() };
    const packet = await (await cipher(next)).seal(uid, "checkpoint", checkpoint);
    const roster = await members();
    const wraps = await Promise.all(roster.members.filter(item => item.uid !== target).map(async item => ({
      grant: item.grant, wrap: await wrapAccess(next, item.grant, item.role)
    })));
    return { access: next, commit: () => request("revoke", { ...packet, target, epoch, after, wraps }) };
  }

  async function compact(after, checkpoint) {
    requireValid(access.role === "owner", 403);
    const packet = await seal(uid, "checkpoint", checkpoint);
    requireValid(await open("checkpoint", { ...packet, sender: uid, epoch }) === checkpoint);
    return request("compact", { epoch, after, ...packet });
  }

  let base = 1, bytes = 0;
  async function receive(frame, onUpdate) {
    const checkpoint = frame.seq === base;
    const update = await open(checkpoint ? "checkpoint" : "update", frame);
    check();
    await onUpdate({ update, checkpoint, seq: frame.seq, sender: frame.sender });
  }
  async function replay(after, onUpdate) {
    let cursor = after;
    for (;;) {
      const result = await request("replay", { epoch, after: cursor });
      const { role, updates, head } = result;
      base = result.base ?? 1;
      bytes = result.bytes ?? 0;
      requireValid(Number.isSafeInteger(base) && base >= 1 && base <= head);
      requireValid(Number.isSafeInteger(head) && head >= cursor && (updates.length || head === cursor));
      for (const frame of updates) {
        requireValid((frame.seq === cursor + 1 || (cursor < base && frame.seq === base)) && frame.seq <= head);
        await receive(frame, onUpdate);
        cursor = frame.seq;
      }
      if (cursor === head) return { role, head, locked: Boolean(result.locked) };
    }
  }
  // Keep the exact packet for retries. Replaying an identical packet is
  // idempotent. A POST acknowledgement is not a replacement for replay.
  const prepare = update => seal(uid, "update", update);
  const append = ({ op, payload }) => request("append", { epoch, op, payload });

  function subscribe({ after = 0, onUpdate, onPresence, onClose }) {
    check();
    const socket = new WebSocket(url.replace("https:", "wss:") + "/live", [protocol, "bearer." + token]);
    let active = true, cursor = after, chain = Promise.resolve();
    let readyResolve, readyReject;
    const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
    function stop(error) {
      if (!active) return;
      active = false;
      signal?.removeEventListener("abort", stop);
      socket.close();
      readyReject(new Error("Shared note disconnected"));
      onClose?.(error);
    }
    function enqueue(task) {
      chain = chain.then(async () => {
        if (!active) return;
        check();
        await task();
      }).catch(stop);
    }
    async function apply(event) {
      requireValid(active);
      await onUpdate(event);
      cursor = event.seq;
    }
    signal?.addEventListener("abort", stop, { once: true });
    socket.onclose = socket.onerror = stop;
    socket.onopen = () => enqueue(async () => {
      requireValid(socket.protocol === protocol);
      const result = await replay(cursor, apply);
      readyResolve(result);
    });
    socket.onmessage = event => enqueue(async () => {
      const frame = JSON.parse(event.data);
      if (frame.type === "disconnect") return stop();
      if (frame.type === "presence") {
        const value = await open("presence", frame);
        check();
        if (active) onPresence?.({ sender: frame.sender, value });
      } else if (frame.type === "update" && frame.seq > cursor) {
        if (frame.seq === cursor + 1) await receive(frame, apply);
        else await replay(cursor, apply);
      }
    });
    async function presence(value) {
      const packet = await seal(uid, "presence", value);
      check();
      requireValid(active && socket.readyState === 1 && packet.payload.length <= 8000);
      socket.send(JSON.stringify({ type: "presence", ...packet }));
    }
    return { stop, ready, presence, get cursor() { return cursor; } };
  }
  function connect(options) {
    const local = derive(access.ownerKey || access.memberKey, room, "outbox " + uid + " " + access.grant)
      .then(key => cipher({ room, epoch: 1, key }));
    return connectSharedNote({
      ...options, check, subscribe, uid, room, signal, epoch, grant: access.grant, role: access.role,
      prepare, append, compact, replay, refreshAccess, local,
      needsCompaction: cursor => cursor - base >= 256 || bytes >= 4 * 1024 * 1024,
      didCompact: cursor => { base = cursor; bytes = 0; }
    });
  }
  return { invite, prepareRevocation, replay, prepare, append, subscribe, members, refreshAccess, compact, connect };
}
