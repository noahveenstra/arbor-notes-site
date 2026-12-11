import { GLASS_VARIANTS, resolveGlassConfig } from "./vendor/liquid-glass-web/presets.mjs";
import { GLASS_MOTION_PRESETS } from "./vendor/liquid-glass-web/motion.mjs";
import { resolveCssColor } from "./vendor/liquid-glass-web/cssColor.mjs";

export { GLASS_MOTION_PRESETS, resolveCssColor as parseGlassTint };

const range = (label, min, max, step, unit = "") => ({ label, min, max, step, unit });
const select = (label, options) => ({ label, options });

export const GLASS_GROUPS = {
  Material: {
    profile: select("Shape profile", { circle: "Circle", c2squircle: "C² squircle", squircle: "Squircle" }),
    tintMode: select("Tint", { accent: "Workspace accent", preset: "Material default", custom: "Custom color" }),
    tintColor: { label: "Tint color", type: "text" },
    frost: range("Frost", 0, 12, .1, "px"),
    bodyOpacity: range("Body opacity", 0, .75, .01, "%"),
    adaptiveContrast: { label: "Adaptive contrast", type: "checkbox" },
  },
  Optics: {
    refraction: range("Refraction", 0, 1.3, .02),
    ior: range("Refractive index", 1.33, 1.75, .0001),
    bezel: range("Bezel", 8, 24, 1, "px"),
    thickness: range("Thickness", 10, 34, 1, "px"),
    dispersion: range("Dispersion", 0, 1, .02),
    saturate: range("Saturation", .5, 2, .01, "×"),
    brightness: range("Brightness", .6, 1.4, .01, "×"),
    contrast: range("Contrast", .6, 1.4, .01, "×"),
  },
  "Light and shadow": {
    lightAngle: range("Light angle", -180, 180, 1, "°"),
    specular: range("Specular", 0, 1, .02),
    backBounce: range("Back bounce", 0, 1, .01),
    shadow: range("Shadow", 0, .25, .01),
  },
  Motion: {
    motionPreset: select("Feel", { snappy: "Snappy", smooth: "Smooth", bouncy: "Bouncy" }),
    response: range("Response", .2, .7, .02, "s"),
    bounce: range("Bounce", 0, .4, .02),
    elasticity: range("Elasticity", 0, 1.5, .05),
    interactive: { label: "Interactive glow", type: "checkbox" },
    pressCompression: { label: "Press compression", type: "checkbox" },
  },
  Renderer: {
    engine: select("Renderer", { auto: "Automatic", frost: "CSS frost", solid: "Solid" }),
  },
};

export const GLASS_CONTROLS = Object.assign({}, ...Object.values(GLASS_GROUPS));

export function glassDefaults(preset = "clear", motionPreset = "snappy") {
  const seed = GLASS_VARIANTS[preset];
  return {
    version: 3, enabled: true, preset, motionPreset,
    profile: seed.profile, tintMode: "accent", tintColor: "#0e121c",
    frost: seed.blur, bodyOpacity: seed.tintAlpha, adaptiveContrast: seed.adaptiveContrast,
    refraction: seed.strength, ior: seed.ior, bezel: seed.bezel, thickness: seed.thickness,
    dispersion: seed.loupeDispersion, saturate: seed.saturate, brightness: seed.brightness, contrast: seed.contrast,
    lightAngle: seed.lightAngleDeg, specular: seed.highlightColor.a, backBounce: seed.backBounce, shadow: seed.shadowAlpha,
    ...GLASS_MOTION_PRESETS[motionPreset],
    interactive: seed.interactive, pressCompression: seed.pressCompression, engine: "auto",
  };
}

function migrateLegacy(saved, preset) {
  const next = {};
  const oldDefaults = { clear: 3, frosted: 48, opaque: 100 };
  if (saved.preset === "opaque" || saved.frost === 100) next.engine = "solid";
  if (Number.isFinite(saved.frost) && saved.frost !== oldDefaults[saved.preset] &&
      !(saved.version !== 2 && [42, 82].includes(saved.frost))) next.bodyOpacity = saved.frost / 100;
  if (Number.isFinite(saved.blur) && (saved.version === 2 ? saved.blur !== 0 : saved.blur !== 12)) next.frost = saved.blur;
  if (Number.isFinite(saved.saturation) && saved.saturation !== (saved.version === 2 ? 100 : 135)) next.saturate = saved.saturation / 100;
  if (Number.isFinite(saved.bend) && saved.bend !== 1.7) next.refraction = saved.bend / 1.7;
  if (Number.isFinite(saved.depth) && saved.depth !== .55) {
    next.bezel = Math.round(16 * saved.depth / .55);
    next.thickness = Math.round(12 + 18 * saved.depth);
  }
  if (Number.isFinite(saved.dispersion) && saved.dispersion !== 1.4) next.dispersion = saved.dispersion / 2;
  if (Number.isFinite(saved.rim) && saved.rim !== 100) next.specular = saved.rim * .0082;
  if (Number.isFinite(saved.angle) && saved.angle !== 155) next.lightAngle = ((saved.angle + 260) % 360 + 360) % 360 - 180;
  if (Number.isFinite(saved.shadow) && saved.shadow !== 28) next.shadow = saved.shadow / 100;
  return { ...next, preset };
}

