// A historical label is display text. Only a structured attachment block
// can keep an immutable original alive.
export const attachmentIdentity = /^web-asset-v1:(image|video|audio|file):([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/u;

export function versionOriginals(versions) {
  const ids = new Set();
  function visit(block) {
    if (block.type === "attachment") {
      const parts = attachmentIdentity.exec(block.attachmentId);
      if (parts) ids.add(parts[2]);
    } else if (block.blocks) block.blocks.forEach(visit);
    else if (block.items) block.items.forEach(item => item.blocks.forEach(visit));
  }
  for (const version of versions) {
    if (version.format !== "arbor.rich-text" || (!version.body.includes("web-asset-v1:") && !version.body.includes("\\u"))) continue;
    const doc = JSON.parse(version.body);
    if (doc.format !== version.format || doc.version !== 1) throw new Error("Unsupported attachment history format.");
    doc.blocks.forEach(visit);
  }
  return [...ids].sort();
}
