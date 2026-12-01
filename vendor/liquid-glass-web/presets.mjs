// liquid-glass-web 0.1.4, commit cce668cb757f542069386634cf4eb53df2e0fcd5 (MIT).
import { resolveCssColor } from "./cssColor.mjs";
import { DEFAULT_GLASS_MOTION, resolveGlassMotion } from "./motion.mjs";
import { BK7 } from "./optics.mjs";
const clamp = (v, lo, hi, fallback)=>Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
export const GLASS_VARIANTS = {
    regular: {
        variant: "regular",
        profile: "circle",
        bezel: 16,
        thickness: 22,
        ior: BK7.nd,
        minJacobian: 0.22,
        strength: 1.0,
        dispersion: 0.0,
        loupeBezel: 16,
        loupeThickness: 22,
        loupeStrength: 1.0,
        loupeDispersion: 0.62,
        blur: 1.4,
        saturate: 1.28,
        brightness: 1.02,
        contrast: 1.02,
        tintColor: {
            r: 14,
            g: 18,
            b: 28
        },
        tintAlpha: 0.18,
        rimAlphaMin: 0.02,
        lightAngleDeg: -125,
        lightLift: 0.55,
        lightExponent: 2.2,
        backBounce: 0.55,
        highlightColor: {
            r: 255,
            g: 255,
            b: 255,
            a: 0.82
        },
        shadeColor: {
            r: 10,
            g: 14,
            b: 24,
            a: 0.14
        },
        edgeRingAlpha: 0.14,
        edgeRingLight: true,
        shadowAlpha: 0.13,
        foreground: "light",
        activePill: "refracting-loupe",
        interactive: true,
        pressCompression: true,
        adaptiveContrast: true,
        engine: "auto",
        motion: DEFAULT_GLASS_MOTION
    },
    clear: {
        variant: "clear",
        profile: "circle",
        bezel: 16,
        thickness: 22,
        ior: BK7.nd,
        minJacobian: 0.22,
        strength: 1.0,
        dispersion: 0.0,
        loupeBezel: 16,
        loupeThickness: 22,
        loupeStrength: 1.0,
        loupeDispersion: 0.62,
        blur: 0.8,
        saturate: 1.32,
        brightness: 1.04,
        contrast: 1.02,
        tintColor: {
            r: 14,
            g: 18,
            b: 28
        },
        tintAlpha: 0.06,
        rimAlphaMin: 0.015,
        lightAngleDeg: -120,
        lightLift: 0.55,
        lightExponent: 2.2,
        backBounce: 0.58,
        highlightColor: {
            r: 255,
            g: 255,
            b: 255,
            a: 0.84
        },
        shadeColor: {
            r: 10,
            g: 12,
            b: 24,
            a: 0.12
        },
        edgeRingAlpha: 0.14,
        edgeRingLight: true,
        shadowAlpha: 0.12,
        foreground: "light",
        activePill: "refracting-loupe",
        interactive: true,
        pressCompression: true,
        adaptiveContrast: true,
        engine: "auto",
        motion: DEFAULT_GLASS_MOTION
    },
    tinted: {
        variant: "tinted",
        profile: "circle",
        bezel: 16,
        thickness: 22,
        ior: BK7.nd,
        minJacobian: 0.22,
        strength: 1.0,
        dispersion: 0.0,
        loupeBezel: 16,
        loupeThickness: 22,
        loupeStrength: 1.0,
        loupeDispersion: 0.46,
        blur: 6.0,
        saturate: 1.38,
        brightness: 1.02,
        contrast: 1.02,
        tintColor: {
            r: 250,
            g: 251,
            b: 254
        },
        tintAlpha: 0.45,
        rimAlphaMin: 0.04,
        lightAngleDeg: -95,
        lightLift: 0.55,
        lightExponent: 2.2,
        backBounce: 0.48,
        highlightColor: {
            r: 255,
            g: 255,
            b: 255,
            a: 0.86
        },
        shadeColor: {
            r: 15,
            g: 18,
            b: 26,
            a: 0.14
        },
        edgeRingAlpha: 0.16,
        edgeRingLight: false,
        shadowAlpha: 0.09,
        foreground: "dark",
        activePill: "refracting-loupe",
        interactive: true,
        pressCompression: true,
        adaptiveContrast: true,
        engine: "auto",
        motion: DEFAULT_GLASS_MOTION
    }
};
export const DEFAULT_GLASS_CONFIG = GLASS_VARIANTS.regular;
export function resolveGlassConfig(props, base) {
    const variant = props?.variant ?? base?.variant ?? "regular";
    const seed = props?.variant && props.variant !== base?.variant ? GLASS_VARIANTS[variant] : base ?? GLASS_VARIANTS[variant];
    const opt = props?.optics;
    const parsedTint = typeof opt?.tintColor === "string" ? resolveCssColor(opt.tintColor) : null;
    const tintColor = parsedTint ? {
        r: parsedTint.r,
        g: parsedTint.g,
        b: parsedTint.b
    } : typeof opt?.tintColor === "object" ? opt.tintColor : seed.tintColor;
    const tintColorAlpha = parsedTint?.alpha ?? 1;
    const refraction = props?.refraction !== undefined ? clamp(props.refraction, 0, 1.3, seed.strength) : seed.strength;
    const interactive = props?.interactive ?? seed.interactive;
    const bezel = opt?.bezel !== undefined ? clamp(opt.bezel, 6, 28, seed.bezel) : seed.bezel;
    const thickness = opt?.thickness !== undefined ? clamp(opt.thickness, 8, 40, seed.thickness) : seed.thickness;
    return {
        variant,
        profile: props?.shapeProfile ?? seed.profile,
        bezel,
        thickness,
        ior: opt?.ior !== undefined ? clamp(opt.ior, 1.15, 1.85, seed.ior) : seed.ior,
        minJacobian: opt?.minJacobian !== undefined ? clamp(opt.minJacobian, 0.2, 0.55, seed.minJacobian) : seed.minJacobian,
        strength: refraction,
        dispersion: opt?.barDispersion !== undefined ? clamp(opt.barDispersion, 0, 1, seed.dispersion) : seed.dispersion,
        loupeBezel: opt?.loupeBezel !== undefined ? clamp(opt.loupeBezel, 6, 28, bezel) : bezel,
        loupeThickness: opt?.loupeThickness !== undefined ? clamp(opt.loupeThickness, 8, 40, thickness) : thickness,
        loupeStrength: opt?.loupeStrength !== undefined ? clamp(opt.loupeStrength, 0, 1.3, refraction) : refraction,
        loupeDispersion: props?.dispersion !== undefined ? clamp(props.dispersion, 0, 1, seed.loupeDispersion) : seed.loupeDispersion,
        blur: props?.frost !== undefined ? clamp(props.frost, 0, 16, seed.blur) : seed.blur,
        saturate: opt?.saturate !== undefined ? clamp(opt.saturate, 0.5, 2.0, seed.saturate) : seed.saturate,
        brightness: opt?.brightness !== undefined ? clamp(opt.brightness, 0.6, 1.4, seed.brightness) : seed.brightness,
        contrast: opt?.contrast !== undefined ? clamp(opt.contrast, 0.6, 1.4, seed.contrast) : seed.contrast,
        tintColor,
        tintAlpha: (opt?.bodyOpacity !== undefined ? clamp(opt.bodyOpacity, 0, 0.85, seed.tintAlpha) : seed.tintAlpha) * tintColorAlpha,
        rimAlphaMin: opt?.rimAlphaMin !== undefined ? clamp(opt.rimAlphaMin, 0, 0.5, seed.rimAlphaMin) : seed.rimAlphaMin,
        lightAngleDeg: opt?.lightAngle !== undefined && Number.isFinite(opt.lightAngle) ? opt.lightAngle : seed.lightAngleDeg,
        lightLift: opt?.lightLift !== undefined ? clamp(opt.lightLift, 0.15, 1.5, seed.lightLift) : seed.lightLift,
        lightExponent: opt?.lightExponent !== undefined ? clamp(opt.lightExponent, 1, 6, seed.lightExponent) : seed.lightExponent,
        backBounce: opt?.backBounce !== undefined ? clamp(opt.backBounce, 0, 1, seed.backBounce) : seed.backBounce,
        highlightColor: opt?.specular !== undefined ? {
            ...seed.highlightColor,
            a: clamp(opt.specular, 0, 1, seed.highlightColor.a)
        } : seed.highlightColor,
        shadeColor: opt?.shadeAlpha !== undefined ? {
            ...seed.shadeColor,
            a: clamp(opt.shadeAlpha, 0, 0.5, seed.shadeColor.a)
        } : seed.shadeColor,
        edgeRingAlpha: opt?.edgeRingAlpha !== undefined ? clamp(opt.edgeRingAlpha, 0, 0.4, seed.edgeRingAlpha) : seed.edgeRingAlpha,
        edgeRingLight: opt?.edgeRingLight ?? seed.edgeRingLight,
        shadowAlpha: opt?.shadowStrength !== undefined ? clamp(opt.shadowStrength, 0, 0.25, seed.shadowAlpha) : seed.shadowAlpha,
        foreground: opt?.foreground ?? seed.foreground,
        activePill: opt?.activePill ?? seed.activePill,
        interactive,
        pressCompression: opt?.pressCompression ?? (interactive ? seed.pressCompression : false),
        adaptiveContrast: props?.adaptiveContrast ?? seed.adaptiveContrast,
        engine: props?.engine ?? seed.engine,
        motion: resolveGlassMotion(props?.motion, base?.motion ?? seed.motion)
    };
}
