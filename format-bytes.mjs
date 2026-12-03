export function formatBytes(bytes) {
  const units = ["B", "KB", "MB", "GB"];
  let unit = 0;
  while (bytes >= 1000 && unit < units.length - 1) { bytes /= 1000; unit++; }
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(bytes) + " " + units[unit];
}
