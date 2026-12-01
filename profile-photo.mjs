const maxBytes = 24 * 1024;
const photoSize = 96;
const allowedImages = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);
const jpegDataURL = "data:image/jpeg;base64,";

export function profilePhotoURL(bytes) {
  if (typeof bytes !== "string" || bytes.length > maxBytes * 4 / 3 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(bytes)) return "";
  try {
    const decoded = atob(bytes);
    if (decoded.length >= 4 && decoded.length <= maxBytes && decoded.startsWith("\xff\xd8\xff") && decoded.endsWith("\xff\xd9")) {
      return jpegDataURL + bytes;
    }
  } catch (_) {}
  return "";
}

export async function prepareProfilePhoto(file) {
  if (!allowedImages.has(file?.type) || !file.size || file.size > 16 * 1024 * 1024) {
    throw new Error("Choose a JPEG, PNG, WebP or HEIC photo under 16 MB.");
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try { await image.decode(); }
    catch (_) { throw new Error("This browser couldn’t read that photo. Try a JPEG or PNG."); }
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = photoSize;
    const context = canvas.getContext("2d");
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    if (!context || !side) throw new Error("Arbor couldn’t prepare that photo.");
    const left = (image.naturalWidth - side) / 2;
    const top = (image.naturalHeight - side) / 2;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, photoSize, photoSize);
    context.drawImage(image, left, top, side, side, 0, 0, photoSize, photoSize);
    const bytes = canvas.toDataURL("image/jpeg", .88).slice(jpegDataURL.length);
    if (!profilePhotoURL(bytes)) throw new Error("Arbor couldn’t prepare that photo.");
    return bytes;
  } finally {
    URL.revokeObjectURL(url);
  }
}
