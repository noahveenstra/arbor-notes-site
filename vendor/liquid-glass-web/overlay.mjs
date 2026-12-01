// liquid-glass-web 0.1.4, commit cce668cb757f542069386634cf4eb53df2e0fcd5 (MIT).
export const PIECE_ORDER = [
    "top",
    "bottom",
    "left",
    "right",
    "tl",
    "tr",
    "bl",
    "br"
];
export const SEAM_MARGIN = 1;
function reader(sheet) {
    if ("alpha" in sheet) {
        return (x, y)=>{
            const v = sheet.alpha[y * sheet.size + x];
            return {
                r: v,
                g: v,
                b: v
            };
        };
    }
    return (x, y)=>{
        const k = (y * sheet.size + x) * 3;
        return {
            r: sheet.rgb[k],
            g: sheet.rgb[k + 1],
            b: sheet.rgb[k + 2]
        };
    };
}
function copier(sheet) {
    if ("alpha" in sheet) {
        return (x, y, data, k)=>{
            const v = sheet.alpha[y * sheet.size + x];
            data[k] = v;
            data[k + 1] = v;
            data[k + 2] = v;
        };
    }
    return (x, y, data, k)=>{
        const s = (y * sheet.size + x) * 3;
        data[k] = sheet.rgb[s];
        data[k + 1] = sheet.rgb[s + 1];
        data[k + 2] = sheet.rgb[s + 2];
    };
}
function opaqueTile(copy, x0, y0, width, height, pads, clamp) {
    const { top = 0, right = 0, bottom = 0, left = 0 } = pads;
    const w = left + width + right;
    const h = top + height + bottom;
    const data = new Uint8ClampedArray(w * h * 4);
    for(let j = 0; j < h; j++){
        for(let i = 0; i < w; i++){
            const fi = i - left;
            const fj = j - top;
            const k = (j * w + i) * 4;
            if (clamp || fi >= 0 && fi < width && fj >= 0 && fj < height) {
                copy(x0 + Math.min(width - 1, Math.max(0, fi)), y0 + Math.min(height - 1, Math.max(0, fj)), data, k);
            }
            data[k + 3] = 255;
        }
    }
    return {
        width: w,
        height: h,
        data
    };
}
export function overlayPieces(sheet, margin = SEAM_MARGIN, inset = 0) {
    const { size, slice: rp, radius } = sheet;
    const cssPerPx = radius / rp;
    const at = reader(sheet);
    const clamp = !("alpha" in sheet);
    const step = (a, b)=>Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));
    const nv = Math.max(0, Math.min(rp, Math.floor((radius - margin) / cssPerPx + 1e-9)));
    const face = at(rp, rp);
    let cut = 0;
    for(let i = nv; i < rp; i++){
        cut = Math.max(cut, step(at(i, rp), face), step(at(size - 1 - i, rp), face));
    }
    const k = Math.ceil(inset / cssPerPx - 1e-9) + 1;
    const copy = copier(sheet);
    const tile = (x0, y0, w, h, pads)=>opaqueTile(copy, x0, y0, w, h, pads, clamp);
    return {
        radius,
        band: nv * cssPerPx,
        face,
        cut,
        inset,
        pad: k * cssPerPx,
        tiles: {
            top: tile(rp, 0, 1, rp, {
                top: k
            }),
            bottom: tile(rp, rp + 1, 1, rp, {
                bottom: k
            }),
            left: nv > 0 ? tile(0, rp, nv, 1, {
                left: k
            }) : null,
            right: nv > 0 ? tile(size - nv, rp, nv, 1, {
                right: k
            }) : null,
            tl: tile(0, 0, rp, rp, {
                top: k,
                left: k
            }),
            tr: tile(rp + 1, 0, rp, rp, {
                top: k,
                right: k
            }),
            bl: tile(0, rp + 1, rp, rp, {
                bottom: k,
                left: k
            }),
            br: tile(rp + 1, rp + 1, rp, rp, {
                bottom: k,
                right: k
            })
        }
    };
}
const num = (n)=>String(+n.toFixed(4));
const BEYOND = `x="-50%" y="-50%" width="200%" height="200%"`;
function placement(piece, { radius, band, inset, pad }) {
    const size = num(radius + pad);
    const side = num(band + pad);
    const out = num(inset - pad);
    const back = num(radius + inset);
    const backSide = num(band + inset);
    switch(piece){
        case "top":
            return `x="-50%" y="${out}" width="200%" height="${size}"`;
        case "bottom":
            return `x="-50%" y="100%" width="200%" height="${size}" transform="translate(0 -${back})"`;
        case "left":
            return `x="${out}" y="-50%" width="${side}" height="200%"`;
        case "right":
            return `x="100%" y="-50%" width="${side}" height="200%" transform="translate(-${backSide} 0)"`;
        case "tl":
            return `x="${out}" y="${out}" width="${size}" height="${size}"`;
        case "tr":
            return `x="100%" y="${out}" width="${size}" height="${size}" transform="translate(-${back} 0)"`;
        case "bl":
            return `x="${out}" y="100%" width="${size}" height="${size}" transform="translate(0 -${back})"`;
        case "br":
            return `x="100%" y="100%" width="${size}" height="${size}" transform="translate(-${back} -${back})"`;
    }
}
export function fieldSvg(pieces, urls, asAlpha = false) {
    const { r, g, b } = pieces.face;
    const images = PIECE_ORDER.filter((p)=>urls[p] && (pieces.band > 0 || p !== "left" && p !== "right")).map((p)=>`<image preserveAspectRatio="none" ${placement(p, pieces)} href="${urls[p]}"/>`).join("");
    const field = `<rect ${BEYOND} fill="rgb(${r},${g},${b})"/>${images}`;
    const body = asAlpha ? `<mask id="f" maskUnits="userSpaceOnUse" ${BEYOND}>${field}</mask><rect ${BEYOND} mask="url(#f)"/>` : field;
    return `<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
}
export function fieldDataUrl(svg) {
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
