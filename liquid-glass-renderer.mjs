import { FRAG_HIC_BAR, VERT_FULL } from "./vendor/liquid-glass-web/hicShaders.mjs";
import { createProgram, createTexture } from "./vendor/liquid-glass-web/webgl.mjs";

// The upstream stage shader accepts an ordinary WebGL texture. Arbor captures
// the area under each surface locally and keeps its existing HTML controls
// and editor in the DOM. All surfaces share one context and shader.
let renderer;
let canvas;

function getRenderer() {
  if (renderer !== undefined) return renderer;
  renderer = null;
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.addEventListener("webglcontextlost", event => {
      event.preventDefault();
      document.dispatchEvent(new Event("arbor:glass-material"));
    });
    canvas.addEventListener("webglcontextrestored", () => {
      renderer = undefined;
      document.dispatchEvent(new Event("arbor:glass-material"));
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
    gl.uniform1i(u("uProfile"), 0); // Upstream's circular lens profile.
    gl.uniform4f(u("uBarTone"), 1, 1, 0, 0); // The workspace tint is composited in CSS.
    gl.uniform4f(u("uShadeColor"), .04, .055, .095, .14);
    renderer = { gl, u };
  } catch (error) {
    console.warn("Liquid Glass is using the browser’s frosted backdrop.", error);
  }
  return renderer;
}

export function drawGlass(target, scene, bounds, radius, material, lift, geometry = bounds) {
  const render = getRenderer();
  if (!render || render.gl.isContextLost()) return false;
  const { gl, u } = render;
  const { x, y, width: sourceWidth, height: sourceHeight } = bounds;
  const { width, height } = geometry;
  const density = Math.min(devicePixelRatio || 1, 2, 540 / Math.max(width, height));
  const columns = Math.max(1, Math.round(width * density));
  const rows = Math.max(1, Math.round(height * density));
  if (canvas.width !== columns) canvas.width = columns;
  if (canvas.height !== rows) canvas.height = rows;

  const zoom = material.zoom + .16 * lift;
  const backing = getRendererBacking(columns, rows);
  backing.drawImage(scene, x + sourceWidth * (1 - 1 / zoom) / 2, y + sourceHeight * (1 - 1 / zoom) / 2,
    sourceWidth / zoom, sourceHeight / zoom, 0, 0, columns, rows);

  gl.viewport(0, 0, columns, rows);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, backing.canvas);
  gl.uniform2f(u("uViewportCss"), width, height);
  gl.uniform2f(u("uBufferPx"), columns, rows);
  gl.uniform1f(u("uDpr"), Math.max(1, density));
  gl.uniform4f(u("uSurfRect[0]"), width / 2, height / 2, width, height);
  gl.uniform4f(u("uSurfMeta[0]"), 1, radius, 0, 0);
  gl.uniform4f(u("uBarOptics"), Math.max(.01, radius * material.depth), 12 + 18 * material.depth, 1.5168, .22);
  gl.uniform4f(u("uBarFx"), material.bend / 1.7 * (1 + .18 * lift), material.dispersion / 2, material.blur, material.saturation / 100);
  gl.uniform4f(u("uLightGeom"), (material.angle + 80) * Math.PI / 180, .55, 2.2, .55);
  const shine = Math.min(1, material.rim / 100 * (.82 + .14 * lift));
  gl.uniform4f(u("uHiColor"), 1, 1, 1, shine);
  gl.uniform4f(u("uRing"), 1, 1, 1, shine * .12);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  if (target.width !== columns) target.width = columns;
  if (target.height !== rows) target.height = rows;
  const context = target.getContext("2d", { alpha: false });
  if (!context) return false;
  context.drawImage(canvas, 0, 0);
  return !gl.isContextLost();
}

let backingPen;
function getRendererBacking(width, height) {
  backingPen ??= document.createElement("canvas").getContext("2d", { alpha: false });
  if (backingPen.canvas.width !== width) backingPen.canvas.width = width;
  if (backingPen.canvas.height !== height) backingPen.canvas.height = height;
  return backingPen;
}
