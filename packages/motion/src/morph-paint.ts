// What a morph paints besides its box: the liquid stretch along the direction of travel, each
// content node's fade, blur and scale, and the surface's own opacity as it takes over from its source.

import { MORPH_HANDOFF, type MorphTuning, STRETCH } from "./calibration.ts";
import type { Rect } from "./morph.ts";
import { round4 } from "./round.ts";

/** The stretch a speed (px/s) asks for: min(STRETCH.max, speed · STRETCH.gain). */
export function stretchTarget(speed: number): number {
  return round4(Math.min(STRETCH.max, Math.abs(speed) * STRETCH.gain));
}

/** A stretch s and its 2×2 matrix [m11, m12, m22] (m21 = m12); the identity at rest. */
export interface Stretch {
  readonly s: number;
  readonly matrix: readonly [m11: number, m12: number, m22: number];
}

/**
 * The stretch along the unit direction (dx, dy): long axis 1 + s, short axis 1 / √(1 + s). Below
 * STRETCH.floor it is the identity.
 */
export function stretchMatrix(dx: number, dy: number, s: number): Stretch {
  if (!(s >= STRETCH.floor)) return { s: 0, matrix: [1, 0, 1] };
  const a = 1 + s;
  const b = 1 / Math.sqrt(a);
  return {
    s: round4(s),
    matrix: [
      round4(b + (a - b) * dx * dx),
      round4((a - b) * dx * dy),
      round4(b + (a - b) * dy * dy),
    ],
  };
}

/** One content node's paint. */
export interface ContentPaint {
  readonly opacity: number;
  /** px of blur; 0 is none. */
  readonly blur: number;
  /** 1 is none. */
  readonly scale: number;
}

/**
 * A content node at content progress v (0 hidden, 1 shown): it fades in through a blur that sharpens
 * and a scale that settles, following the spring past 1. Under 0.05 px of blur it is none.
 */
export function contentPaint(
  v: number,
  tuning: Pick<MorphTuning, "blur" | "contentScale">,
): ContentPaint {
  const c = Math.min(1, Math.max(0, v));
  const blur = (1 - c) * tuning.blur;
  const cs = tuning.contentScale;
  return {
    opacity: round4(c),
    blur: blur > 0.05 ? round4(blur) : 0,
    scale: cs < 1 ? round4(cs + (1 - cs) * v) : 1,
  };
}

/** How far v has grown from a toward b, 0..1; an axis that does not grow counts as grown. */
const along = (v: number, a: number, b: number): number =>
  Math.abs(b - a) < 1 ? 1 : Math.min(1, Math.max(0, (v - a) / (b - a)));

/**
 * The surface's own opacity with its box at `box`, growing between `source` (0) and `landed` (1). It
 * depends on where the box is, not on the morph's progress, so a reopen mid-close carries on from
 * the opacity on screen. The axis that has grown the most decides; an axis that does not grow does
 * not hold the surface back.
 */
export function morphHandoffOpacity(box: Rect, source: Rect, landed: Rect): number {
  const t = Math.max(along(box.w, source.w, landed.w), along(box.h, source.h, landed.h));
  return round4(Math.min(1, t / MORPH_HANDOFF));
}
