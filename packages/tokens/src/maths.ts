// The colour maths on sRGB hex (public through color.ts): OKLCH conversion with gamut mapping by chroma, WCAG 2.x contrast,
// compositing, OKLab distance and the legibility adjustment. Pure; a bug in the caller throws InvariantError.
import { InvariantError } from "@keel-kit/result/invariant";
import { type Lab, labToLch, linearToOklab, oklchToLinear, toGamma, toLinear } from "./oklab.ts";

/** A six-digit sRGB colour, `#rrggbb`. Every colour this package returns is lowercase. */
export type Hex = `#${string}`;

/** An OKLCH colour: lightness 0 to 1, chroma 0 and up, hue in degrees 0 to 360. */
export interface Oklch {
  readonly l: number;
  readonly c: number;
  readonly h: number;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Strict `#rrggbb` narrowing for data-sourced colours, either case; returns lowercase. A miss is null. */
export function parseHex(s: string): Hex | null {
  const lower = s.toLowerCase();
  return isHex(lower) ? lower : null;
}

function isHex(s: string): s is Hex {
  return HEX.test(s);
}

/** The lowercase form of a hex literal; a malformed literal is a bug in the caller. */
export function own(hex: Hex): Hex {
  const parsed = parseHex(hex);
  if (parsed === null) throw new InvariantError(`not a #rrggbb colour: ${JSON.stringify(hex)}`);
  return parsed;
}

/** 0 to 255 per channel; a malformed literal is a bug in the caller. Internal: not part of ./color. */
export function channels(hex: Hex): readonly [number, number, number] {
  if (!HEX.test(hex)) throw new InvariantError(`not a #rrggbb colour: ${JSON.stringify(hex)}`);
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const byte = (c: number): string =>
  Math.round(Math.min(1, Math.max(0, c)) * 255)
    .toString(16)
    .padStart(2, "0");

function formatHex(r: number, g: number, b: number): Hex {
  return `#${byte(r)}${byte(g)}${byte(b)}`;
}

function hexToOklab(hex: Hex): Lab {
  const [r, g, b] = channels(hex);
  return linearToOklab(toLinear(r / 255), toLinear(g / 255), toLinear(b / 255));
}

const EPS = 1e-6;
const inGamut = (rgb: readonly number[]): boolean => rgb.every((v) => v >= -EPS && v <= 1 + EPS);

/** The OKLCH coordinates of a hex colour. A grey has chroma near 0 and hue 0. */
export function toOklch(hex: Hex): Oklch {
  return labToLch(hexToOklab(hex));
}

/** A non-finite number where a colour coordinate or opacity is expected is a bug in the caller. */
function finite(name: string, n: number): number {
  if (!Number.isFinite(n)) throw new InvariantError(`${name} must be a finite number, got ${n}`);
  return n;
}

/**
 * The sRGB hex of an OKLCH colour. Out of gamut, chroma is reduced; lightness and hue are kept.
 * A non-finite lightness or chroma is a bug in the caller; a non-finite hue reads as 0.
 */
export function toHex(color: Oklch): Hex {
  finite("lightness", color.l);
  finite("chroma", color.c);
  const l = Math.min(1, Math.max(0, color.l));
  const h = Number.isFinite(color.h) ? color.h : 0;
  let c = Math.max(0, color.c);
  if (!inGamut(oklchToLinear(l, c, h))) {
    let lo = 0;
    let hi = c;
    for (let i = 0; i < 28; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinear(l, mid, h))) lo = mid;
      else hi = mid;
    }
    c = lo;
  }
  const [r, g, b] = oklchToLinear(l, c, h);
  return formatHex(toGamma(Math.max(0, r)), toGamma(Math.max(0, g)), toGamma(Math.max(0, b)));
}

/** WCAG 2.x relative luminance. */
function luminance(hex: Hex): number {
  const [r, g, b] = channels(hex);
  return 0.2126 * toLinear(r / 255) + 0.7152 * toLinear(g / 255) + 0.0722 * toLinear(b / 255);
}

/** WCAG 2.x contrast ratio between two opaque colours, 1 to 21; symmetric. */
export function contrastRatio(fg: Hex, bg: Hex): number {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * `fg` at `alpha` (clamped to 0 to 1) over `bg`, blended in sRGB as a browser does. A non-finite
 * alpha is a bug in the caller.
 */
export function over(fg: Hex, alpha: number, bg: Hex): Hex {
  const f = channels(fg);
  const b = channels(bg);
  const a = Math.min(1, Math.max(0, finite("alpha", alpha)));
  const mix = (i: 0 | 1 | 2): number => (f[i] * a + b[i] * (1 - a)) / 255;
  return formatHex(mix(0), mix(1), mix(2));
}

/** Perceptual distance: Euclidean distance in OKLab times 100, so black to white is 100. */
export function deltaEOk(a: Hex, b: Hex): number {
  const x = hexToOklab(a);
  const y = hexToOklab(b);
  return 100 * Math.hypot(x.l - y.l, x.a - y.a, x.b - y.b);
}

/** A ground and the contrast a colour needs on it. */
export interface Floor {
  readonly ground: Hex;
  readonly min: number;
}

/** The smallest margin over the floors: at least 1 when every floor holds. */
const margin = (hex: Hex, floors: readonly Floor[]): number =>
  Math.min(...floors.map((f) => contrastRatio(hex, f.ground) / f.min));

/**
 * `color` moved in OKLCH lightness only, by the smallest step at which every floor holds at once.
 * Chroma and hue are kept, except that an out-of-gamut result loses chroma. A colour that already
 * passes is returned unchanged (lowercased). When no lightness meets them all, the one of black and
 * white that comes closest. Internal: liftTo and resolveTokens build on it.
 */
export function liftToAll(color: Hex, floors: readonly Floor[]): Hex {
  const start = own(color);
  if (floors.length === 0 || margin(start, floors) >= 1) return start;
  const { l, c, h } = toOklch(start);
  let best: { hex: Hex; dl: number } | undefined;
  for (const sign of [-1, 1] as const) {
    for (let k = 1; k <= 1000; k++) {
      const dl = k * 0.001;
      const next = l + sign * dl;
      if (next < 0 || next > 1) break;
      if (best !== undefined && dl >= best.dl) break;
      const hex = toHex({ l: next, c, h });
      if (margin(hex, floors) >= 1) {
        best = { hex, dl };
        break;
      }
    }
  }
  if (best !== undefined) return best.hex;
  return margin("#000000", floors) >= margin("#ffffff", floors) ? "#000000" : "#ffffff";
}

/**
 * `color` moved in OKLCH lightness only, by the smallest step that reaches `min` contrast on `ground`.
 * When no lightness reaches `min`, the higher-contrast end of black and white.
 */
export function liftTo(color: Hex, ground: Hex, min: number): Hex {
  return liftToAll(color, [{ ground, min }]);
}

/**
 * `color` moved in OKLCH lightness only, by the smallest step that reaches `min` contrast on `ground`.
 * Chroma and hue are kept, except that an out-of-gamut result loses chroma. A colour that already
 * passes is returned unchanged (lowercased). Black or white always clears 4.5 on any ground, so the
 * result always passes.
 */
export function legibleOn(color: Hex, ground: Hex, min: 3 | 4.5): Hex {
  return liftTo(color, ground, min);
}
