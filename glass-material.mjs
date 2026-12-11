import { backgroundRectangles, paintBackground, sampleWorkspace } from "./glass-scene.mjs?v=arb-316";
import { drawGlass, glassSamplingInset } from "./liquid-glass-renderer.mjs?v=arb-316";

import { readGlassMaterial } from "./glass-preferences.mjs?v=desktop-export-layout";
import { drawGlassPreviewScene } from "./glass-preview-scenes.mjs?v=arb-315";
import { gelatinousPull, glassDeformationForSize } from "./vendor/liquid-glass-web/motion.mjs";

const readingOverlaySelector = ".recall-results, .note-action-menu, .note-context-menu, .note-folder-submenu";
const largeSurfaceSelector = ".recall-results, .about-note-panel";
const surfaceSelector = ".note-tab-group, .note-action-menu, .note-context-menu, .note-folder-submenu, .correction-popover, " + largeSurfaceSelector;
const desktop = matchMedia("(min-width: 900px)");
const root = document.documentElement;
const frame = document.getElementById("app-frame");
const settings = document.getElementById("settings-modal");
const reduced = matchMedia("(prefers-reduced-transparency: reduce)");
const forced = matchMedia("(forced-colors: active)");
const moreContrast = matchMedia("(prefers-contrast: more)");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const records = new Map();
let pending = 0;
const queuedRecall = new WeakMap();
let pressed = null;
let scrollTimer = 0;
const watched = new Set();

function glassDisabled(material) {
  return reduced.matches || forced.matches || moreContrast.matches || material.engine === "frost";
}

function markRendered(surface, result) {
  if (result) surface.dataset.glassOptics = "webgl";
  else surface.removeAttribute("data-glass-optics");
  if (result?.polarity) surface.dataset.glassPolarity = result.polarity;
  else surface.removeAttribute("data-glass-polarity");
}

function radiusOf(surface, width, height) {
  const value = getComputedStyle(surface).borderTopLeftRadius;
  const radius = value.endsWith("%") ? parseFloat(value) * Math.min(width, height) / 100 : parseFloat(value);
  return Math.min(width / 2, height / 2, radius || 0);
}

function classicMaterial() {
  return root.dataset.interfaceMaterial === "classic";
}

function schedule() {
  if (!classicMaterial() && !pending) pending = requestAnimationFrame(refresh);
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
  clearTimeout(queuedRecall.get(surface));
  queuedRecall.delete(surface);
  markRendered(surface, false);
  const record=records.get(surface);
  record?.worker?.terminate();
  record?.plate.remove();
  records.delete(surface);
}

function paintRecallAfterResults(surface) {
  clearTimeout(queuedRecall.get(surface));
  queuedRecall.delete(surface);
  if (surface.hasAttribute("data-awaiting-result")) return;
  // The dialog animates in and resizes again when a new result set arrives.
  // Rasterize the settled plate once, after control returns to the reader.
  const timer = setTimeout(() => {
    queuedRecall.delete(surface);
    const material = readGlassMaterial();
    if (!surface.isConnected || surface.hasAttribute("data-awaiting-result") || !surface.open || classicMaterial() || glassDisabled(material)) return;
    const width = surface.offsetWidth, height = surface.offsetHeight;
    if (width && height) applyGlass(surface, {width, height, radius:radiusOf(surface,width,height)}, surface.getBoundingClientRect(), material);
  }, 220);
  queuedRecall.set(surface,timer);
}

