// Pinned js-sha256 0.11.1, MIT. Incremental hashing avoids making a file-sized
// ArrayBuffer just to check the digest of a Blob.

export async function originalDigest(blob, check = () => {}) {
  await import("../vendor/js-sha256/sha256.min.js");
  check();
  const hash = globalThis.sha256.create();
  for (let offset = 0; offset < blob.size; offset += 1024 * 1024) {
    check();
    hash.update(await blob.slice(offset, offset + 1024 * 1024).arrayBuffer());
  }
  check();
  return hash.hex();
}

export function displayName(name) {
  return String(name || "").split(/[\\/]/u).pop().replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu, "").trim() || "Attachment";
}

export async function previewType(blob) {
  const bytes = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
  const header = String.fromCharCode(...bytes);
  if (header.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (/^GIF8[79]a/u.test(header)) return "image/gif";
  if (header.startsWith("RIFF") && header.slice(8, 12) === "WEBP") return "image/webp";
  if (header.startsWith("RIFF") && header.slice(8, 12) === "WAVE") return "audio/wav";
  if (header.startsWith("OggS") && (header.includes("OpusHead") || header.includes("vorbis"))) return "audio/ogg";
  if (header.startsWith("ID3") || bytes[0] === 255 && (bytes[1] & 0xe6) === 0xe2) return "audio/mpeg";
  if (header.slice(4, 8) === "ftyp") {
    if (header.slice(8, 12) === "M4A ") return "audio/mp4";
    if (/^(isom|iso[2-9]|mp4[12]|avc1|M4V )$/u.test(header.slice(8, 12))) return "video/mp4";
    if (header.slice(8, 12) === "qt  ") return "video/quicktime";
  }
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3 && header.includes("webm")) {
    return blob.type === "audio/webm" ? "audio/webm" : "video/webm";
  }
  if (header.startsWith("%PDF-")) return "application/pdf";
  return "application/octet-stream";
}

export function family(mime) {
  return /^(image|audio|video)\//u.exec(mime)?.[1] || "file";
}

function cloudKitReason(error) {
  if (typeof error?.reason !== "string") return "";
  const reason = error.reason.replace(/[\u0000-\u001f\u007f]+/gu, " ").replace(/\s+/gu, " ").trim();
  if (!reason || reason.length > 180 || /ckAPIToken|ckWebAuthToken|https?:\/|Bearer\s/i.test(reason)) return "";
  return reason;
}

function withCloudKitReason(sentence, error) {
  const reason = cloudKitReason(error);
  return reason ? sentence.replace(/\.$/u, ": " + reason + ".") : sentence;
}

export function transferProblem(error) {
  const code = /^[A-Z][A-Z_]{1,48}$/u.test(error?.code) ? error.code : "";
  if (code === "QUOTA_EXCEEDED") return withCloudKitReason("Saved in this browser. iCloud storage is full.", error);
  if (code === "AUTHENTICATION_REQUIRED" || code === "NOT_AUTHENTICATED") return withCloudKitReason("Saved in this browser. Sign in to iCloud to upload.", error);
  if (code === "PERMISSION_DENIED" || code === "ACCESS_DENIED") return withCloudKitReason("Saved in this browser. iCloud denied write access.", error);
  if (["BAD_REQUEST", "INVALID_ARGUMENTS", "UNKNOWN_FIELD", "UNKNOWN_RECORD_TYPE"].includes(code)) {
    return withCloudKitReason("Saved in this browser. iCloud rejected the attachment request (" + code + ").", error);
  }
  if (!navigator.onLine || code === "NETWORK_ERROR") return withCloudKitReason("Saved in this browser. Couldn’t reach iCloud.", error);
  return withCloudKitReason("Saved in this browser. iCloud upload unconfirmed" + (code ? " (" + code + ")." : "."), error);
}

export function retryDelay(error, attempt) {
  if (attempt >= 3 || !navigator.onLine) return null;
  const transient = ["NETWORK_ERROR", "TRY_AGAIN_LATER", "SERVICE_UNAVAILABLE", "REQUEST_RATE_LIMITED", "ZONE_BUSY"];
  if (!transient.includes(error?.code) && !(error instanceof TypeError) && !(error?.httpStatus >= 500)) return null;
  return Math.max(2000 * 4 ** attempt, (error?.retryAfter || 0) * 1000);
}
