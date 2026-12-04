import { FRAG_HIC_BAR, VERT_FULL } from "./vendor/liquid-glass-web/hicShaders.mjs";
import { createProgram, createTexture } from "./vendor/liquid-glass-web/webgl.mjs";
import { solveAdaptiveLegibility } from "./vendor/liquid-glass-web/legibility.mjs";
import { glassDeformationForSize } from "./vendor/liquid-glass-web/motion.mjs";

const profileID = { circle: 0, c2squircle: 1, squircle: 2 };
const rgb = ({ r, g, b }) => [r / 255, g / 255, b / 255];

// The upstream stage shader accepts an ordinary WebGL texture. Arbor captures
// the area under each surface locally and keeps its existing HTML controls
// and editor in the DOM. Each rendering thread reuses its context and shader.
const makeCanvas = () => typeof document === "undefined" ? new OffscreenCanvas(1,1) : document.createElement("canvas");
let renderer;
let canvas;

function getRenderer() {
  if (renderer !== undefined) return renderer;
  renderer = null;
  if (!canvas) {
    canvas = makeCanvas();
    canvas.addEventListener("webglcontextlost", event => {
      event.preventDefault();
      globalThis.document?.dispatchEvent(new Event("arbor:glass-material"));
    });
    canvas.addEventListener("webglcontextrestored", () => {
      renderer = undefined;
      globalThis.document?.dispatchEvent(new Event("arbor:glass-material"));
    });
  }
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false });
  if (!gl) return null;

  try {
    const { p, u } = createProgram(gl, VERT_FULL, FRAG_HIC_BAR);
    gl.useProgram(p);
    const textureOptions = { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, filter: gl.LINEAR };
    gl.activeTexture(gl.TEXTURE1);
    createTexture(gl, 1, 1, textureOptions);
    gl.uniform1i(u("uChromeTex"), 1); // The actual chrome is live HTML.
    gl.activeTexture(gl.TEXTURE0);
    createTexture(gl, 1, 1, textureOptions);
    gl.uniform1i(u("uSceneTex"), 0);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.uniform1i(u("uSurfaceCount"), 1);
    renderer = { gl, u };
  } catch (error) {
    console.warn("Liquid Glass is using the browser’s frosted backdrop.", error);
  }
  return renderer;
}

// Match the upstream shader's maximum Snell displacement and frost tap
// radius so its samples can reach past the panel without repeating edge pixels.
export function glassSamplingInset({ radius }, material) {
  const displacement = material.strength > 0 ? Math.min(radius, material.bezel) * (1 - material.minJacobian) : 0;
  return Math.ceil(displacement + material.blur * 1.45 + 1);
}