export function normalizeGlassMaterial(saved) {
  const preset = saved?.preset === "opaque" ? "tinted" : saved?.preset === "frosted" ? "regular" :
    Object.hasOwn(GLASS_VARIANTS, saved?.preset) ? saved.preset : "clear";
  const motionPreset = Object.hasOwn(GLASS_MOTION_PRESETS, saved?.motionPreset) ? saved.motionPreset : "snappy";
  const material = glassDefaults(preset, motionPreset);
  material.enabled = saved?.enabled !== false;
  const input = saved?.version === 3 ? saved : saved ? migrateLegacy(saved, preset) : {};
  for (const [name, control] of Object.entries(GLASS_CONTROLS)) {
    const value = input[name];
    if (control.options && Object.hasOwn(control.options, value)) material[name] = value;
    else if (control.type === "checkbox" && typeof value === "boolean") material[name] = value;
    else if (control.type === "text" && typeof value === "string" && value.length <= 100 && resolveCssColor(value)) {
      material[name] = value.trim();
    } else if (control.min !== undefined && Number.isFinite(value)) {
      material[name] = Number(Math.min(control.max, Math.max(control.min, value)).toFixed(4));
    }
  }
  return material;
}

export function selectGlassPreset(material, preset) {
  const next = { ...material, preset };
  const defaults = glassDefaults(preset);
  for (const name of ["frost", "bodyOpacity", "dispersion", "saturate", "brightness", "contrast", "lightAngle", "specular", "backBounce", "shadow"]) {
    next[name] = defaults[name];
  }
  if (next.engine === "solid") next.engine = "auto";
  return next;
}

let preferences = glassDefaults();
let applied = false;

export function setGlassMaterial(material) {
  if (applied && preferences === material) return;
  const startRenderer = material.enabled !== false && (!applied || preferences.enabled === false);
  applied = true;
  preferences = material;
  const root = document.documentElement;
  root.dataset.interfaceMaterial = material.enabled === false ? "classic" : "glass";
  root.dataset.glassEngine = material.engine;
  const style = root.style;
  style.setProperty("--glass-frost", `${material.frost}px`);
  style.setProperty("--glass-body-opacity", material.bodyOpacity);
  style.setProperty("--glass-saturate", material.saturate);
  style.setProperty("--glass-brightness", material.brightness);
  style.setProperty("--glass-contrast", material.contrast);
  style.setProperty("--glass-shadow-strength", material.shadow);
  style.setProperty("--glass-body-color", glassTint(material, "var(--workspace-accent)"));
  if (startRenderer) {
    // Keep the CSS material available while the optional optical renderer loads.
    void import("./glass-material.mjs?v=desktop-export-layout").catch(() => {});
  }
  document.dispatchEvent(new Event("arbor:glass-material"));
}

function glassTint(material, accent) {
  if (material.tintMode === "accent") return accent;
  if (material.tintMode === "custom") return material.tintColor;
  const { r, g, b } = GLASS_VARIANTS[material.preset].tintColor;
  return `rgb(${r} ${g} ${b})`;
}

export function readGlassMaterial() {
  const m = preferences;
  const accent = getComputedStyle(document.documentElement).getPropertyValue("--workspace-accent").trim();
  return resolveGlassConfig({
    variant: m.preset, shapeProfile: m.profile,
    refraction: m.refraction, dispersion: m.dispersion, frost: m.frost,
    interactive: m.interactive, adaptiveContrast: m.adaptiveContrast,
    engine: m.engine === "auto" ? "auto" : "frost",
    motion: { preset: m.motionPreset, response: m.response, bounce: m.bounce, elasticity: m.elasticity },
    optics: {
      ior: m.ior, bezel: m.bezel, thickness: m.thickness, barDispersion: m.dispersion,
      saturate: m.saturate, brightness: m.brightness, contrast: m.contrast,
      tintColor: glassTint(m, accent), bodyOpacity: m.bodyOpacity,
      lightAngle: m.lightAngle, specular: m.specular, backBounce: m.backBounce,
      shadowStrength: m.shadow, pressCompression: m.pressCompression,
    },
  });
}
