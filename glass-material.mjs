import { backdropLens, drawLens, sampleWorkspace } from "./glass-optics.mjs?v=arb-305-recall-toolbar";

const largeSurfaceSelector = ".recall-results, .about-note-panel";
const surfaceSelector = ".note-tab-group, .note-action-menu, .note-context-menu, .note-folder-submenu, .correction-popover, " + largeSurfaceSelector;
const root = document.documentElement;
const frame = document.getElementById("app-frame");
const settings = document.getElementById("settings-modal");
const reduced = matchMedia("(prefers-reduced-transparency: reduce)");
const forced = matchMedia("(forced-colors: active)");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const nativeBackdrop = /Chrom(?:e|ium)\//.test(navigator.userAgent) && CSS.supports("backdrop-filter", 'url("#arbor-glass")');
const records = new Map();
const filters = new Map();
// Maps belong to one document and are shared by surfaces with the same geometry.
const defs = document.createElementNS("http://www.w3.org/2000/svg", "svg");
defs.classList.add("glass-filter-defs");
defs.setAttribute("aria-hidden", "true");
document.body.append(defs);

let nextFilter = 0;
let pending = 0;
let pressed = null;
let scrollTimer = 0;
const watched = new Set();
let engine;
let engineRequested = false;

function loadGlisse() {
  if (engineRequested) return;
  engineRequested = true;
  // Keep React off the workspace's critical path. Its only roots are the
  // non-interactive glass layers, so it never owns an Arbor control.
  import("./glisse-engine.mjs?v=1.0.1-19.2.7").then(module => {
    engine = module;
    schedule();
  }).catch(() => {});
}

function mountGlisse(parent) {
  const mount = document.createElement("div");
  mount.className = "arbor-glisse-mount";
  mount.setAttribute("aria-hidden", "true");
  parent.append(mount);
  return { mount, root: engine.createRoot(mount) };
}

function renderGlisse(face, material, lift) {
  const style = {
    "--lg-glass-depth": material.depth,
    "--lg-glass-bend": material.bend,
    "--lg-glass-dispersion": material.dispersion,
    "--lg-glass-zoom": material.zoom + .16 * lift,
    "--lg-blur": material.blur + "px",
    "--lg-saturate": material.saturation / 100,
    "--lg-rim-shine": material.rim / 100,
  };
  face.root.render(engine.createElement(engine.Glass, { className: "arbor-glisse-face", style }));
}

function removeGlisse(face) {
  if (!face) return;
  face.root.unmount();
  face.mount.remove();
}

function mountBackdrop(parent) {
  const image = document.createElement("img");
  image.alt = "";
  image.className = "arbor-glisse-source";
  image.setAttribute("aria-hidden", "true");
  image.setAttribute("data-glisse-backdrop", "");
  parent.append(image);
  return image;
}

function updateBackdrop(image, canvas) {
  // Glisse can cache a still image's texture. A live canvas would redraw
  // and upload every tab and menu on every frame, even when nothing moved.
  const url = canvas.toDataURL();
  if (image.src !== url) image.src = url;
}

const backing = document.createElement("canvas");
const backingPen = backing.getContext("2d");

function readMaterial() {
  const style = getComputedStyle(root);
  const value = (name, fallback) => {
    const number = parseFloat(style.getPropertyValue("--glass-setting-" + name));
    return Number.isFinite(number) ? number : fallback;
  };
  return {
    frost: value("frost", 3),
    blur: value("blur", 0),
    saturation: value("saturation", 100),
    depth: value("depth", .55),
    bend: value("bend", 1.7),
    dispersion: value("dispersion", 1.4),
    zoom: value("zoom", 1.29),
    rim: value("rim", 100),
    angle: value("angle", 155),
    size: value("size", 150),
  };
}

function radiusOf(surface, width, height) {
  const value = getComputedStyle(surface).borderTopLeftRadius;
  const radius = value.endsWith("%") ? parseFloat(value) * Math.min(width, height) / 100 : parseFloat(value);
  return Math.min(width / 2, height / 2, radius || 0);
}

function schedule() {
  if (!pending) pending = requestAnimationFrame(refresh);
}

