import { hexToRgb } from "./themeColors";

/**
 * OKLab / OKLCH colour math (T-410), pure and DOM-free.
 *
 * Depth colours rotate hue at constant perceptual lightness and chroma, which
 * sRGB or HSL mixing cannot do: rotating in HSL changes apparent brightness
 * (orange and blue at the same HSL lightness are far apart in OKLab), so the
 * levels would drift in weight as they march around the wheel. Matrices are
 * Björn Ottosson's OKLab reference transform.
 */

export interface Oklch {
  /** Lightness, 0..1. */
  l: number;
  /** Chroma, 0..~0.37 for in-gamut sRGB. */
  c: number;
  /** Hue angle in degrees, 0..360. */
  h: number;
}

type RGB01 = [number, number, number];

const srgbToLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linearToSrgb = (c: number): number => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** Parse a `#rrggbb` hex colour into OKLCH, or null when it is not one. */
export function hexToOklch(hex: string): Oklch | null {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const r = srgbToLinear(rgb.r / 255);
  const g = srgbToLinear(rgb.g / 255);
  const b = srgbToLinear(rgb.b / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const hue = (Math.atan2(B, A) * 180) / Math.PI;
  return { l: L, c: Math.hypot(A, B), h: hue < 0 ? hue + 360 : hue };
}

function linearToRgbUnclamped(l: number, a: number, b: number): RGB01 {
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const L = l_ ** 3;
  const M = m_ ** 3;
  const S = s_ ** 3;
  return [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ];
}

const inGamut = (rgb: RGB01): boolean => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

/**
 * Convert OKLCH back to `#rrggbb`. Rotating hue at fixed lightness and chroma
 * can leave the sRGB gamut (a saturated orange rotated to blue has no sRGB
 * equivalent at the same chroma), so when that happens chroma is reduced by
 * bisection until it fits: lightness and hue survive, only saturation gives way.
 */
export function oklchToHex(color: Oklch): string {
  const h = (color.h * Math.PI) / 180;
  const at = (c: number): RGB01 => linearToRgbUnclamped(color.l, c * Math.cos(h), c * Math.sin(h));
  let rgb = at(color.c);
  if (!inGamut(rgb)) {
    let lo = 0;
    let hi = color.c;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(at(mid))) lo = mid;
      else hi = mid;
    }
    rgb = at(lo);
  }
  const hex = rgb
    .map((v) => Math.round(Math.min(1, Math.max(0, linearToSrgb(Math.min(1, Math.max(0, v))))) * 255).toString(16).padStart(2, "0"))
    .join("");
  return `#${hex}`;
}

/** Rotate a hex colour's hue by `degrees` at constant OKLab lightness/chroma. */
export function rotateHue(hex: string, degrees: number): string {
  const oklch = hexToOklch(hex);
  if (!oklch) return hex;
  const h = (((oklch.h + degrees) % 360) + 360) % 360;
  return oklchToHex({ ...oklch, h });
}
