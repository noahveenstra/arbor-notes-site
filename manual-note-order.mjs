const zone = Object.freeze({ zoneName: "ArborManualNoteOrderV1" });
const type = "ArborMetadataState";
const missing = new Set(["UNKNOWN_ITEM", "NOT_FOUND", "RECORD_NOT_FOUND", "ZONE_NOT_FOUND"]);
const encoder = new TextEncoder();
const maxNotes = 10_000;

function validFolderId(id) { return typeof id === "string" && id.length <= 255; }

function normalizedOrder(order) {
  if (!Array.isArray(order) || order.length > maxNotes || order.some(id => typeof id !== "string" || !id || id.length > 255) ||
      new Set(order).size !== order.length) throw new TypeError("A valid manual note order is required.");
  return order;
}

export function reorderManualNoteIds(order, movingIds, beforeId = null) {
  const source = normalizedOrder(order.slice());
  const moving = new Set(movingIds);
  if (!moving.size || Array.from(moving).some(id => typeof id !== "string" || !source.includes(id))) return source;
  const movingInOrder = source.filter(id => moving.has(id));
  const remaining = source.filter(id => !moving.has(id));
  const insertAt = beforeId == null ? remaining.length : remaining.indexOf(beforeId);
  if (insertAt < 0) return source;
  return [...remaining.slice(0, insertAt), ...movingInOrder, ...remaining.slice(insertAt)];
}

function check(current) {
  if (!current()) throw new Error("The manual note order account changed.");
}