function applyGlass(surface, shape, box, material) {
  const scene = surface.closest(".settings-glass-scene") || frame;
  if (!scene) return;
  const { width, height } = shape;
  const readingOverlay = surface.matches(readingOverlaySelector);
  const inset = readingOverlay ? glassSamplingInset(shape, material) : 0;
  const padX = inset * box.width / width;
  const padY = inset * box.height / height;
  const capture = {
    left: box.left - padX, right: box.right + padX,
    top: box.top - padY, bottom: box.bottom + padY,
    width: box.width + 2 * padX, height: box.height + 2 * padY,
  };
  const captureWidth = width + 2 * inset;
  const captureHeight = height + 2 * inset;
  const scale = Math.min(1, 540 / Math.max(captureWidth, captureHeight));
  // Text-bearing overlays reflect the workspace colors without replaying a
  // rasterized copy of the underlying labels and note text beneath their own.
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
  const interaction = { previousPolarity: surface.dataset.glassPolarity };
  if (surface === pressed?.surface && !reducedMotion.matches) {
    interaction.press = 1;
    interaction.x = (pressed.x - box.left) * width / box.width;
    interaction.y = (pressed.y - box.top) * height / box.height;
  }
  const imageWidth=Math.max(1,Math.round(captureWidth*scale)), imageHeight=Math.max(1,Math.round(captureHeight*scale));
  const geometry={...shape,inset};
  let source;
  if (surface.matches(".recall-results")) {
    const background=backgroundRectangles(scene,capture,surfaceSelector);
    const key=JSON.stringify([geometry,material,imageWidth,imageHeight,background,interaction.press,interaction.x,interaction.y,devicePixelRatio]);
    if(key===record.recallKey) return;
    record.recallKey=key;
    const packet={background,imageWidth,imageHeight,geometry,material,interaction:{...interaction,pixelRatio:devicePixelRatio}};
    if (typeof OffscreenCanvas!=="undefined" && typeof Worker!=="undefined" && !record.workerFailed) {
      const generation=(record.generation || 0)+1;
      record.generation=generation;
      try {
        if(!record.worker) {
          record.worker=new Worker(new URL("./recall-glass-worker.mjs",import.meta.url),{type:"module"});
          const failed=()=>{
            if(records.get(surface)!==record) return;
            record.worker?.terminate();
            record.worker=null;
            record.workerFailed=true;
            record.recallKey=null;
            schedule();
          };
          record.worker.onerror=failed;
          record.worker.onmessage=({data})=>{
            if(records.get(surface)!==record || record.generation!==data.generation) { data.bitmap?.close(); return; }
            if(!data.bitmap) { failed(); return; }
            record.canvas.width=data.bitmap.width;
            record.canvas.height=data.bitmap.height;
            record.canvas.getContext("2d",{alpha:false}).drawImage(data.bitmap,0,0);
            data.bitmap.close();
            markRendered(surface,data.result);
            if(!record.plate.isConnected) surface.append(record.plate);
          };
        }
        record.worker.postMessage({...packet,generation});
        return;
      } catch {
        record.worker?.terminate();
        record.worker=null;
        record.workerFailed=true;
      }
    }
    source=document.createElement("canvas");
    if(!paintBackground(source,background,imageWidth,imageHeight)) return;
  } else {
    source=sampleWorkspace(scene,capture,imageWidth,imageHeight,{skip:surfaceSelector,includeText:!readingOverlay});
    if(!source) return;
  }
  const result = drawGlass(record.canvas, source, { x: 0, y: 0, width: source.width, height: source.height },
    { ...shape, inset }, material, interaction);
  markRendered(surface, result);
  if (result && !record.plate.isConnected) surface.append(record.plate);
  if (!result) unmount(surface);
}

function refresh() {
  pending = 0;
  const material = readGlassMaterial();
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
        state.observe(surface, { attributes: true, attributeFilter: ["hidden", "class", "open", "data-awaiting-result"] });
      }
    }
    const width = surface.offsetWidth;
    const height = surface.offsetHeight;
    const box = surface.getBoundingClientRect();
    const viewport = surface.closest(".note-tab-track")?.getBoundingClientRect();
    const offscreen = box.right <= (viewport?.left ?? 0) || box.left >= (viewport?.right ?? innerWidth) ||
      box.bottom <= 0 || box.top >= innerHeight;
    const drawerInMotion = surface.matches(".about-note-panel") && (!surface.classList.contains("is-open") || !inView.has(surface));
    if (disabled || (desktop.matches && surface.matches(".note-tab-group")) ||
        drawerInMotion || !width || !height || offscreen ||
        getComputedStyle(surface).visibility !== "visible") {
      unmount(surface);
      continue;
    }
    if (!settings.hidden && !settings.contains(surface)) {
      unmount(surface);
      continue;
    }
    const shape = { width, height, radius: radiusOf(surface, width, height) };
    if (surface.matches(".recall-results")) paintRecallAfterResults(surface);
    else applyGlass(surface, shape, box, material);
  }
  preview?.redraw(material);
}

function springFrames(spring, startScale) {
  const omega = Math.sqrt(spring.stiffness / spring.mass);
  const decay = spring.damping / (2 * spring.mass);
  const frequency = Math.sqrt(Math.max(0, omega ** 2 - decay ** 2));
  const duration = Math.ceil(6 / decay * 1000);
  const frames = Array.from({ length: 25 }, (_, index) => {
    const seconds = index * duration / 24000;
    const displacement = frequency ? Math.cos(frequency * seconds) + decay / frequency * Math.sin(frequency * seconds) :
      1 + decay * seconds;
    return { scale: String(1 + (startScale - 1) * Math.exp(-decay * seconds) * displacement) };
  });
  frames[frames.length - 1].scale = "1";
  return { frames, duration };
}

function settleGlass(element, material, width, height) {
  if (reducedMotion.matches || !element?.animate || !material.interactive || !material.pressCompression) return;
  const { pressScale } = glassDeformationForSize(width, height);
  const { frames, duration } = springFrames(material.motion.springs.interactive, pressScale);
  element.animate(frames, { duration });
}

