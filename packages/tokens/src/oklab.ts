// OKLab conversions on numbers (Björn Ottosson's matrices). Internal: the public maths is in color.ts.

/** sRGB-encoded 0 to 1 to linear light; sign-preserving so overshooting values stay continuous. */
export function toLinear(v: number): number {
  const a = Math.abs(v);
  const lin = a <= 0.04045 ? a / 12.92 : ((a + 0.055) / 1.055) ** 2.4;
  return v < 0 ? -lin : lin;
}

export function toGamma(c: number): number {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
}

export interface Lab {
  readonly l: number;
  readonly a: number;
  readonly b: number;
}

/** OKLab of linear sRGB. */
export function linearToOklab(r: number, g: number, b: number): Lab {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

/** Linear sRGB of an OKLCH colour; channels may fall outside 0 to 1. */
export function oklchToLinear(l: number, c: number, h: number): readonly [number, number, number] {
  const rad = (h * Math.PI) / 180;
  const a = c * Math.cos(rad);
  const b = c * Math.sin(rad);
  const l1 = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m1 = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s1 = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l1 - 3.3077115913 * m1 + 0.2309699292 * s1,
    -1.2684380046 * l1 + 2.6097574011 * m1 - 0.3413193965 * s1,
    -0.0041960863 * l1 - 0.7034186147 * m1 + 1.707614701 * s1,
  ];
}

/** OKLCH of a Lab value; a grey has hue 0. */
export function labToLch(lab: Lab): { l: number; c: number; h: number } {
  const c = Math.hypot(lab.a, lab.b);
  if (c < 1e-4) return { l: lab.l, c, h: 0 };
  const h = (Math.atan2(lab.b, lab.a) * 180) / Math.PI;
  return { l: lab.l, c, h: h < 0 ? h + 360 : h };
}

/** OKLCH of an sRGB-encoded triple (0 to 1, may overshoot). */
export function oklchOfRgb(r: number, g: number, b: number): { l: number; c: number; h: number } {
  return labToLch(linearToOklab(toLinear(r), toLinear(g), toLinear(b)));
}