async function recordName(account, folderId) {
  const bytes = encoder.encode(JSON.stringify([account, folderId]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return "ManualOrder-" + Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

export function manualNoteOrder(client, account, appleId, current) {
  if (!client || !account || !appleId || typeof current !== "function") throw new TypeError("A private CloudKit session is required.");
  let ready;

  function verifyZone(row) {
    if (row.zoneID && (row.zoneID.zoneName !== zone.zoneName ||
        [row.zoneID.ownerName, row.zoneID.ownerRecordName].some(owner => owner && owner !== appleId && owner !== "_defaultOwner"))) {
      throw new Error("A manual note order came from another private library.");
    }
  }

  function decode(row, expectedFolderId) {
    verifyZone(row);
    if (missing.has(row.serverErrorCode)) return null;
    if (row.serverErrorCode || row.recordType !== type || !row.recordChangeTag || row.share || row.parent || row.shareInfo) {
      throw new Error("A manual note order could not be verified.");
    }
    let payload;
    try { payload = JSON.parse(row.fields?.payloadJSON?.value); }
    catch { throw new Error("A manual note order could not be read."); }
    if (payload?.format !== "arbor-manual-note-order-v1" || payload.account !== account ||
        payload.folderId !== expectedFolderId || !validFolderId(payload.folderId) ||
        !Array.isArray(payload.order) || payload.order.length > maxNotes ||
        payload.order.some(id => typeof id !== "string" || !id || id.length > 255) ||
        new Set(payload.order).size !== payload.order.length ||
        typeof payload.modifiedAt !== "number" || !Number.isSafeInteger(payload.modifiedAt)) {
      throw new Error("A manual note order has an invalid identity.");
    }
    return { folderId: payload.folderId, order: payload.order, modifiedAt: payload.modifiedAt, recordChangeTag: row.recordChangeTag };
  }

  async function read(folderIds) {
    check(current);
    const ids = [...new Set(folderIds)];
    const orders = new Map(ids.map(id => [id, null]));
    if (ids.some(id => !validFolderId(id))) throw new TypeError("A stable folder identity is required.");
    if (!ids.length) return orders;
    const names = await Promise.all(ids.map(id => recordName(account, id)));
    let reply;
    try { reply = await client.lookupRecords(names, zone, ["payloadJSON"]); }
    catch (error) {
      check(current);
      if (missing.has(error.code)) return orders;
      throw error;
    }
    check(current);
    if (!Array.isArray(reply?.records)) throw new Error("Private manual note orders could not be read.");
    const requested = new Map(names.map((name, index) => [name, ids[index]]));
    for (const row of reply.records) {
      const folderId = requested.get(row.recordName);
      if (folderId === undefined) throw new Error("CloudKit returned an unexpected manual note order.");
      requested.delete(row.recordName);
      const order = decode(row, folderId);
      if (order) orders.set(folderId, order);
    }
    if (requested.size) throw new Error("CloudKit returned an incomplete manual note order response.");
    return orders;
  }

  async function write(folderId, order, expectedTag) {
    check(current);
    if (!validFolderId(folderId)) throw new TypeError("A stable folder identity is required.");
    const nextOrder = normalizedOrder(order);
    ready ||= client.ensureRecordZone(zone).catch(error => { ready = null; throw error; });
    await ready;
    check(current);
    const before = (await read([folderId])).get(folderId);
    if (expectedTag !== undefined && (before?.recordChangeTag ?? null) !== expectedTag) {
      throw new Error("The manual order changed on another device. Reload it and try again.");
    }
    const name = await recordName(account, folderId);
    const payload = JSON.stringify({ format: "arbor-manual-note-order-v1", account, folderId,
      order: nextOrder, modifiedAt: Date.now() });
    try {
      if (before) await client.updateEncryptedStringRecord(type, name, "payloadJSON", payload, before.recordChangeTag, zone);
      else await client.createEncryptedStringRecord(type, name, "payloadJSON", payload, zone);
    } catch (error) {
      check(current);
      if (["SERVER_RECORD_CHANGED", "RECORD_CHANGED", "DUPLICATE_RECORD_NAME"].includes(error.code)) {
        throw new Error("The manual order changed on another device. Reload it and try again.", { cause: error });
      }
      throw error;
    }
    check(current);
    const saved = (await read([folderId])).get(folderId);
    if (!saved || saved.order.length !== nextOrder.length || saved.order.some((id, index) => id !== nextOrder[index]) ||
        before && saved.recordChangeTag === before.recordChangeTag) throw new Error("The manual order could not be confirmed in your library.");
    return saved;
  }

  async function reconcile(folderId, currentIds, fallbackIds, knownRecord) {
    check(current);
    const present = [...new Set(currentIds)];
    const fallback = normalizedOrder([...new Set(fallbackIds)]);
    if (present.length > maxNotes || present.some(id => typeof id !== "string" || !id || id.length > 255)) {
      throw new TypeError("The folder has too many notes to order.");
    }
    const existing = knownRecord === undefined ? (await read([folderId])).get(folderId) : knownRecord;
    const currentSet = new Set(present);
    const base = existing?.order || [];
    const baseSet = new Set(base);
    const newIds = fallback.filter(id => currentSet.has(id) && !baseSet.has(id));
    const retained = base.filter(id => currentSet.has(id));
    const accountedFor = new Set([...newIds, ...retained]);
    const appended = fallback.filter(id => currentSet.has(id) && !accountedFor.has(id));
    const order = existing ? [...newIds, ...retained, ...appended] : fallback.filter(id => currentSet.has(id));
    if (existing && order.length === existing.order.length && order.every((id, index) => id === existing.order[index])) return existing;
    return write(folderId, order, existing?.recordChangeTag ?? null);
  }

  return { read, write, reconcile };
}

const folderZone = Object.freeze({ zoneName: "ArborManualFolderOrderV1" });
const maxFolders = 10_000;
const validFolderOrderId = id => typeof id === "string" && id.length > 0 && id.length <= 1024;

function normalizedFolderOrder(order) {
  if (!Array.isArray(order) || order.length > maxFolders || order.some(id => !validFolderOrderId(id)) ||
      new Set(order).size !== order.length) throw new TypeError("A valid manual folder order is required.");
  return order;
}

async function folderOrderRecordName(account, parentId) {
  const bytes = encoder.encode(JSON.stringify([account, parentId]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return "ManualFolderOrder-" + Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

export function manualFolderOrder(client, account, appleId, current) {
  if (!client || !account || !appleId || typeof current !== "function") throw new TypeError("A private CloudKit session is required.");
  let ready;
  function verifyZone(row) {
    if (row.zoneID && (row.zoneID.zoneName !== folderZone.zoneName ||
        [row.zoneID.ownerName, row.zoneID.ownerRecordName].some(owner => owner && owner !== appleId && owner !== "_defaultOwner"))) {
      throw new Error("A manual folder order came from another private library.");
    }
  }
  function decode(row, expectedParentId) {
    verifyZone(row);
    if (missing.has(row.serverErrorCode)) return null;
    if (row.serverErrorCode || row.recordType !== type || !row.recordChangeTag || row.share || row.parent || row.shareInfo) {
      throw new Error("A manual folder order could not be verified.");
    }
    let payload;
    try { payload = JSON.parse(row.fields?.payloadJSON?.value); }
    catch { throw new Error("A manual folder order could not be read."); }
    if (payload?.format !== "arbor-manual-folder-order-v1" || payload.account !== account ||
        payload.parentId !== expectedParentId || !validFolderOrderId(payload.parentId) ||
        !Array.isArray(payload.order) || payload.order.length > maxFolders ||
        payload.order.some(id => !validFolderOrderId(id)) || new Set(payload.order).size !== payload.order.length ||
        typeof payload.modifiedAt !== "number" || !Number.isSafeInteger(payload.modifiedAt)) {
      throw new Error("A manual folder order has an invalid identity.");
    }
    return { parentId: payload.parentId, order: payload.order, modifiedAt: payload.modifiedAt, recordChangeTag: row.recordChangeTag };
  }
  async function read(parentIds) {
    check(current);
    const ids = [...new Set(parentIds)];
    const orders = new Map(ids.map(id => [id, null]));
    if (ids.some(id => !validFolderOrderId(id))) throw new TypeError("A stable parent folder identity is required.");
    if (!ids.length) return orders;
    const names = await Promise.all(ids.map(id => folderOrderRecordName(account, id)));
    let reply;
    try { reply = await client.lookupRecords(names, folderZone, ["payloadJSON"]); }
    catch (error) { check(current); if (missing.has(error.code)) return orders; throw error; }
    check(current);
    if (!Array.isArray(reply?.records)) throw new Error("Private manual folder orders could not be read.");
    const requested = new Map(names.map((name, index) => [name, ids[index]]));
    for (const row of reply.records) {
      const parentId = requested.get(row.recordName);
      if (parentId === undefined) throw new Error("CloudKit returned an unexpected manual folder order.");
      requested.delete(row.recordName);
      const order = decode(row, parentId);
      if (order) orders.set(parentId, order);
    }
    if (requested.size) throw new Error("CloudKit returned an incomplete manual folder order response.");
    return orders;
  }
  async function write(parentId, order, expectedTag) {
    check(current);
    if (!validFolderOrderId(parentId)) throw new TypeError("A stable parent folder identity is required.");
    const nextOrder = normalizedFolderOrder(order);
    ready ||= client.ensureRecordZone(folderZone).catch(error => { ready = null; throw error; });
    await ready;
    check(current);
    const before = (await read([parentId])).get(parentId);
    if (expectedTag !== undefined && (before?.recordChangeTag ?? null) !== expectedTag) {
      throw new Error("The manual folder order changed on another device. Reload it and try again.");
    }
    const name = await folderOrderRecordName(account, parentId);
    const payload = JSON.stringify({ format: "arbor-manual-folder-order-v1", account, parentId,
      order: nextOrder, modifiedAt: Date.now() });
    try {
      if (before) await client.updateEncryptedStringRecord(type, name, "payloadJSON", payload, before.recordChangeTag, folderZone);
      else await client.createEncryptedStringRecord(type, name, "payloadJSON", payload, folderZone);
    } catch (error) {
      check(current);
      if (["SERVER_RECORD_CHANGED", "RECORD_CHANGED", "DUPLICATE_RECORD_NAME"].includes(error.code)) {
        throw new Error("The manual folder order changed on another device. Reload it and try again.", { cause: error });
      }
      throw error;
    }
    check(current);
    const saved = (await read([parentId])).get(parentId);
    if (!saved || saved.order.length !== nextOrder.length || saved.order.some((id, index) => id !== nextOrder[index]) ||
        before && saved.recordChangeTag === before.recordChangeTag) throw new Error("The manual folder order could not be confirmed in your library.");
    return saved;
  }
  async function reconcile(parentId, currentIds, fallbackIds, knownRecord) {
    check(current);
    const present = [...new Set(currentIds)];
    const fallback = normalizedFolderOrder([...new Set(fallbackIds)]);
    if (present.length > maxFolders || present.some(id => !validFolderOrderId(id))) throw new TypeError("The folder has too many children to order.");
    const existing = knownRecord === undefined ? (await read([parentId])).get(parentId) : knownRecord;
    const presentSet = new Set(present);
    const existingSet = new Set(existing?.order || []);
    const retained = (existing?.order || []).filter(id => presentSet.has(id));
    const added = fallback.filter(id => presentSet.has(id) && !existingSet.has(id));
    const ordered = [...retained, ...added];
    if (existing && ordered.length === existing.order.length && ordered.every((id, index) => id === existing.order[index])) return existing;
    return write(parentId, ordered, existing?.recordChangeTag ?? null);
  }
  return { read, write, reconcile };
}