function wireLensPreview() {
  const stage = document.querySelector(".settings-lens-stage");
  if (!stage) return null;
  const artwork = stage.querySelector(".settings-lens-backdrop");
  const lens = stage.querySelector(".settings-lens-control");
  const canvas = lens.querySelector("canvas");
  let source;
  const backdrop = document.getElementById("settings-glass-backdrop");
  const rendererStatus = document.getElementById("settings-glass-renderer-status");
  let scene = "";
  let sampleWidth = 0;
  let sampleHeight = 80;
  let material = readGlassMaterial();
  let x = 0;
  let y = 0;
  let grab;

  let nextFrame = 0;

  function redraw(nextMaterial) {
    if (nextMaterial) material = nextMaterial;
    if (nextFrame) return;
    nextFrame = requestAnimationFrame(() => {
      nextFrame = 0;
      draw();
    });
  }

  function move(toX, toY) {
    const roomX = Math.max(0, (stage.clientWidth - sampleWidth) / 2 - 12);
    const roomY = Math.max(0, (stage.clientHeight - sampleHeight) / 2 - 12);
    x = Math.max(-roomX, Math.min(roomX, toX));
    y = Math.max(-roomY, Math.min(roomY, toY));
  }

  function draw() {
    if (classicMaterial()) return;
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    if (!width || !height) {
      markRendered(lens, false);
      canvas.hidden = true;
      return;
    }
    if (!source || source.width !== width || source.height !== height || scene !== backdrop.value) {
      scene = backdrop.value;
      source = drawGlassPreviewScene(artwork, width, height, scene);
    }
    if (!source) return;
    sampleWidth = Math.min(220, width - 24);
    sampleHeight = Math.min(80, height - 24);
    move(x, y);
    const left = (width - sampleWidth) / 2 + x;
    const top = (height - sampleHeight) / 2 + y;
    lens.style.width = sampleWidth + "px";
    lens.style.height = sampleHeight + "px";
    lens.style.left = left + "px";
    lens.style.top = top + "px";
    const pressing = grab && !reducedMotion.matches && material.interactive;
    if (pressing) {
      const pull = gelatinousPull(x - grab.startX, y - grab.startY, sampleWidth, sampleHeight, material.motion.elasticity);
      const { pressScale } = glassDeformationForSize(sampleWidth, sampleHeight);
      const compression = material.pressCompression ? pressScale : 1;
      lens.style.scale = `${pull.sx * compression} ${pull.sy * compression}`;
    } else lens.style.removeProperty("scale");
    const shape = { width: sampleWidth, height: sampleHeight, radius: sampleHeight / 2 };
    const result = !glassDisabled(material) && inView.has(lens) &&
      drawGlass(canvas, source, { ...shape, x: left, y: top }, shape, material, {
        press: pressing ? 1 : 0,
        previousPolarity: lens.dataset.glassPolarity,
      });
    canvas.hidden = !result;
    markRendered(lens, result);
    const mode = result ? "WebGL2" :
      reduced.matches || forced.matches || moreContrast.matches || root.dataset.glassEngine === "solid" ? "Solid" : "CSS frost";
    if (rendererStatus.value !== mode) rendererStatus.value = mode;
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
    settleGlass(lens, material, sampleWidth, sampleHeight);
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
  backdrop.addEventListener("change", () => redraw());
  sizes.observe(stage);
  clips.observe(lens);
  function clear() {
    cancelAnimationFrame(nextFrame);
    nextFrame = 0;
    markRendered(lens, false);
    canvas.hidden = true;
  }
  return { redraw, clear };
}

const preview = wireLensPreview();
document.addEventListener("arbor:glass-material", () => {
  if (classicMaterial()) {
    cancelAnimationFrame(pending);
    pending = 0;
    pressed = null;
    for (const surface of records.keys()) unmount(surface);
    preview?.clear();
  } else schedule();
});
document.addEventListener("scroll", () => {
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(schedule, 72);
}, { capture: true, passive: true });
window.addEventListener("resize", schedule);
for (const preference of [reduced, forced, moreContrast, reducedMotion, matchMedia("(prefers-color-scheme: dark)")]) {
  preference.addEventListener("change", schedule);
}
document.addEventListener("pointerdown", event => {
  if (event.button !== 0 || classicMaterial()) return;
  const surface = event.target.closest(surfaceSelector);
  if (!surface || surface.matches(largeSurfaceSelector)) return;
  const material = readGlassMaterial();
  if (!material.interactive || reducedMotion.matches) return;
  pressed = { surface, material, x: event.clientX, y: event.clientY, id: event.pointerId };
  schedule();
}, true);
document.addEventListener("pointermove", event => {
  if (event.pointerId !== pressed?.id) return;
  const { surface, material, x, y } = pressed;
  const plate = records.get(surface)?.plate;
  if (!plate) return;
  const width = surface.offsetWidth;
  const height = surface.offsetHeight;
  const { tx, ty, sx, sy } = gelatinousPull(event.clientX - x, event.clientY - y, width, height, material.motion.elasticity);
  const compression = material.pressCompression ? glassDeformationForSize(width, height).pressScale : 1;
  plate.style.translate = `${tx}px ${ty}px`;
  plate.style.scale = `${sx * compression} ${sy * compression}`;
}, { passive: true });
for (const event of ["pointerup", "pointercancel"]) {
  window.addEventListener(event, pointer => {
    if (pointer.pointerId !== pressed?.id) return;
    const { surface, material } = pressed;
    const plate = records.get(surface)?.plate;
    if (plate) {
      settleGlass(plate, material, surface.offsetWidth, surface.offsetHeight);
      plate.style.removeProperty("translate");
      plate.style.removeProperty("scale");
    }
    pressed = null;
    schedule();
  }, true);
}
schedule();
