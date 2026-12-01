// Optical profile adapted from Glisse's optics.ts at e48f8d1 (Kelvin Zhang).
// See vendor/glisse/LICENSE. Layout, drawing and compositing are Arbor's.
const svgNamespace = "http://www.w3.org/2000/svg";
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function lensField(width, height, radius, material, lift = 0) {
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  const half = Math.min(halfWidth, halfHeight);
  const depth = material.depth * half;
  const bend = material.bend * depth / 2;
  const turn = Math.min(half, Math.max(radius, depth));
  const zoom = material.zoom + .16 * lift;

  return function sample(x, y) {
    const dx = x - halfWidth;
    const dy = y - halfHeight;
    const cornerX = Math.abs(dx) - halfWidth + radius;
    const cornerY = Math.abs(dy) - halfHeight + radius;
    const edge = Math.hypot(Math.max(0, cornerX), Math.max(0, cornerY)) +
      Math.min(0, Math.max(cornerX, cornerY)) - radius;

    const turnX = Math.abs(dx) - halfWidth + turn;
    const turnY = Math.abs(dy) - halfHeight + turn;
    let outX = 0;
    let outY = 0;
    if (turnX > 0 && turnY > 0) {
      const length = Math.hypot(turnX, turnY);
      outX = Math.sign(dx) * turnX / length;
      outY = Math.sign(dy) * turnY / length;
    } else if (turnX > turnY) outX = Math.sign(dx);
    else outY = Math.sign(dy);

    const share = clamp(-edge / Math.max(depth, .001), 0, 1);
    const pull = bend * (1 - Math.sqrt((2 - share) * share));
    return {
      x: halfWidth + dx / zoom - outX * pull,
      y: halfHeight + dy / zoom - outY * pull,
      splitX: outX * pull * material.dispersion,
      splitY: outY * pull * material.dispersion,
      outX, outY, edge,
    };
  };
}

function svgElement(name, attributes) {
  const node = document.createElementNS(svgNamespace, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

export function backdropLens(defs, id, width, height, radius, material, lift) {
  const sample = lensField(width, height, radius, material, lift);
  const density = Math.min(1, 260 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * density);
  canvas.height = Math.ceil(height * density);
  const pen = canvas.getContext("2d");
  if (!pen) return null;
  const map = pen.createImageData(canvas.width, canvas.height);
  const scale = Math.max(width, height) * 2;
  const filter = svgElement("filter", {
    id, x: 0, y: 0, width, height, filterUnits: "userSpaceOnUse",
    "color-interpolation-filters": "sRGB",
  });
  // Each color samples a different part of the pulled backdrop. With zero
  // dispersion, one displacement pass can carry all the channels.
  const channels = material.dispersion === 0 || material.bend === 0 ? [0] : [.78, 0, -.78];
  for (const [index, spread] of channels.entries()) {
    for (let row = 0; row < canvas.height; row++) {
      for (let col = 0; col < canvas.width; col++) {
        const x = (col + .5) / canvas.width * width;
        const y = (row + .5) / canvas.height * height;
        const point = sample(x, y);
        const sx = clamp(point.x + spread * point.splitX, .5, width - .5);
        const sy = clamp(point.y + spread * point.splitY, .5, height - .5);
        const at = (row * canvas.width + col) * 4;
        map.data[at] = Math.round(255 * (.5 + (sx - x) / scale));
        map.data[at + 1] = Math.round(255 * (.5 + (sy - y) / scale));
        map.data[at + 3] = 255;
      }
    }
    pen.putImageData(map, 0, 0);
    filter.append(svgElement("feImage", {
      href: canvas.toDataURL(), x: 0, y: 0, width, height,
      preserveAspectRatio: "none", result: "map" + index,
    }));
    filter.append(svgElement("feDisplacementMap", {
      in: "SourceGraphic", in2: "map" + index, scale, xChannelSelector: "R", yChannelSelector: "G",
    }));
    if (channels.length === 1) break;
    const matrix = Array.from({ length: 20 }, (_, n) => n === index * 6 || n === 18 ? 1 : 0);
    filter.append(svgElement("feColorMatrix", { type: "matrix", values: matrix.join(" "), result: "channel" + index }));
  }
  if (channels.length > 1) {
    filter.append(svgElement("feComposite", { in: "channel0", in2: "channel1", operator: "arithmetic", k2: 1, k3: 1, result: "rg" }));
    filter.append(svgElement("feComposite", { in: "rg", in2: "channel2", operator: "arithmetic", k2: 1, k3: 1 }));
  }
  defs.append(filter);
  return filter;
}

function makeCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

// Draws an explicit local backdrop through the lens. The glass samples seven
// positions along the bend, with different weights for red, green and blue.
export function drawLens(canvas, source, bounds, radius, material, lift, tint) {
  const { x, y, width, height } = bounds;
  const density = Math.min(1.25, 220 / Math.max(width, height));
  const columns = Math.max(1, Math.round(width * density));
  const rows = Math.max(1, Math.round(height * density));
  if (canvas.width !== columns) canvas.width = columns;
  if (canvas.height !== rows) canvas.height = rows;
  const pen = canvas.getContext("2d");
  if (!pen) return;
  const output = pen.createImageData(columns, rows);
  const sample = lensField(width, height, radius, material, lift);
  const sourcePixel = (px, py, channel) => {
    const sx = clamp(px, 0, source.width - 1);
    const sy = clamp(py, 0, source.height - 1);
    const left = Math.floor(sx);
    const top = Math.floor(sy);
    const next = Math.min(left + 1, source.width - 1);
    const below = Math.min(top + 1, source.height - 1);
    const fx = sx - left;
    const fy = sy - top;
    const upper = (top * source.width) * 4 + channel;
    const lower = (below * source.width) * 4 + channel;
    return ((1 - fx) * source.data[upper + left * 4] + fx * source.data[upper + next * 4]) * (1 - fy) +
      ((1 - fx) * source.data[lower + left * 4] + fx * source.data[lower + next * 4]) * fy;
  };
  const light = (material.angle + 70) / 180 * Math.PI;
  const lightX = Math.cos(light);
  const lightY = Math.sin(light);
  const shine = (material.rim / 100) * (.8 + .2 * lift);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const ray = sample((col + .5) / density, (row + .5) / density);
      const index = (row * columns + col) * 4;
      if (ray.edge >= .7) continue;
      const dx = ray.splitX;
      const dy = ray.splitY;
      const at = (amount, channel) => sourcePixel(x + ray.x + dx * amount, y + ray.y + dy * amount, channel);
      let red = at(0, 0);
      let green = at(0, 1);
      let blue = at(0, 2);
      if (Math.hypot(dx, dy) > .2) {
        red = (at(1, 0) + at(2 / 3, 0) * 2 / 3 + at(1 / 3, 0) / 3) / 2;
        green = (at(2 / 3, 1) / 3 + at(1 / 3, 1) * 2 / 3 + green + at(-1 / 3, 1) * 2 / 3 + at(-2 / 3, 1) / 3) / 3;
        blue = (at(-1, 2) + at(-2 / 3, 2) * 2 / 3 + at(-1 / 3, 2) / 3) / 2;
      }
      const facing = ray.outX * lightX + ray.outY * lightY;
      const rim = clamp(1 + ray.edge / 1.25, 0, 1) ** 2;
      const lit = clamp(shine * (.22 + .62 * Math.max(facing, -.55 * facing)) * rim, 0, 1);
      output.data[index] = red * (1 - lit) + 255 * lit;
      output.data[index + 1] = green * (1 - lit) + 255 * lit;
      output.data[index + 2] = blue * (1 - lit) + 255 * lit;
      output.data[index + 3] = clamp(.7 - ray.edge, 0, 1) * 255;
    }
  }
  pen.putImageData(output, 0, 0);
  if (tint) {
    pen.globalCompositeOperation = "source-atop";
    pen.fillStyle = tint;
    pen.fillRect(0, 0, columns, rows);
    pen.globalCompositeOperation = "source-over";
  }
}

