// liquid-glass-web 0.1.4, commit cce668cb757f542069386634cf4eb53df2e0fcd5 (MIT).
export function roundedRectSdf(px, py, halfW, halfH, radius) {
    const r = Math.min(radius, halfW, halfH);
    const qx = Math.abs(px) - (halfW - r);
    const qy = Math.abs(py) - (halfH - r);
    const sx = px < 0 ? -1 : 1;
    const sy = py < 0 ? -1 : 1;
    if (qx > 0 && qy > 0) {
        const len = Math.hypot(qx, qy);
        return {
            distance: len - r,
            nx: sx * qx / len,
            ny: sy * qy / len
        };
    }
    if (qx > qy) return {
        distance: qx - r,
        nx: sx,
        ny: 0
    };
    return {
        distance: qy - r,
        nx: 0,
        ny: sy
    };
}
