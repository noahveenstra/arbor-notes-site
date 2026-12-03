import { formatBytes } from "../format-bytes.mjs";
import { family } from "./original.mjs";

function part(className, text) {
  const span = document.createElement("span");
  span.className = className;
  if (text) span.textContent = text;
  return span;
}

// The caption is independent of the media's intrinsic width. Transfer updates
// only touch its status, preserving playback, link focus and the editor caret.
export function attachmentCard(node, { label, type, size, url, compact }) {
  node.replaceChildren();
  const kind = family(type);
  if (url && !compact && kind !== "file") {
    const media = document.createElement(kind === "image" ? "img" : kind);
    if (kind === "image") media.alt = label;
    else { media.controls = true; media.preload = "metadata"; }
    media.src = url;
    node.append(media);
  }
  const caption = part("attachment-caption");
  const pdf = type === "application/pdf";
  const title = pdf && url ? document.createElement("a") : part("attachment-name");
  title.className = "attachment-name";
  title.textContent = label;
  caption.append(title);
  if (pdf) caption.append(part("attachment-meta", Number.isSafeInteger(size) ? "PDF · " + formatBytes(size) : "PDF"));
  const actions = part("attachment-actions");
  caption.append(actions);
  node.append(caption);
  return { title, actions };
}

export function updateTransfer(node, message, retry) {
  const caption = node.querySelector(".attachment-caption");
  caption.querySelector(".attachment-transfer")?.remove();
  if (!message && !retry) return;
  const status = document.createElement("small");
  status.className = "attachment-transfer";
  status.textContent = message;
  if (retry) status.append(" ", retry);
  caption.append(status);
}