// Draw just the part of the workspace behind the glass on engines without
// SVG backdrop filters. The pixels stay in this canvas; no DOM is moved.
export function sampleWorkspace(root, box, width, height, skip) {
  const canvas = makeCanvas(width, height);
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  if (!pen) return null;
  const scale = width / box.width;
  pen.fillStyle = getComputedStyle(document.body).backgroundColor;
  pen.fillRect(0, 0, width, height);
  pen.setTransform(scale, 0, 0, height / box.height, -box.left * scale, -box.top * height / box.height);

  const intersects = rect => rect.right > box.left && rect.left < box.right &&
    rect.bottom > box.top && rect.top < box.bottom;
  const range = document.createRange();
  let budget = 400;

  function textOffset(text, lineTop) {
    let min = 0;
    let max = text.length;
    while (min < max) {
      const mid = (min + max) >>> 1;
      range.setStart(text, mid);
      range.setEnd(text, mid + 1);
      if (range.getBoundingClientRect().top < lineTop - .3) min = mid + 1;
      else max = mid;
    }
    return min;
  }

  function paint(element) {
    if (budget-- <= 0 || element.matches(skip)) return;
    const rect = element.getBoundingClientRect();
    if (!intersects(rect)) return;
    const style = getComputedStyle(element);
    if (style.visibility !== "visible" || style.opacity === "0") return;
    if (style.backgroundColor !== "rgba(0, 0, 0, 0)") {
      pen.fillStyle = style.backgroundColor;
      pen.fillRect(rect.left, rect.top, rect.width, rect.height);
    }
    pen.save();
    if (/hidden|clip|auto|scroll/.test(style.overflow)) {
      pen.beginPath();
      pen.rect(rect.left, rect.top, rect.width, rect.height);
      pen.clip();
    }
    for (const child of element.childNodes) {
      if (child instanceof HTMLElement) paint(child);
      else if (child.nodeType === Node.TEXT_NODE && child.textContent.trim()) {
        range.selectNodeContents(child);
        const lines = range.getClientRects();
        if (!lines.length || !intersects(range.getBoundingClientRect())) continue;
        pen.fillStyle = style.color;
        pen.font = `${style.fontWeight} ${parseFloat(style.fontSize) / scale}px ${style.fontFamily}`;
        pen.textBaseline = "middle";
        for (const [index, line] of Array.from(lines).entries()) {
          if (!intersects(line)) continue;
          const start = index === 0 ? 0 : textOffset(child, line.top);
          const end = index === lines.length - 1 ? child.length : textOffset(child, lines[index + 1].top);
          pen.fillText(child.textContent.slice(start, end), line.left, line.top + line.height / 2, line.width);
        }
      }
    }
    pen.restore();
  }
  paint(root);
  return pen.getImageData(0, 0, width, height);
}
