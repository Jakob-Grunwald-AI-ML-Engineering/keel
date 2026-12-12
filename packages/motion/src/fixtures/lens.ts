// Golden control-lens frames: a segmented thumb 80 px wide at x 100, the switch knob, a chip.
import type { KernelFixture } from "../fixtures.ts";

const still = { x: 100, w: 80, speed: 0, lens: 0, hold: 0, widen: 0 };

export const LENS_FIXTURES: readonly KernelFixture[] = [
  {
    fn: "segmentFrame",
    cases: [
      {
        name: "at rest the thumb is solid",
        args: [still],
        expected: {
          widenTarget: 0,
          left: 100,
          width: 80,
          lens: 0,
          scaleY: 1,
          magnifyX: 1,
          magnifyY: 1,
        },
      },
      {
        name: "fast and a full lens: widening capped, taller, magnifying",
        args: [{ ...still, speed: 1e6, lens: 1 }],
        expected: {
          widenTarget: 0.18,
          left: 100,
          width: 80,
          lens: 1,
          scaleY: 1.3,
          magnifyX: 1.12,
          magnifyY: 0.8615,
        },
      },
      {
        name: "held on the selected segment: 1.3 wide, 1.5 tall",
        args: [{ ...still, hold: 1 }],
        expected: {
          widenTarget: 0,
          left: 88,
          width: 104,
          lens: 1,
          scaleY: 1.5,
          magnifyX: 1.12,
          magnifyY: 0.7467,
        },
      },
      {
        name: "the hold is clamped at 1.2",
        args: [{ ...still, hold: 2 }],
        expected: {
          widenTarget: 0,
          left: 85.6,
          width: 108.8,
          lens: 1,
          scaleY: 1.6,
          magnifyX: 1.12,
          magnifyY: 0.7,
        },
      },
      {
        name: "half a lens, widened as it moves",
        args: [{ x: 0, w: 100, speed: 500, lens: 0.5, hold: 0, widen: 0.1 }],
        expected: {
          widenTarget: 0.11,
          left: -5,
          width: 110,
          lens: 0.5,
          scaleY: 1.15,
          magnifyX: 1.06,
          magnifyY: 0.9217,
        },
      },
    ],
  },
  {
    fn: "switchStretch",
    cases: [
      { name: "still", args: [0], expected: 1 },
      { name: "4 travels per second", args: [4], expected: 1.14 },
      { name: "capped, either way", args: [-1000], expected: 1.25 },
    ],
  },
  {
    fn: "chipSelectFrame",
    cases: [
      { name: "not yet grown", args: [0], expected: { insetLeftPct: 100, opacity: 0 } },
      {
        name: "half grown, fading in faster",
        args: [0.5],
        expected: { insetLeftPct: 50, opacity: 0.7 },
      },
      { name: "grown", args: [1], expected: { insetLeftPct: 0, opacity: 1 } },
      { name: "an overshoot is clamped", args: [1.2], expected: { insetLeftPct: 0, opacity: 1 } },
      {
        name: "an undershoot is clamped",
        args: [-0.1],
        expected: { insetLeftPct: 100, opacity: 0 },
      },
    ],
  },
];
