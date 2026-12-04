// Draw just the part of the workspace behind the glass on engines without
// live element uploads. The pixels stay in this canvas; no DOM is moved.
export function sampleWorkspace(root, box, width, height, { skip, includeText = true }) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext("2d", { alpha: false });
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
      else if (includeText && child.nodeType === Node.TEXT_NODE && child.textContent.trim()) {
        range.selectNodeContents(child);
        const lines = range.getClientRects();
        if (!lines.length || !intersects(range.getBoundingClientRect())) continue;
        pen.fillStyle = style.color;
        pen.font = `${style.fontWeight} ${parseFloat(style.fontSize) * (element.currentCSSZoom || 1)}px ${style.fontFamily}`;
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
  return canvas;
}

// Reading overlays sample background colors only. Capture the layout without
// reading canvas pixels back from the GPU, so equal frames can be reused.
export function backgroundRectangles(root, box, skip) {
  const shapes = [];
  const bodyColor = getComputedStyle(document.body).backgroundColor;
  let budget = 400;
  function visit(element, clip) {
    if (--budget < 0 || element.matches(skip)) return;
    const r = element.getBoundingClientRect();
    const left = Math.max(clip.left, r.left), right = Math.min(clip.right, r.right);
    const top = Math.max(clip.top, r.top), bottom = Math.min(clip.bottom, r.bottom);
    if (right <= left || bottom <= top) return;
    const style = getComputedStyle(element);
    if (style.visibility !== "visible" || style.opacity === "0") return;
    if (style.backgroundColor !== "rgba(0, 0, 0, 0)") {
      shapes.push([style.backgroundColor, left-box.left, top-box.top, right-left, bottom-top]);
    }
    const inner = /hidden|clip|auto|scroll/.test(style.overflow) ? {left,right,top,bottom} : clip;
    for (let child=element.firstElementChild; child && budget>0; child=child.nextElementSibling) {
      if (child instanceof HTMLElement) visit(child,inner);
    }
  }
  visit(root,box);
  return {bodyColor,shapes,width:box.width,height:box.height};
}

export function paintBackground(canvas, scene, width, height) {
  canvas.width=width;
  canvas.height=height;
  const pen=canvas.getContext("2d",{alpha:false});
  if(!pen) return false;
  pen.fillStyle=scene.bodyColor;
  pen.fillRect(0,0,width,height);
  pen.setTransform(width/scene.width,0,0,height/scene.height,0,0);
  for(const [color,x,y,w,h] of scene.shapes) {
    pen.fillStyle=color;
    pen.fillRect(x,y,w,h);
  }
  return true;
}
