const sizes = Object.freeze({
  "80": 0.9,
  "90": 1,
  "100": 1.1,
  "115": 1.25,
});

export function uiScaleFactor(value) {
  return sizes[String(value)] ?? sizes["100"];
}

export function normalizeUiScale(value, version) {
  const scale = String(value ?? "");
  if (Number(version) === 2) return Object.hasOwn(sizes, scale) ? scale : "100";

  // v1's default and its former 110% preset both become the new 100% choice;
  // keep the smaller and largest saved presets as distinct sizes.
  return ({ "90": "80", "100": "100", "110": "100", "125": "115" })[scale] || "100";
}
