// liquid-glass-web 0.1.4, commit cce668cb757f542069386634cf4eb53df2e0fcd5 (MIT).
export const GLASS_MOTION_PRESETS = {
    snappy: {
        response: 0.36,
        bounce: 0.14,
        elasticity: 1.0
    },
    smooth: {
        response: 0.44,
        bounce: 0.0,
        elasticity: 0.6
    },
    bouncy: {
        response: 0.42,
        bounce: 0.28,
        elasticity: 1.35
    }
};
export const clamp01 = (v)=>Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
export function smoothstep(edge0, edge1, x) {
    if (!Number.isFinite(edge0) || !Number.isFinite(edge1) || !Number.isFinite(x)) return 0;
    if (edge1 === edge0) return x < edge0 ? 0 : 1;
    const t = clamp01((x - edge0) / (edge1 - edge0));
    return t * t * (3 - 2 * t);
}
export function springFromDurationBounce(responseSec, bounce = 0) {
    const safeResponse = Number.isFinite(responseSec) ? responseSec : 0.36;
    const safeBounce = Number.isFinite(bounce) ? bounce : 0;
    const response = Math.max(0.08, Math.min(1.5, safeResponse));
    const clampedBounce = Math.max(-0.35, Math.min(0.45, safeBounce));
    const omega0 = 2 * Math.PI / response;
    const zeta = clampedBounce >= 0 ? 1 - clampedBounce : 1 / (1 + clampedBounce);
    const stiffness = omega0 * omega0;
    const damping = 2 * zeta * omega0;
    return {
        type: "spring",
        stiffness: Number(stiffness.toFixed(2)),
        damping: Number(damping.toFixed(2)),
        mass: 1
    };
}
export function springDampingRatio(spring) {
    const m = spring.mass ?? 1;
    return spring.damping / (2 * Math.sqrt(spring.stiffness * m));
}
export const GLASS_SPRINGS = {
    micro: springFromDurationBounce(0.22, 0.0),
    snappy: springFromDurationBounce(0.36, 0.0),
    interactive: springFromDurationBounce(0.42, 0.14),
    loupeLift: springFromDurationBounce(0.34, 0.18),
    loupeSettle: springFromDurationBounce(0.38, 0.08),
    morph: springFromDurationBounce(0.48, 0.1)
};
export const GLASS_PHYSICS = {
    rubberbandCoeff: 0.36,
    tabRubberbandDim: 10,
    controlRubberbandDim: 10,
    flickDeceleration: 0.985,
    maxReleaseVelocity: 1800,
    pressOpticalGain: 1.12,
    sminMergeRadiusPx: 22
};
export function glassDeformationForSize(widthPx, heightPx, pressCompression = true) {
    const characteristic = Math.sqrt(Math.max(1, widthPx) * Math.max(1, heightPx));
    const sizeNorm = clamp01((characteristic - 28) / (180 - 28));
    const ease = smoothstep(0, 1, sizeNorm);
    return {
        pressScale: Number((0.945 + ease * (0.988 - 0.945)).toFixed(4)),
        maxVelocityStretch: Number((0.085 - ease * (0.085 - 0.015)).toFixed(4)),
        crossAxisRatio: 0.48,
        pressOpticalGain: pressCompression ? GLASS_PHYSICS.pressOpticalGain : 1.0,
        touchGlowRadius: Number(Math.max(34, Math.min(92, characteristic * 1.15)).toFixed(1))
    };
}
export function rubberband(overshootPx, dimensionPx = GLASS_PHYSICS.tabRubberbandDim, coeff = GLASS_PHYSICS.rubberbandCoeff) {
    if (!Number.isFinite(overshootPx) || !Number.isFinite(dimensionPx) || !Number.isFinite(coeff) || overshootPx === 0 || dimensionPx <= 0 || coeff <= 0) {
        return 0;
    }
    const sign = Math.sign(overshootPx);
    const mag = Math.abs(overshootPx);
    return sign * (mag * dimensionPx * coeff) / (dimensionPx + coeff * mag);
}
export function projectMomentum(velocityPxPerSec, decelerationRate = GLASS_PHYSICS.flickDeceleration) {
    if (!Number.isFinite(velocityPxPerSec)) return 0;
    const safeDecel = Number.isFinite(decelerationRate) ? decelerationRate : GLASS_PHYSICS.flickDeceleration;
    const decel = Math.max(0.5, Math.min(0.998, safeDecel));
    return velocityPxPerSec / 1000 * decel / (1 - decel);
}
export function velocityStretch(velocityPxPerMs, maxStretch) {
    if (!Number.isFinite(velocityPxPerMs) || !Number.isFinite(maxStretch) || maxStretch <= 0) return 0;
    return maxStretch * Math.tanh(Math.abs(velocityPxPerMs) * 0.72);
}
export function tapFlightBell(progress, exponent = 0.85) {
    if (!Number.isFinite(progress)) return 0;
    const p = clamp01(progress);
    if (p <= 0 || p >= 1) return 0;
    const exp = Number.isFinite(exponent) ? exponent : 0.85;
    return Math.pow(Math.sin(Math.PI * p), exp);
}
export function resolveGlassTransitionMode(source, reducedMotion) {
    if (reducedMotion) return "instant";
    if (source === "keyboard") return "snappy-no-loupe";
    return "full-liquid";
}
const clampMotion = (v, lo, hi, fallback)=>Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
const MOTION_CACHE_LIMIT = 64;
const motionCache = new Map();
export function resolveGlassMotion(motion, base) {
    if (!motion && base) return base;
    const candidatePreset = motion?.preset ?? base?.preset ?? "snappy";
    const preset = candidatePreset === "snappy" || candidatePreset === "smooth" || candidatePreset === "bouncy" ? candidatePreset : "snappy";
    const seed = motion?.preset !== undefined && motion.preset !== base?.preset ? GLASS_MOTION_PRESETS[preset] : base ?? GLASS_MOTION_PRESETS[preset];
    const response = clampMotion(motion?.response ?? seed.response, 0.2, 0.7, seed.response);
    const bounce = clampMotion(motion?.bounce ?? seed.bounce, 0, 0.45, seed.bounce);
    const elasticity = clampMotion(motion?.elasticity ?? seed.elasticity, 0, 1.5, seed.elasticity);
    if (base && base.preset === preset && base.response === response && base.bounce === bounce && base.elasticity === elasticity) {
        return base;
    }
    const key = `${preset}|${response}|${bounce}|${elasticity}`;
    const cached = motionCache.get(key);
    if (cached) return cached;
    const scale = response / GLASS_MOTION_PRESETS.snappy.response;
    const resolved = {
        preset,
        response,
        bounce,
        elasticity,
        springs: {
            micro: springFromDurationBounce(0.22 * scale, 0.0),
            snappy: springFromDurationBounce(response, 0.0),
            interactive: springFromDurationBounce(0.42 * scale, bounce),
            loupeLift: springFromDurationBounce(0.34 * scale, Math.min(0.45, bounce * (0.18 / 0.14))),
            loupeSettle: springFromDurationBounce(0.38 * scale, Math.min(0.45, bounce * (0.08 / 0.14))),
            morph: springFromDurationBounce(0.48 * scale, Math.min(0.45, bounce * (0.1 / 0.14)))
        }
    };
    if (motionCache.size >= MOTION_CACHE_LIMIT) {
        const oldestKey = motionCache.keys().next().value;
        if (oldestKey !== undefined) motionCache.delete(oldestKey);
    }
    motionCache.set(key, resolved);
    return resolved;
}
export const DEFAULT_GLASS_MOTION = resolveGlassMotion();
export function gelatinousPull(dx, dy, widthPx, heightPx, elasticity = 1) {
    if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(widthPx) || !Number.isFinite(heightPx) || !Number.isFinite(elasticity)) {
        return {
            tx: 0,
            ty: 0,
            sx: 1,
            sy: 1
        };
    }
    const e = clampMotion(elasticity, 0, 1.5, 1);
    const dist = Math.hypot(dx, dy);
    if (e <= 0 || dist <= 0) return {
        tx: 0,
        ty: 0,
        sx: 1,
        sy: 1
    };
    const deform = glassDeformationForSize(widthPx, heightPx);
    const sizeRatio = deform.maxVelocityStretch / 0.085;
    const maxShift = (3.2 + 3.2 * sizeRatio) * Math.min(1.15, e);
    const shift = rubberband(dist, maxShift, 0.22);
    const nx = dx / dist;
    const ny = dy / dist;
    const pullMag = Math.tanh(dist / 42) * deform.maxVelocityStretch * Math.min(1.4, e);
    const logScale = pullMag * (nx * nx - ny * ny);
    const clean = (n)=>{
        const rounded = Number(n.toFixed(4));
        return rounded === 0 ? 0 : rounded;
    };
    return {
        tx: clean(shift * nx),
        ty: clean(shift * ny),
        sx: clean(Math.exp(logScale)),
        sy: clean(Math.exp(-logScale))
    };
}
export function decideSwitchRelease(currentCx, offCx, onCx, velocityPxPerSec) {
    if (!Number.isFinite(currentCx) || !Number.isFinite(offCx) || !Number.isFinite(onCx)) {
        return false;
    }
    const projectedCx = currentCx + projectMomentum(velocityPxPerSec);
    return projectedCx >= (offCx + onCx) / 2;
}
export function blendSpringVelocity(prevValue, nextValue, dtMs, maxVelocity = GLASS_PHYSICS.maxReleaseVelocity) {
    if (!Number.isFinite(prevValue) || !Number.isFinite(nextValue) || !Number.isFinite(dtMs) || !Number.isFinite(maxVelocity)) {
        return 0;
    }
    const delta = nextValue - prevValue;
    if (delta === 0) return 0;
    if (dtMs <= 0) return Math.sign(delta) * maxVelocity;
    const raw = delta / dtMs * 1000;
    return Math.max(-maxVelocity, Math.min(maxVelocity, raw));
}
export function smoothDragVelocity(prevVxPxPerSec, instVxPxPerSec, maxVelocity = GLASS_PHYSICS.maxReleaseVelocity) {
    if (!Number.isFinite(instVxPxPerSec) || !Number.isFinite(maxVelocity)) return 0;
    const clampedInst = Math.max(-maxVelocity, Math.min(maxVelocity, instVxPxPerSec));
    if (!Number.isFinite(prevVxPxPerSec) || prevVxPxPerSec === 0) return clampedInst;
    if (Math.sign(clampedInst) !== Math.sign(prevVxPxPerSec)) return clampedInst;
    return Math.max(-maxVelocity, Math.min(maxVelocity, clampedInst * 0.55 + prevVxPxPerSec * 0.45));
}
