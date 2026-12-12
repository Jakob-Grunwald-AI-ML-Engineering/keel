// Golden swipe action layouts: two 44 px circles rest open at 118 px, two 72 px blocks at 144.
import type { KernelFixture } from "../fixtures.ts";

const circle = (width: number, f: number) => ({ width, scale: 0.55 + 0.45 * f, opacity: f });
const block = (width: number) => ({ width, scale: 1, opacity: 1 });

export const SWIPE_ACTION_FIXTURES: readonly KernelFixture[] = [
  {
    fn: "swipeActionSize",
    cases: [
      { name: "a tall row holds the full circle", args: [96], expected: 50 },
      { name: "72 is tall", args: [72], expected: 50 },
      { name: "71 is short", args: [71], expected: 44 },
      { name: "a short row: its height less 12", args: [54], expected: 42 },
      { name: "never under 32", args: [36], expected: 32 },
      { name: "a capsule is full size on any row", args: [40, "capsule"], expected: 50 },
      { name: "a pad is 64 wide", args: [40, "pad"], expected: 64 },
    ],
  },
  {
    fn: "swipeRest",
    cases: [
      { name: "no actions", args: [0, 50], expected: 0 },
      { name: "one circle: inset, circle, inset", args: [1, 50], expected: 70 },
      { name: "two circles and a gap", args: [2, 44], expected: 118 },
    ],
  },
  {
    fn: "swipeActionLayout",
    cases: [
      {
        name: "closed: hidden and small",
        args: [2, 44, 0, false],
        expected: [circle(44, 0), circle(44, 0)],
      },
      {
        name: "the edge circle half revealed first",
        args: [2, 44, 32, false],
        expected: [circle(44, 0.5), circle(44, 0)],
      },
      {
        name: "at rest both shown",
        args: [2, 44, 118, false],
        expected: [circle(44, 1), circle(44, 1)],
      },
      {
        name: "past rest the edge action widens",
        args: [2, 44, 148, false],
        expected: [circle(74, 1), circle(44, 1)],
      },
      {
        name: "armed, the edge action fills the revealed space",
        args: [2, 44, 300, true],
        expected: [circle(226, 1), circle(44, 1)],
      },
    ],
  },
  {
    fn: "swipeBlockRest",
    cases: [
      { name: "two blocks", args: [2], expected: 144 },
      { name: "none", args: [0], expected: 0 },
    ],
  },
  {
    fn: "swipeBlockLayout",
    cases: [
      {
        name: "short of rest the blocks keep their size",
        args: [2, 100, false],
        expected: [block(72), block(72)],
      },
      {
        name: "past rest the edge block widens",
        args: [2, 180, false],
        expected: [block(108), block(72)],
      },
      {
        name: "armed, the edge block fills the revealed space",
        args: [2, 300, true],
        expected: [block(228), block(72)],
      },
    ],
  },
];
