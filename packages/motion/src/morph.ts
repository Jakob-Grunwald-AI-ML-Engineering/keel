// Morph plans: a surface that grows out of its source, every channel on its own spring. The anchor
// is the point of the surface that lies under the source's centre; it stays put while the size
// springs run, so the surface grows out of the point it came from and folds back into it. The
// corner radius is clamped concentric (at most half the shorter side). Open and close are tuned
// separately.

import { MORPH_KINDS, MORPHS, type MorphKind, type MorphTuning } from "./calibration.ts";
import { known } from "./closed.ts";
import { round4 } from "./round.ts";

/** A rectangle: top-left corner, size and corner radius (0 when omitted), px. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly r?: number;
}

/** The values the springs drive: the anchor point, the size and the radius. */
export interface MorphChannels {
  readonly ax: number;
  readonly ay: number;
  readonly w: number;
  readonly h: number;
  readonly r: number;
}

export interface MorphPlan {
  readonly dir: "open" | "close";
  /** The anchor as a fraction of the box, each axis in 0..1. */
  readonly anchor: readonly [fx: number, fy: number];
  readonly start: MorphChannels;
  readonly end: MorphChannels;
  /** One spring per channel, and how content enters or leaves. */
  readonly tuning: MorphTuning;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

function channels(rect: Rect, fx: number, fy: number): MorphChannels {
  return {
    ax: round4(rect.x + fx * rect.w),
    ay: round4(rect.y + fy * rect.h),
    w: rect.w,
    h: rect.h,
    r: round4(Math.max(0, Math.min(rect.r ?? 0, rect.w / 2, rect.h / 2))),
  };
}

/**
 * The plan from one rectangle to another. Opening, `to` is the surface and `from` its source;
 * closing, `from` is the surface and `to` the source it folds back into.
 */
export function morphPlan(
  from: Rect,
  to: Rect,
  dir: "open" | "close",
  kind: MorphKind = "menu",
): MorphPlan {
  known(["open", "close"] as const, dir, "morph direction");
  known(MORPH_KINDS, kind, "morph kind");
  const source = dir === "open" ? from : to;
  const surface = dir === "open" ? to : from;
  const fx = surface.w ? clamp01((source.x + source.w / 2 - surface.x) / surface.w) : 0.5;
  const fy = surface.h ? clamp01((source.y + source.h / 2 - surface.y) / surface.h) : 0.5;
  const anchor = [round4(fx), round4(fy)] as const;
  return {
    dir,
    anchor,
    start: channels(from, anchor[0], anchor[1]),
    end: channels(to, anchor[0], anchor[1]),
    tuning: MORPHS[kind][dir],
  };
}

/** The box the channels describe under the plan's anchor; the radius stays concentric. */
export function morphBox(plan: Pick<MorphPlan, "anchor">, c: MorphChannels): Required<Rect> {
  const [fx, fy] = plan.anchor;
  return {
    x: round4(c.ax - fx * c.w),
    y: round4(c.ay - fy * c.h),
    w: c.w,
    h: c.h,
    r: round4(Math.max(0, Math.min(c.r, c.w / 2, c.h / 2))),
  };
}

/** The anchor's velocity (px/s) and the size's. */
export interface MorphVelocity {
  readonly ax: number;
  readonly ay: number;
  readonly w: number;
  readonly h: number;
}

/**
 * Re-anchors a running morph whose target changes (a close during an open): the box on screen is
 * expressed under the new anchor fractions, and the anchor's velocity is converted so every edge
 * keeps the speed it had. The box does not jump and no velocity is lost.
 */
export function retargetAnchor(
  box: Rect,
  v: MorphVelocity,
  from: readonly [fx: number, fy: number],
  to: readonly [fx: number, fy: number],
): { readonly ax: number; readonly ay: number; readonly vax: number; readonly vay: number } {
  const [fx0, fy0] = from;
  const [fx1, fy1] = to;
  return {
    ax: round4(box.x + fx1 * box.w),
    ay: round4(box.y + fy1 * box.h),
    vax: round4(v.ax + (fx1 - fx0) * v.w),
    vay: round4(v.ay + (fy1 - fy0) * v.h),
  };
}
