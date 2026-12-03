// Keep only byte counts and change tokens for this signed-in session. Asset
// descriptors contain sizes, so opening the library never fetches file bytes.
const freeAllowance = 1_000_000_000;
const noteZones = new Set(["ArborNotes", "ArborRichDocuments-v1"]);
const originalsZone = "ArborAttachmentOriginals-v1";
const collaborationZone = "ArborCollaborativeNotes-v1";
const encoder = new TextEncoder();

function byteCount(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Storage size unavailable.");
  return value;
}

function storedBytes(record, zone, owner) {
  const fields = record.fields;
  if (noteZones.has(zone) && record.recordType === "ArborNote") {
    if (fields?.bodyStorageRaw?.value === "deleted") return 0;
    if (fields?.bodyAsset?.value != null) return byteCount(fields.bodyAsset.value.size);
    if (typeof fields?.body?.value === "string") return encoder.encode(fields.body.value).length;
    throw new Error("Note size unavailable.");
  }
  if (record.recordType !== "ArborAttachmentAssetV1") return 0;
  if (zone === collaborationZone && record.created?.userRecordName !== owner) return 0;
  return byteCount(fields?.asset?.value?.size);
}

export function accountStorage(privateClient, sharedClient, owner, current) {
  let inventory = new Map();
  const check = () => { if (!current()) throw new Error("The account changed."); };
  async function scan(client, zoneID, previous) {
    const notes = noteZones.has(zoneID.zoneName);
    let cursor = previous?.cursor;
    let sizes = new Map(previous?.sizes);
    let restarted = false;
    for (;;) {
      check();
      let page;
      try {
        const response = await client.request("changes/zone", { zones: [{ zoneID, ...(cursor ? { syncToken: cursor } : {}) }],
          desiredRecordTypes: [notes ? "ArborNote" : "ArborAttachmentAssetV1"],
          desiredKeys: notes ? ["bodyStorageRaw", "body", "bodyAsset"] : ["asset"], resultsLimit: 100 });
        page = response.zones?.[0];
        if (page?.serverErrorCode) throw Object.assign(new Error("Storage unavailable."), { code: page.serverErrorCode });
      } catch (e) {
        if (cursor && !restarted && ["SYNC_TOKEN_EXPIRED", "CHANGE_TOKEN_EXPIRED"].includes(e.code)) {
          cursor = undefined; sizes.clear(); restarted = true; continue;
        }
        throw e;
      }
      check();
      if (page?.zoneID?.zoneName !== zoneID.zoneName ||
          ((page.zoneID.ownerRecordName || zoneID.ownerRecordName) !== zoneID.ownerRecordName && client === sharedClient) ||
          !Array.isArray(page.records) || !page.syncToken || (page.moreComing && page.syncToken === cursor)) throw new Error("Incomplete storage inventory.");
      for (const record of page.records) {
        if (record.serverErrorCode || !record.recordName) throw new Error("Incomplete storage record.");
        if (record.deleted) sizes.delete(record.recordName);
        else sizes.set(record.recordName, storedBytes(record, zoneID.zoneName, owner));
      }
      cursor = page.syncToken;
      if (!page.moreComing) return { sizes, cursor };
    }
  }
  return async function refresh() {
    const next = new Map();
    let notes = 0, attachments = 0;
    for (const [scope, client] of [["private", privateClient], ["shared", sharedClient]]) {
      check();
      const { zones } = await client.listRecordZones();
      if (!Array.isArray(zones)) throw new Error("Storage unavailable.");
      for (const zone of zones) {
        const id = zone.zoneID;
        if (!id || zone.serverErrorCode) throw new Error("Storage unavailable.");
        if (!(id.zoneName === collaborationZone || (scope === "private" && (noteZones.has(id.zoneName) || id.zoneName === originalsZone)))) continue;
        const key = JSON.stringify([scope, id.ownerRecordName, id.zoneName]);
        const result = await scan(client, id, inventory.get(key));
        for (const bytes of result.sizes.values()) {
          if (noteZones.has(id.zoneName)) notes += bytes;
          else attachments += bytes;
        }
        next.set(key, result);
      }
    }
    check();
    inventory = next;
    return { notes, attachments, total: byteCount(notes + attachments) };
  };
}

function formatBytes(bytes) {
  const units = ["B", "KB", "MB", "GB"];
  let unit = 0;
  while (bytes >= 1000 && unit < units.length - 1) { bytes /= 1000; unit++; }
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(bytes) + " " + units[unit];
}

export function renderStorage(meter, usage, plan) {
  const capped = plan === "Free";
  const percent = usage && usage.total * 100 / freeAllowance;
  const value = !usage ? "–" : !capped ? "∞" : percent > 0 && percent < 1 ? "<1" : String(Math.floor(percent));
  const amount = usage && formatBytes(usage.total);
  const label = !usage ? "Note and attachment storage usage unavailable" :
    (capped ? value + "% of note and attachment storage used · " + amount + " of 1 GB" : amount + " used · Canopy") +
    " · Notes: " + formatBytes(usage.notes) + " · Attachments: " + formatBytes(usage.attachments);
  meter.querySelector("span").textContent = value;
  meter.querySelector("circle").style.strokeDasharray = Math.min(capped ? percent || 0 : 0, 100) + " 100";
  meter.title = label;
  meter.setAttribute("aria-label", label);
}