const sizes = new ResizeObserver(schedule);
const inView = new WeakSet();
const clips = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (entry.intersectionRatio >= .99) inView.add(entry.target);
    else inView.delete(entry.target);
  }
  schedule();
}, { threshold: .99 });
const state = new MutationObserver(schedule);
state.observe(root, { attributes: true, attributeFilter: ["data-theme", "data-accent", "data-ui-scale"] });
state.observe(settings, { attributes: true, attributeFilter: ["hidden"] });
const aboutDrawer = document.getElementById("about-note-panel");
const editor = document.getElementById("rich-editor");
new MutationObserver(() => {
  if (aboutDrawer.classList.contains("is-open")) schedule();
}).observe(editor, { childList: true });
const tabs = document.getElementById("note-tab-strip");
const tabChanges = new MutationObserver(changes => {
  if (changes.some(change => [...change.addedNodes, ...change.removedNodes].some(node => node instanceof HTMLElement && node.matches(".note-tab-group, .note-tab-track, .note-tab-list")))) schedule();
});
if (tabs) {
  tabChanges.observe(tabs, { subtree: true, childList: true });
  state.observe(tabs, { attributes: true, attributeFilter: ["hidden"] });
}

function unmount(surface) {
  const record = records.get(surface);
  if (!record) return;
  surface.removeAttribute("data-glass-optics");
  surface.style.removeProperty("--glass-optical-filter");
  removeGlisse(record.face);
  record.plate?.remove();
  records.delete(surface);
}

function applyBackdrop(surface, shape, material, lift, record) {
  const { width, height, radius } = shape;
  const key = [width, height, radius, material.depth, material.bend, material.dispersion, material.zoom, lift].join("/");
  let filter = filters.get(key);
  if (!filter) {
    filter = backdropLens(defs, "arbor-glass-" + (++nextFilter), width, height, radius, material, lift);
    if (!filter) return;
    filters.set(key, filter);
  }
  record.filter = filter;
  surface.dataset.glassOptics = "backdrop";
  surface.style.setProperty("--glass-optical-filter", 'url("#' + filter.id + '")');
}

function applyCanvas(surface, shape, box, material, lift, record) {
  const scene = surface.closest(".settings-glass-scene") || frame;
  if (!scene) return;
  const large = surface.matches(largeSurfaceSelector);
  // A large, mostly frosted panel can use a smaller backdrop texture.
  // Glisse still renders the rim at the panel's displayed size.
  const scale = large ? Math.min(1, 480 / Math.max(shape.width, shape.height)) : 1;
  const width = Math.max(1, Math.round(shape.width * scale));
  const height = Math.max(1, Math.round(shape.height * scale));
  const source = sampleWorkspace(scene, box, width, height, surfaceSelector);
  if (!source) return;
  if (!record.canvas) {
    record.plate = document.createElement("span");
    record.plate.className = "glass-optical-plate";
    record.plate.setAttribute("aria-hidden", "true");
    record.canvas = document.createElement("canvas");
    record.plate.append(record.canvas);
    surface.append(record.plate);
  }
  record.plate.style.insetBlockStart = surface.scrollTop + "px";
  if (engine && backingPen && inView.has(surface)) {
    if (!record.source) {
      record.source = mountBackdrop(record.plate);
      record.face = mountGlisse(record.plate);
    }
    if (backing.width !== width) backing.width = width;
    if (backing.height !== height) backing.height = height;
    backingPen.putImageData(source, 0, 0);
    updateBackdrop(record.source, backing);
    renderGlisse(record.face, material, lift);
  } else if (record.face) {
    removeGlisse(record.face);
    record.face = null;
    record.source.remove();
    record.source = null;
  }
  if (!record.face?.mount.querySelector('.lg-glass[data-drawn="whole"]')) {
    drawLens(record.canvas, source, { x: 0, y: 0, width, height }, shape.radius * scale, { ...material, blur: material.blur * scale }, lift);
  }
  surface.style.removeProperty("--glass-optical-filter");
  record.filter = null;
  surface.dataset.glassOptics = "canvas";
}

