import { sampleWorkspace } from "./glass-scene.mjs?v=arb-313";
import { drawGlass } from "./liquid-glass-renderer.mjs?v=0.1.4";

const largeSurfaceSelector = ".recall-results, .about-note-panel";
const surfaceSelector = ".note-tab-group, .note-action-menu, .note-context-menu, .note-folder-submenu, .correction-popover, " + largeSurfaceSelector;
const root = document.documentElement;
const frame = document.getElementById("app-frame");
const settings = document.getElementById("settings-modal");
const reduced = matchMedia("(prefers-reduced-transparency: reduce)");
const forced = matchMedia("(forced-colors: active)");
const moreContrast = matchMedia("(prefers-contrast: more)");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const records = new Map();
let pending = 0;
let pressed = null;
let scrollTimer = 0;
const watched = new Set();

function glassDisabled(material) {
  return reduced.matches || forced.matches || moreContrast.matches || material.frost >= 100;
}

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
  surface.removeAttribute("data-glass-optics");
  records.get(surface)?.plate.remove();
  records.delete(surface);
}

function applyGlass(surface, shape, box, material, lift) {
  const scene = surface.closest(".settings-glass-scene") || frame;
  if (!scene) return;
  const { width, height, radius } = shape;
  const scale = Math.min(1, 540 / Math.max(width, height));
  const source = sampleWorkspace(scene, box, Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)), surfaceSelector);
  if (!source) return;
  let record = records.get(surface);
  if (!record) {
    const plate = document.createElement("span");
    plate.className = "glass-optical-plate";
    plate.setAttribute("aria-hidden", "true");
    const canvas = document.createElement("canvas");
    plate.append(canvas);
    record = { plate, canvas };
    records.set(surface, record);
  }
  record.plate.style.insetBlockStart = surface.scrollTop + "px";
  if (drawGlass(record.canvas, source, { x: 0, y: 0, width: source.width, height: source.height }, radius, material, lift, shape)) {
    surface.dataset.glassOptics = "webgl";
    if (!record.plate.isConnected) surface.append(record.plate);
  } else unmount(surface);
}

function refresh() {
  pending = 0;
  const material = readMaterial();
  const disabled = glassDisabled(material);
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
    const drawerInMotion = surface.matches(".about-note-panel") && (!surface.classList.contains("is-open") || !inView.has(surface));
    if (disabled || drawerInMotion || !width || !height || offscreen ||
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
    applyGlass(surface, shape, box, material, lift);
  }
  preview?.redraw();
}

function drawPreviewArtwork(canvas, width, height) {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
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
  return canvas;
}

function wireLensPreview() {
  const stage = document.querySelector(".settings-lens-stage");
  if (!stage) return null;
  const artwork = stage.querySelector(".settings-lens-backdrop");
  const lens = stage.querySelector(".settings-lens-control");
  const canvas = lens.querySelector("canvas");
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
      lens.removeAttribute("data-glass-optics");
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
    if (glassDisabled(material)) {
      lens.removeAttribute("data-glass-optics");
      canvas.hidden = true;
      return;
    }
    const rendered = inView.has(lens) &&
      drawGlass(canvas, source, { x: left, y: top, width: size, height: size }, size / 2, material, lift);
    canvas.hidden = !rendered;
    if (rendered) lens.dataset.glassOptics = "webgl";
    else lens.removeAttribute("data-glass-optics");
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
document.addEventListener("scroll", () => {
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(schedule, 72);
}, { capture: true, passive: true });
window.addEventListener("resize", schedule);
for (const preference of [reduced, forced, moreContrast, reducedMotion, matchMedia("(prefers-color-scheme: dark)")]) {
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