export function drawGlass(target, scene, bounds, geometry, material, interaction = {}) {
  const render = getRenderer();
  if (!render || render.gl.isContextLost()) return false;
  const { gl, u } = render;
  const { x, y, width: sourceWidth, height: sourceHeight } = bounds;
  const { width, height, radius, inset = 0 } = geometry;
  const viewportWidth = width + 2 * inset;
  const viewportHeight = height + 2 * inset;
  const density = Math.min(interaction.pixelRatio || globalThis.devicePixelRatio || 1, 2, 540 / Math.max(viewportWidth, viewportHeight));
  const columns = Math.max(1, Math.round(width * density));
  const rows = Math.max(1, Math.round(height * density));
  const pad = Math.round(inset * density);
  const bufferWidth = columns + 2 * pad;
  const bufferHeight = rows + 2 * pad;
  if (canvas.width !== bufferWidth) canvas.width = bufferWidth;
  if (canvas.height !== bufferHeight) canvas.height = bufferHeight;

  const backing = getRendererBacking(bufferWidth, bufferHeight);
  backing.drawImage(scene, x, y, sourceWidth, sourceHeight, 0, 0, bufferWidth, bufferHeight);
  const tint = material.tintColor;
  const legibility = material.adaptiveContrast ? solveAdaptiveLegibility(
    backdropSamples(backing.canvas, material, pad, columns, rows),
    { baseTintAlpha: 0, previousPolarity: interaction.previousPolarity },
  ) : null;
  const scrim = legibility?.scrimRgb || [0, 0, 0];
  const lightRing = material.edgeRingLight;
  const glow = material.interactive ? interaction.press || 0 : 0;
  const deformation = glassDeformationForSize(width, height, material.pressCompression && material.interactive);
  const strength = material.strength * (1 + (deformation.pressOpticalGain - 1) * glow);

  gl.viewport(0, 0, bufferWidth, bufferHeight);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, backing.canvas);
  gl.uniform2f(u("uViewportCss"), viewportWidth, viewportHeight);
  gl.uniform2f(u("uBufferPx"), bufferWidth, bufferHeight);
  gl.uniform1f(u("uDpr"), Math.max(1, density));
  gl.uniform4f(u("uSurfRect[0]"), viewportWidth / 2, viewportHeight / 2, width, height);
  gl.uniform4f(u("uSurfMeta[0]"), 1, radius, 0, 0);
  gl.uniform4f(u("uSurfState[0]"), 0, 0, legibility ? 1 : 0, 0);
  gl.uniform4f(u("uSurfTouch[0]"), (interaction.x ?? width / 2) + inset, (interaction.y ?? height / 2) + inset, glow, deformation.touchGlowRadius);
  gl.uniform1i(u("uProfile"), profileID[material.profile]);
  gl.uniform4f(u("uBarOptics"), material.bezel, material.thickness, material.ior, material.minJacobian);
  gl.uniform4f(u("uBarFx"), strength, material.dispersion, material.blur, material.saturate);
  gl.uniform4f(u("uBarTone"), material.brightness, material.contrast, material.tintAlpha, material.rimAlphaMin);
  gl.uniform3f(u("uBodyColor"), ...rgb(tint));
  gl.uniform4f(u("uScrim"), scrim[0] / 255, scrim[1] / 255, scrim[2] / 255, legibility?.scrimAlpha || 0);
  gl.uniform1i(u("uFgDark"), legibility?.polarity === "dark" ? 1 : 0);
  gl.uniform4f(u("uLightGeom"), material.lightAngleDeg * Math.PI / 180, material.lightLift, material.lightExponent, material.backBounce);
  gl.uniform4f(u("uHiColor"), ...rgb(material.highlightColor), material.highlightColor.a);
  gl.uniform4f(u("uShadeColor"), ...rgb(material.shadeColor), material.shadeColor.a);
  gl.uniform4f(u("uRing"), lightRing ? 1 : .06, lightRing ? 1 : .07, lightRing ? 1 : .1, material.edgeRingAlpha);
  gl.uniform1f(u("uShadowAlpha"), material.shadowAlpha);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  if (target.width !== columns) target.width = columns;
  if (target.height !== rows) target.height = rows;
  const context = target.getContext("2d", { alpha: false });
  if (!context) return false;
  context.drawImage(canvas, pad, pad, columns, rows, 0, 0, columns, rows);
  return !gl.isContextLost() && { polarity: legibility?.polarity };
}

let backingPen;
function getRendererBacking(width, height) {
  backingPen ??= makeCanvas().getContext("2d", { alpha: false });
  if (backingPen.canvas.width !== width) backingPen.canvas.width = width;
  if (backingPen.canvas.height !== height) backingPen.canvas.height = height;
  return backingPen;
}


let samplePen;
function backdropSamples(canvas, material, pad, width, height) {
  if (!samplePen) {
    const sample = makeCanvas();
    sample.width = sample.height = 4;
    samplePen = sample.getContext("2d", { alpha: false, willReadFrequently: true });
  }
  samplePen.drawImage(canvas, pad, pad, width, height, 0, 0, 4, 4);
  const { data } = samplePen.getImageData(0, 0, 4, 4);
  const samples = [];
  const { tintAlpha, tintColor, saturate, brightness, contrast } = material;
  const compose = (value, luminance, tint) => {
    const saturated = luminance + (value - luminance) * saturate;
    const toned = Math.max(0, Math.min(255, ((saturated - 127.5) * contrast + 127.5) * brightness));
    return toned * (1 - tintAlpha) + tint * tintAlpha;
  };
  for (let offset = 0; offset < data.length; offset += 4) {
    const [r, g, b] = data.subarray(offset, offset + 3);
    const luminance = r * .2126 + g * .7152 + b * .0722;
    samples.push([compose(r, luminance, tintColor.r), compose(g, luminance, tintColor.g), compose(b, luminance, tintColor.b)]);
  }
  return samples;
}