function refresh() {
  pending = 0;
  const material = readMaterial();
  const disabled = reduced.matches || forced.matches || material.frost >= 100;
  const surfaces = new Set(document.querySelectorAll(surfaceSelector));
  for (const surface of watched) {
    if (surfaces.has(surface)) continue;
    sizes.unobserve(surface);
    clips.unobserve(surface);
    watched.delete(surface);
    unmount(surface);
  }
  for (const surface of surfaces) {
    if (!watched.has(surface)) {
      watched.add(surface);
      sizes.observe(surface);
      clips.observe(surface);
      if (!surface.matches(".note-tab-group")) {
        state.observe(surface, { attributes: true, attributeFilter: ["hidden", "class", "open"] });
      }
    }
    const width = surface.offsetWidth;
    const height = surface.offsetHeight;
    const box = surface.getBoundingClientRect();
    const viewport = surface.closest(".note-tab-track")?.getBoundingClientRect();
    const offscreen = box.right <= (viewport?.left ?? 0) || box.left >= (viewport?.right ?? innerWidth) ||
      box.bottom <= 0 || box.top >= innerHeight;
    const large = surface.matches(largeSurfaceSelector);
    const drawerInMotion = surface.matches(".about-note-panel") && (!surface.classList.contains("is-open") || !inView.has(surface));
    if (disabled || drawerInMotion || !width || !height || (!large && width * height > 80_000) || offscreen ||
        getComputedStyle(surface).visibility !== "visible") {
      unmount(surface);
      continue;
    }
    if (!settings.hidden && !settings.contains(surface)) {
      unmount(surface);
      continue;
    }
    const shape = { width, height, radius: radiusOf(surface, width, height) };
    const lift = surface === pressed && !reducedMotion.matches ? 1 : 0;
    const record = records.get(surface) || {};
    records.set(surface, record);
    loadGlisse();
    if (!engine && nativeBackdrop) {
      if (!large) applyBackdrop(surface, shape, material, lift, record);
    }
    else applyCanvas(surface, shape, box, material, lift, record);
  }

  // Retain frequently reused shapes, but stop an advanced slider drag from
  // accumulating one SVG filter per value for the rest of the session.
  if (filters.size > 32) {
    const active = new Set([...records.values()].map(record => record.filter));
    for (const [key, filter] of filters) {
      if (!active.has(filter)) {
        filter.remove();
        filters.delete(key);
      }
      if (filters.size <= 32) break;
    }
  }
  preview?.redraw();
}

