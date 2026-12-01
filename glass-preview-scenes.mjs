// The Plasma scene uses Material Lab's upstream wave and color equations.
// See vendor/liquid-glass-web/LICENSE. Grid and Split are Arbor test scenes.
export function drawGlassPreviewScene(canvas, width, height, scene) {
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext("2d", { alpha: false });
  if (!pen) return null;
  if (scene === "plasma") {
    const pixels = pen.createImageData(width, height);
    const time = 1.8;
    for (let y = 0; y < height; y++) {
      const ny = y / height * 2 - 1;
      for (let x = 0; x < width; x++) {
        const nx = (x / width * 2 - 1) * 1.6;
        const wx = nx * 1.15 + .65 * Math.sin(ny * 2.9 + time * .42) + .34 * Math.sin(nx * 2.6 - time * .28);
        const wy = ny * 1.15 + .65 * Math.cos(nx * 2.7 - time * .36) + .34 * Math.sin(ny * 3 + time * .32);
        const v1 = Math.sin(wx * 3.8 + wy * 2.4 + time * .22);
        const v2 = Math.cos(wx * 2.9 - wy * 3.9 - time * .18);
        const v3 = Math.cos(Math.hypot(wx * 1.65, wy * 1.3) * 4.1 - time * .3);
        const ridge = Math.max(0, Math.sin((v1 * .44 + v2 * .33 + v3 * .23 + .16) * Math.PI)) ** 1.75;
        const core = ridge ** 2.8;
        const offset = (y * width + x) * 4;
        pixels.data[offset] = Math.min(206, 6 + ridge * 162 + core * 28);
        pixels.data[offset + 1] = Math.min(162, 32 + ridge * 104 + core * 24);
        pixels.data[offset + 2] = Math.min(72, 36 + (1 - ridge) * 14 + ridge * 6);
        pixels.data[offset + 3] = 255;
      }
    }
    pen.putImageData(pixels, 0, 0);
    return canvas;
  }

  if (scene === "split") {
    pen.fillStyle = "#f4f6fb";
    pen.fillRect(0, 0, width, height);
    pen.fillStyle = "#121723";
    pen.fillRect(width / 2, 0, width / 2, height);
    for (let x = 12; x < width; x += 18) {
      pen.fillStyle = x < width / 2 ? "#c4cadc" : "#353c50";
      pen.fillRect(x, 0, 1, height);
    }
    return canvas;
  }

  pen.fillStyle = "#15182a";
  pen.fillRect(0, 0, width, height);
  pen.strokeStyle = "#535978";
  pen.beginPath();
  for (let x = 0; x < width; x += 15) {
    pen.moveTo(x + .5, 0);
    pen.lineTo(x + .5, height);
  }
  for (let y = 0; y < height; y += 15) {
    pen.moveTo(0, y + .5);
    pen.lineTo(width, y + .5);
  }
  pen.stroke();
  const colors = ["#ff8459", "#f7c95e", "#6ce0c2", "#7d9dff", "#f79cc9"];
  for (const [index, color] of colors.entries()) {
    pen.fillStyle = color;
    pen.fillRect(0, (index + 1) * height / 6, width, 2);
  }
  return canvas;
}
