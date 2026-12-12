// The control lenses: a segmented thumb or a switch knob turns into a lens while it moves, and a
// selected chip's fill grows. The renderer drives the springs; these are the per-frame maths.

import { SEGMENT_LENS, SWITCH_LENS } from "./calibration.ts";
import { round4 } from "./round.ts";

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export interface SegmentFrameInput {
  /** The spring-driven thumb's left and width (px), and its speed (px/s). */
  readonly x: number;
  readonly w: number;
  readonly speed: number;
  /** Lens strength 0..1, hold 0..SEGMENT_LENS.holdMax and the settled widening 0..widenMax. */
  readonly lens: number;
  readonly hold: number;
  readonly widen: number;
}

export interface SegmentFrame {
  /** The widening the stretch spring chases at this speed. */
  readonly widenTarget: number;
  /** The thumb's drawn left and width. */
  readonly left: number;
  readonly width: number;
  /** The lens strength shown, and the thumb's vertical scale. */
  readonly lens: number;
  readonly scaleY: number;
  /** The label magnifier's x and y scale (y already divided by the thumb's scaleY). */
  readonly magnifyX: number;
  readonly magnifyY: number;
}

/** What the segmented thumb looks like this frame. */
export function segmentFrame(i: SegmentFrameInput): SegmentFrame {
  const S = SEGMENT_LENS;
  const hold = clamp(i.hold, 0, S.holdMax);
  const wide = Math.max(0, i.widen) + S.holdWide * hold;
  const width = i.w * (1 + wide);
  const lens = clamp(Math.max(i.lens, hold), 0, 1);
  const scaleY = Math.max(1 + S.grow * clamp(i.lens, 0, 1), 1 + S.holdTall * hold);
  const k = 1 + (S.magnify - 1) * lens;
  return {
    widenTarget: round4(Math.min(S.widenMax, Math.abs(i.speed) * S.widenGain)),
    left: round4(i.x - (width - i.w) / 2),
    width: round4(width),
    lens: round4(lens),
    scaleY: round4(scaleY),
    magnifyX: round4(k),
    magnifyY: round4(k / scaleY),
  };
}

/** The switch knob's horizontal stretch at its speed (units/s of its 0..1 travel). */
export function switchStretch(knobSpeed: number): number {
  return round4(
    1 + Math.min(SWITCH_LENS.stretchMax, Math.abs(knobSpeed) * SWITCH_LENS.stretchGain),
  );
}

/** The growing chip selection at progress v: its clip inset from the left (percent) and opacity. */
export function chipSelectFrame(v: number): {
  readonly insetLeftPct: number;
  readonly opacity: number;
} {
  const c = clamp(v, 0, 1);
  return { insetLeftPct: round4((1 - c) * 100), opacity: round4(clamp(v * 1.4, 0, 1)) };
}
