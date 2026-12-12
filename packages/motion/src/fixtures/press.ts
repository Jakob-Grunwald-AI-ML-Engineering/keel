// Golden press frames.
import type { KernelFixture } from "../fixtures.ts";

export const PRESS_FIXTURES: readonly KernelFixture[] = [
  {
    fn: "pressFrame",
    cases: [
      {
        name: "a control at touch-down",
        args: [
          "control",
          {
            w: 68,
            h: 68,
          },
          0,
        ],
        expected: {
          scale: 1,
          highlight: 0,
        },
      },
      {
        name: "a control 100 ms in has most of its swell",
        args: [
          "control",
          {
            w: 68,
            h: 68,
          },
          100,
        ],
        expected: {
          scale: 1.2159,
          highlight: 0.7389,
        },
      },
      {
        name: "a 68 pt control settles at 1.2426",
        args: [
          "control",
          {
            w: 68,
            h: 68,
          },
          2000,
        ],
        expected: {
          scale: 1.2426,
          highlight: 1,
        },
      },
      {
        name: "an 83 pt control settles at 1.1988",
        args: [
          "control",
          {
            w: 83,
            h: 44,
          },
          2000,
        ],
        expected: {
          scale: 1.1988,
          highlight: 1,
        },
      },
      {
        name: "a small control caps at 1.30",
        args: [
          "control",
          {
            w: 48,
            h: 48,
          },
          2000,
        ],
        expected: {
          scale: 1.3,
          highlight: 1,
        },
      },
      {
        name: "a row never scales; its highlight fades in",
        args: [
          "row",
          {
            w: 360,
            h: 72,
          },
          100,
        ],
        expected: {
          scale: 1,
          highlight: 0.6568,
        },
      },
      {
        name: "a row held past the long press deepens to full",
        args: [
          "row",
          {
            w: 360,
            h: 72,
          },
          1500,
        ],
        expected: {
          scale: 1,
          highlight: 1,
        },
      },
      {
        name: "a lens neither scales nor highlights",
        args: [
          "lens",
          {
            w: 120,
            h: 32,
          },
          500,
        ],
        expected: {
          scale: 1,
          highlight: 0,
        },
      },
      {
        name: "a zero size does not scale",
        args: [
          "control",
          {
            w: 0,
            h: 0,
          },
          500,
        ],
        expected: {
          scale: 1,
          highlight: 0.9755,
        },
      },
    ],
  },
  {
    fn: "bloomReach",
    cases: [
      { name: "from a corner: the far corner, padded", args: [100, 40, 0, 0], expected: 113.0885 },
      { name: "from the centre", args: [100, 40, 50, 20], expected: 56.5442 },
      {
        name: "from near the right edge it reaches left",
        args: [100, 40, 90, 10],
        expected: 99.6117,
      },
    ],
  },
];