function drawPreviewArtwork(canvas, width, height) {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = "#092636";
  ctx.fillRect(0, 0, width, height);
  const step = Math.max(26, width / 12);
  // Offset curved bands give the lens both color and fine edges to reveal.
  for (let i = -3; i < 13; i++) {
    const left = i * step;
    const color = ctx.createLinearGradient(left, 0, left + step * 2, height);
    color.addColorStop(0, i % 3 === 0 ? "#71bdd5" : "#153c54");
    color.addColorStop(.23, "#d4f2eb");
    color.addColorStop(.42, "#63a9c4");
    color.addColorStop(.64, "#15465f");
    color.addColorStop(.89, "#081a28");
    color.addColorStop(1, "#57b7bf");
    ctx.beginPath();
    ctx.moveTo(left - width * .2, -2);
    ctx.bezierCurveTo(left + step * 1.3, height * .1, left - step * 2.5, height * .6, left + step * 3, height + 2);
    ctx.lineTo(left + step * 3.87, height + 2);
    ctx.bezierCurveTo(left + step * .1, height * .6, left + step * 3.75, height * .1, left - width * .2 + step * .87, -2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = "rgb(210 251 242 / 33%)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  return ctx.getImageData(0, 0, width, height);
}

function wireLensPreview() {
  const stage = document.querySelector(".settings-lens-stage");
  if (!stage) return null;
  const artwork = stage.querySelector(".settings-lens-backdrop");
  const lens = stage.querySelector(".settings-lens-control");
  const canvas = lens.querySelector("canvas");
  let backdrop;
  let face;
  let source;
  let size = 0;
  let x = 0;
  let y = 0;
  let grab;
  let lift = 0;
  let nextFrame = 0;

  function redraw() {
    if (nextFrame) return;
    nextFrame = requestAnimationFrame(() => {
      nextFrame = 0;
      draw(readMaterial());
    });
  }

  function move(toX, toY) {
    const spare = 2 + .04 * size;
    const roomX = Math.max(0, (stage.clientWidth - size) / 2 - spare);
    const roomY = Math.max(0, (stage.clientHeight - size) / 2 - spare);
    x = Math.max(-roomX, Math.min(roomX, toX));
    y = Math.max(-roomY, Math.min(roomY, toY));
  }

  function draw(material) {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    if (!width || !height) {
      removeGlisse(face);
      face = null;
      canvas.hidden = true;
      return;
    }
    const resized = !source || source.width !== width || source.height !== height;
    if (resized) source = drawPreviewArtwork(artwork, width, height);
    if (!source) return;
    size = Math.min(material.size, width - 18, height - 18);
    move(x, y);
    const left = (width - size) / 2 + x;
    const top = (height - size) / 2 + y;
    lens.style.width = size + "px";
    lens.style.height = size + "px";
    // Layout offsets and the artwork both follow Arbor's CSS zoom, including
    // in WebKit where a translated panel can use a different coordinate scale.
    lens.style.left = left + "px";
    lens.style.top = top + "px";
    const to = grab && !reducedMotion.matches ? 1 : 0;
    lift = Math.abs(to - lift) < .01 || reducedMotion.matches ? to : lift + (to - lift) * .18;
    if (reduced.matches || forced.matches || material.frost >= 100) {
      removeGlisse(face);
      face = null;
      canvas.hidden = true;
      return;
    }
    loadGlisse();
    // A settings scroller can clip the entire backdrop when this panel
    // first opens. Mount once the lens and its backing are in view.
    if (engine && inView.has(lens)) {
      if (!backdrop) {
        backdrop = mountBackdrop(stage);
        updateBackdrop(backdrop, artwork);
      } else if (resized) updateBackdrop(backdrop, artwork);
      face ??= mountGlisse(lens);
      renderGlisse(face, material, lift);
    } else if (face) {
      removeGlisse(face);
      face = null;
    }
    if (!face?.mount.querySelector('.lg-glass[data-drawn="whole"]')) {
      canvas.hidden = false;
      drawLens(canvas, source, { x: left, y: top, width: size, height: size }, size / 2, material, lift);
    }
    if (lift !== to) {
      // Only animate this small, explicit backdrop while the lens is lifting.
      redraw();
    }
  }

  lens.addEventListener("pointerdown", event => {
    if (event.button !== 0 || grab) return;
    event.preventDefault();
    lens.focus({ preventScroll: true });
    const scale = stage.getBoundingClientRect().width / stage.clientWidth;
    lens.setPointerCapture(event.pointerId);
    grab = { x: event.clientX, y: event.clientY, startX: x, startY: y, scale, id: event.pointerId };
    lens.dataset.held = "";
    redraw();
  });
  lens.addEventListener("pointermove", event => {
    if (event.pointerId !== grab?.id) return;
    event.preventDefault();
    move(grab.startX + (event.clientX - grab.x) / grab.scale, grab.startY + (event.clientY - grab.y) / grab.scale);
    redraw();
  });
  lens.addEventListener("lostpointercapture", () => {
    grab = null;
    lens.removeAttribute("data-held");
    redraw();
  });
  const keys = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  lens.addEventListener("keydown", event => {
    const direction = keys[event.key];
    if (!direction) return;
    event.preventDefault();
    const step = event.shiftKey ? 40 : 10;
    move(x + direction[0] * step, y + direction[1] * step);
    redraw();
  });
  sizes.observe(stage);
  clips.observe(lens);
  return { redraw };
}

const preview = wireLensPreview();
document.addEventListener("arbor:glass-material", schedule);
document.addEventListener("scroll", event => {
  if (engine || !nativeBackdrop) {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(schedule, 72);
  } else if (event.target instanceof Element && event.target.closest(".note-tab-track")) schedule();
}, { capture: true, passive: true });
window.addEventListener("resize", schedule);
for (const preference of [reduced, forced, reducedMotion, matchMedia("(prefers-color-scheme: dark)")]) {
  preference.addEventListener("change", schedule);
}
document.addEventListener("pointerdown", event => {
  pressed = event.target.closest(surfaceSelector);
  if (pressed?.matches(largeSurfaceSelector)) pressed = null;
  if (pressed) schedule();
}, true);
for (const event of ["pointerup", "pointercancel"]) {
  window.addEventListener(event, () => {
    if (!pressed) return;
    pressed = null;
    schedule();
  }, true);
}
schedule();
