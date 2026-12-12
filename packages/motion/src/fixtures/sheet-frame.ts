// Golden sheet frames on a 402 × 874 phone viewport (safe areas 62 top, 34 bottom): large at 72,
// medium at 437.
import type { KernelFixture } from "../fixtures.ts";

const phone = { height: 874, keyboard: 0, safeTop: 62, safeBottom: 34 };
const both = { large: 72, medium: 437 };

export const SHEET_FRAME_FIXTURES: readonly KernelFixture[] = [
  {
    fn: "floatGap",
    cases: [
      { name: "clears the home indicator", args: [phone], expected: 17 },
      { name: "no safe area: the floor", args: [{ ...phone, safeBottom: 0 }], expected: 9 },
      { name: "rides a keyboard at the floor", args: [{ ...phone, keyboard: 300 }], expected: 9 },
    ],
  },
  {
    fn: "largeTop",
    cases: [{ name: "just under the safe-area top", args: [phone], expected: 72 }],
  },
  {
    fn: "mediumTop",
    cases: [
      { name: "half the viewport", args: [phone], expected: 437 },
      {
        name: "never above large",
        args: [{ height: 100, keyboard: 0, safeTop: 62, safeBottom: 0 }],
        expected: 72,
      },
    ],
  },
  {
    fn: "detentTop",
    cases: [
      { name: "large", args: ["large", phone], expected: 72 },
      { name: "medium", args: ["medium", phone], expected: 437 },
    ],
  },
  {
    fn: "detentFrame",
    cases: [
      {
        name: "medium floats",
        args: [437, both, phone],
        expected: { height: 420, inset: 8, gap: 17, bottomRadius: 34, translate: 0, scrim: 1 },
      },
      {
        name: "large is edge to edge",
        args: [72, both, phone],
        expected: { height: 802, inset: 0, gap: 0, bottomRadius: 0, translate: 0, scrim: 1 },
      },
      {
        name: "halfway between, the shape morphs",
        args: [254.5, both, phone],
        expected: { height: 611, inset: 4, gap: 8.5, bottomRadius: 17, translate: 0, scrim: 1 },
      },
      {
        name: "below medium it slides and dims",
        args: [537, both, phone],
        expected: {
          height: 420,
          inset: 8,
          gap: 17,
          bottomRadius: 34,
          translate: 100,
          scrim: 0.7711670480549199,
        },
      },
      {
        name: "a large-only sheet never floats",
        args: [72, { large: 72, medium: null }, phone],
        expected: { height: 802, inset: 0, gap: 0, bottomRadius: 0, translate: 0, scrim: 1 },
      },
      {
        name: "pulled above large it stretches",
        args: [40, both, phone],
        expected: { height: 834, inset: 0, gap: 0, bottomRadius: 0, translate: 0, scrim: 1 },
      },
    ],
  },
  {
    fn: "scrimFor",
    cases: [
      { name: "full at the lowest detent", args: [400, 437, 874], expected: 1 },
      { name: "clear at the foot", args: [874, 437, 874], expected: 0 },
      { name: "half way", args: [655.5, 437, 874], expected: 0.5 },
      { name: "a degenerate span", args: [900, 874, 874], expected: 0 },
    ],
  },
];
