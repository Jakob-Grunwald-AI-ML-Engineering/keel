// The two projections of one token set: CSS custom properties for the web and plain values for
// native. Neither platform parses the other's strings.
import { channels, type Hex } from "./maths.ts";
import { recordOf } from "./record.ts";
import type { ShadowLayer, SizeTokens, StatusColors, Tokens } from "./resolve.ts";
import {
  COLOR_ROLES,
  type ColorRole,
  type Density,
  DURATIONS,
  type Duration,
  ELEVATIONS,
  type Elevation,
  FONT_ROLES,
  type FontRole,
  type FontWeight,
  type Mode,
  SHAPE_ROLES,
  type ShapeRole,
  SPACE_STEPS,
  type SpaceStep,
  STATUS_PARTS,
  STATUS_TONES,
  type StatusTone,
  TEXT_ROLES,
  type TextRole,
} from "./vocabulary.ts";

const num = (n: number): string => String(Number(n.toFixed(3)));
const px = (n: number): string => `${num(n)}px`;

const rgba = (hex: Hex, alpha: number): string => {
  const [r, g, b] = channels(hex);
  return `rgba(${r}, ${g}, ${b}, ${num(alpha)})`;
};

/**
 * Names written unquoted: the CSS generic families (matched in any case, as CSS does) and the two
 * system-font keywords that only work unquoted.
 */
const KEYWORDS = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-serif",
  "ui-sans-serif",
  "ui-monospace",
  "ui-rounded",
  "math",
  "emoji",
  "fangsong",
  "-apple-system",
  "blinkmacsystemfont",
]);

/** A CSS string: `"` and `\` escaped, and every control character and `<` as a hex escape. */
function cssString(s: string): string {
  let out = "";
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === '"' || ch === "\\") out += `\\${ch}`;
    else if (code < 0x20 || code === 0x7f || ch === "<") out += `\\${code.toString(16)} `;
    else out += ch;
  }
  return `"${out}"`;
}

const family = (name: string): string =>
  KEYWORDS.has(name.toLowerCase()) ? name : cssString(name);

function cssShadow(layers: readonly ShadowLayer[]): string {
  if (layers.length === 0) return "none";
  return layers
    .map((l) => `${px(l.x)} ${px(l.y)} ${px(l.blur)} ${px(l.spread)} ${rgba(l.color, l.alpha)}`)
    .join(", ");
}

const SIZE_KEYS: readonly (readonly [keyof SizeTokens, string])[] = [
  ["controlSm", "control-sm"],
  ["controlMd", "control-md"],
  ["controlLg", "control-lg"],
  ["row", "row"],
];

/** Every token as a `--ui-*` custom property, in a stable order. */
export function toCssVariables(t: Tokens): Readonly<Record<`--ui-${string}`, string>> {
  const out: Record<`--ui-${string}`, string> = {};
  for (const role of COLOR_ROLES) out[`--ui-color-${role}`] = t.color[role];
  out["--ui-scrim-opacity"] = num(t.scrimOpacity);
  for (const tone of STATUS_TONES)
    for (const part of STATUS_PARTS) out[`--ui-status-${tone}-${part}`] = t.status[tone][part];
  t.series.forEach((hex, i) => {
    out[`--ui-series-${i + 1}`] = hex;
  });
  for (const role of FONT_ROLES) {
    const face = t.font[role];
    out[`--ui-font-${role}`] = [face.family, ...face.fallback].map(family).join(", ");
  }
  for (const role of TEXT_ROLES) {
    const s = t.text[role];
    out[`--ui-text-${role}-font`] = `var(--ui-font-${s.font})`;
    out[`--ui-text-${role}-size`] = px(s.size);
    out[`--ui-text-${role}-line`] = px(s.lineHeight);
    out[`--ui-text-${role}-weight`] = String(s.weight);
  }
  for (const role of SHAPE_ROLES) out[`--ui-radius-${role}`] = px(t.radius[role]);
  out["--ui-concentric"] = t.concentric ? "1" : "0";
  for (const n of SPACE_STEPS) out[`--ui-space-${n}`] = px(t.space[n]);
  out["--ui-density"] = t.density;
  for (const [key, name] of SIZE_KEYS) out[`--ui-size-${name}`] = px(t.size[key]);
  for (const d of DURATIONS) out[`--ui-duration-${d}`] = `${num(t.duration[d])}ms`;
  for (const e of ELEVATIONS) out[`--ui-shadow-${e}`] = cssShadow(t.elevation[e]);
  return out;
}

/** One drop-shadow layer in React Native's `boxShadow` object form. */
export interface NativeShadowLayer {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly blurRadius: number;
  readonly spreadRadius: number;
  /** `rgba(r, g, b, a)` */
  readonly color: string;
}

export interface NativeTextStyle {
  readonly fontFamily: string;
  readonly fontSize: number;
  readonly lineHeight: number;
  /** React Native's `fontWeight` string. */
  readonly fontWeight: `${FontWeight}`;
}

/** Plain values a native renderer reads: hex and `rgba()` strings, numbers in points. */
export interface NativeTokens {
  readonly mode: Mode;
  readonly colors: Readonly<Record<ColorRole, Hex>>;
  readonly status: Readonly<Record<StatusTone, StatusColors>>;
  readonly series: readonly Hex[];
  /** The scrim colour at its opacity, `rgba(r, g, b, a)`. */
  readonly scrim: string;
  readonly fonts: Readonly<Record<FontRole, string>>;
  readonly text: Readonly<Record<TextRole, NativeTextStyle>>;
  readonly radius: Readonly<Record<ShapeRole, number>>;
  readonly concentric: boolean;
  readonly density: Density;
  readonly space: Readonly<Record<SpaceStep, number>>;
  readonly size: SizeTokens;
  readonly duration: Readonly<Record<Duration, number>>;
  readonly shadow: Readonly<Record<Elevation, readonly NativeShadowLayer[]>>;
}

/** The same token set as plain native values. */
export function toNativeTokens(t: Tokens): NativeTokens {
  const fonts = recordOf(FONT_ROLES, (role) => t.font[role].native ?? t.font[role].family);
  const text = recordOf(TEXT_ROLES, (role): NativeTextStyle => {
    const s = t.text[role];
    return {
      fontFamily: fonts[s.font],
      fontSize: s.size,
      lineHeight: s.lineHeight,
      fontWeight: `${s.weight}`,
    };
  });
  const shadow = recordOf(ELEVATIONS, (e) =>
    t.elevation[e].map(
      (l): NativeShadowLayer => ({
        offsetX: l.x,
        offsetY: l.y,
        blurRadius: l.blur,
        spreadRadius: l.spread,
        color: rgba(l.color, l.alpha),
      }),
    ),
  );
  return {
    mode: t.mode,
    colors: t.color,
    status: t.status,
    series: t.series,
    scrim: rgba(t.color.scrim, t.scrimOpacity),
    fonts,
    text,
    radius: t.radius,
    concentric: t.concentric,
    density: t.density,
    space: t.space,
    size: t.size,
    duration: t.duration,
    shadow,
  };
}
