// Detent maths for anything dragged along one axis between resting positions (a sheet's top edge).
// Positions grow toward dismissal: a smaller position is a taller sheet.

import { PEEK_SHEET_FRAC, SHEET_DISMISS_FRAC, SHEET_FLING_V, SPRINGS } from "./calibration.ts";
import { finite, known } from "./closed.ts";
import { projectRest, rubberBand } from "./physics.ts";
import { round4 } from "./round.ts";
import type { SpringParams } from "./spring.ts";

export interface DetentInput {
  /** The position when the finger lifted. */
  readonly position: number;
  /** Finger velocity, px/s; positive moves toward dismissal. */
  readonly velocity: number;
  /** The resting positions, in any order. */
  readonly detents: readonly number[];
  /** The position of a dismissed surface (a sheet's top at the viewport's foot). */
  readonly dismissAt: number;
  readonly dismissible: boolean;
  /** A fling moves one detent per flick (the default); false lets its projected rest carry it on. */
  readonly onePerFlick?: boolean;
}

/**
 * Where a released drag goes. A fling at or over SHEET_FLING_V moves one detent per flick; toward
 * dismissal with nothing beyond, it dismisses (or lands on the last detent when not dismissible),
 * the other way with nothing beyond it lands on the first. Otherwise the drag dismisses past
 * SHEET_DISMISS_FRAC of the space between the last detent and dismissAt, else it snaps to the
 * nearest detent. No detents dismisses.
 */
export function detentOnRelease(
  i: DetentInput,
): { readonly to: number } | { readonly to: "dismiss" } {
  const tops = i.detents.toSorted((a, b) => a - b);
  const first = tops[0];
  const last = tops.at(-1);
  if (first === undefined || last === undefined) return { to: "dismiss" };
  const { position: y, velocity: v } = i;
  if (Math.abs(v) >= SHEET_FLING_V) {
    const up = v < 0;
    const candidates = tops.filter((t) => (up ? t < y - 1 : t > y + 1));
    let next = up ? candidates.at(-1) : candidates[0];
    if (next === undefined) {
      if (up) return { to: first };
      return i.dismissible ? { to: "dismiss" } : { to: last };
    }
    if (i.onePerFlick === false) {
      const rest = projectRest(y, v);
      for (const t of candidates) {
        if (up ? t >= rest - 1 && t < next : t <= rest + 1 && t > next) next = t;
      }
      if (!up && i.dismissible && rest > i.dismissAt) return { to: "dismiss" };
    }
    return { to: next };
  }
  if (i.dismissible && y > last + SHEET_DISMISS_FRAC * (i.dismissAt - last)) {
    return { to: "dismiss" };
  }
  return { to: tops.reduce((a, b) => (Math.abs(b - y) < Math.abs(a - y) ? b : a)) };
}

/**
 * The position of a drag from start by delta: 1:1, rubber-banded over dimension above the first
 * (tallest) detent. Toward dismissal it tracks freely.
 */
export function sheetDrag(i: {
  readonly start: number;
  readonly delta: number;
  readonly detents: readonly number[];
  readonly dimension: number;
}): number {
  const raw = i.start + i.delta;
  if (i.detents.length === 0) return round4(raw);
  const ceiling = Math.min(...i.detents);
  return round4(raw < ceiling ? ceiling - rubberBand(ceiling - raw, i.dimension) : raw);
}

/** The named targets a sheet settles toward; any other target is a detent position. */
const SHEET_SETTLE_TARGETS = ["dismiss", "minimize"] as const;

/**
 * The spring a released sheet settles on, carrying the finger's velocity: sheetUp toward a taller
 * detent, sheetBack to the same or a lower one, sheetDismiss off the screen, sheetMinimize folded
 * into a bar. `to` takes detentOnRelease's answer as it is. Any other string, or a non-finite
 * from or to, throws InvariantError.
 */
export function sheetSettleSpring(from: number, to: number | "dismiss" | "minimize"): SpringParams {
  finite(from, "sheet settle from");
  if (to === "dismiss") return SPRINGS.sheetDismiss;
  if (to === "minimize") return SPRINGS.sheetMinimize;
  if (typeof to !== "number") known(SHEET_SETTLE_TARGETS, to, "sheet settle target");
  finite(to, "sheet settle target");
  return to < from ? SPRINGS.sheetUp : SPRINGS.sheetBack;
}

/**
 * How a peek presents: a popover from its source, or on a phone a sheet once its content is taller
 * than PEEK_SHEET_FRAC of the screen. On a wide screen it is always a popover.
 */
export function peekPresentation(
  phone: boolean,
  contentHeight: number,
  viewportHeight: number,
): "popover" | "sheet" {
  return phone && contentHeight > viewportHeight * PEEK_SHEET_FRAC ? "sheet" : "popover";
}
