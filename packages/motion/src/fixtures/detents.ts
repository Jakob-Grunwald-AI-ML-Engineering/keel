// Golden detent releases and drags. Positions grow toward dismissal (a sheet's top edge).
import type { KernelFixture } from "../fixtures.ts";

export const DETENT_FIXTURES: readonly KernelFixture[] = [
  {
    fn: "detentOnRelease",
    cases: [
      {
        name: "a slow release settles on the nearest detent (lower)",
        args: [
          {
            position: 317,
            velocity: 0,
            detents: [72, 437],
            dismissAt: 874,
            dismissible: true,
          },
        ],
        expected: {
          to: 437,
        },
      },
      {
        name: "a slow release settles on the nearest detent (upper)",
        args: [
          {
            position: 187,
            velocity: 0,
            detents: [72, 437],
            dismissAt: 874,
            dismissible: true,
          },
        ],
        expected: {
          to: 72,
        },
      },
      {
        name: "500 px/s stays",
        args: [
          {
            position: 420,
            velocity: -500,
            detents: [72, 437],
            dismissAt: 874,
            dismissible: true,
          },
        ],
        expected: {
          to: 437,
        },
      },
      {
        name: "an upward fling at 1000 px/s goes one detent up",
        args: [
          {
            position: 420,
            velocity: -1000,
            detents: [72, 437],
            dismissAt: 874,
            dismissible: true,
          },
        ],
        expected: {
          to: 72,
        },
      },
      {
        name: "the fling threshold is 800 px/s",
        args: [
          {
            position: 420,
            velocity: -800,
            detents: [72, 437],
            dismissAt: 874,
            dismissible: true,
          },
        ],
        expected: {
          to: 72,
        },
      },
      {
        name: "just under the threshold stays",
        args: [
          {
            position: 420,
            velocity: -799,
            detents: [72, 437],
            dismissAt: 874,
            dismissible: true,
          },
        ],
        expected: {
          to: 437,
        },
      },
      {
        name: "a downward fling from the lowest detent dismisses",
        args: [
          {
            position: 437,
            velocity: 1000,
            detents: [72, 437],
            dismissAt: 874,
            dismissible: true,
          },
        ],
        expected: {
          to: "dismiss",
        },
      },
      {
        name: "a downward fling from the tallest goes one detent, not out",
        args: [
          {
            position: 100,
            velocity: 1500,
            detents: [72, 437],
            dismissAt: 874,
            dismissible: true,
          },
        ],
        expected: {
          to: 437,
        },
      },
      {
        name: "a downward fling that cannot dismiss lands on the lowest detent",
        args: [
          {
            position: 450,
            velocity: 1000,
            detents: [72, 437],
            dismissAt: 874,
            dismissible: false,
          },
        ],
        expected: {
          to: 437,
        },
      },
      {
        name: "an upward fling on the tallest detent stays there",
        args: [
          {
            position: 72,
            velocity: -1200,
            detents: [72, 437],
            dismissAt: 874,
            dismissible: true,
          },
        ],
        expected: {
          to: 72,
        },
      },
      {
        name: "pulled above the tallest, it springs back",
        args: [
          {
            position: 40,
            velocity: 0,
            detents: [72, 437],
            dismissAt: 874,
            dismissible: true,
          },
        ],
        expected: {
          to: 72,
        },
      },
      {
        name: "past 35% of the space below the lowest detent it dismisses",
        args: [
          {
            position: 590.95,
            velocity: 0,
            detents: [72, 437],
            dismissAt: 874,
            dismissible: true,
          },
        ],
        expected: {
          to: "dismiss",
        },
      },
      {
        name: "short of 35% it returns",
        args: [
          {
            position: 588.95,
            velocity: 0,
            detents: [72, 437],
            dismissAt: 874,
            dismissible: true,
          },
        ],
        expected: {
          to: 437,
        },
      },
      {
        name: "not dismissible: always a detent",
        args: [
          {
            position: 800,
            velocity: 0,
            detents: [72, 437],
            dismissAt: 874,
            dismissible: false,
          },
        ],
        expected: {
          to: 437,
        },
      },
      {
        name: "detents in any order",
        args: [
          {
            position: 317,
            velocity: 0,
            detents: [437, 72],
            dismissAt: 874,
            dismissible: true,
          },
        ],
        expected: {
          to: 437,
        },
      },
      {
        name: "one-per-flick off lets a hard fling carry past one detent",
        args: [
          {
            position: 437,
            velocity: -2000,
            detents: [72, 200, 437],
            dismissAt: 874,
            dismissible: true,
            onePerFlick: false,
          },
        ],
        expected: {
          to: 72,
        },
      },
      {
        name: "a single detent: a slow flick down snaps back",
        args: [
          {
            position: 152,
            velocity: 500,
            detents: [72],
            dismissAt: 874,
            dismissible: true,
          },
        ],
        expected: {
          to: 72,
        },
      },
      {
        name: "a single detent: a fast flick down dismisses",
        args: [
          {
            position: 172,
            velocity: 1000,
            detents: [72],
            dismissAt: 874,
            dismissible: true,
          },
        ],
        expected: {
          to: "dismiss",
        },
      },
      {
        name: "no detents dismisses",
        args: [
          {
            position: 0,
            velocity: 0,
            detents: [],
            dismissAt: 874,
            dismissible: true,
          },
        ],
        expected: {
          to: "dismiss",
        },
      },
    ],
  },
  {
    fn: "sheetDrag",
    cases: [
      {
        name: "below the tallest detent it tracks 1:1",
        args: [
          {
            start: 437,
            delta: -100,
            detents: [72, 437],
            dimension: 874,
          },
        ],
        expected: 337,
      },
      {
        name: "toward dismissal it tracks freely",
        args: [
          {
            start: 437,
            delta: 300,
            detents: [72, 437],
            dimension: 874,
          },
        ],
        expected: 737,
      },
      {
        name: "above the tallest it bands",
        args: [
          {
            start: 100,
            delta: -78,
            detents: [72, 437],
            dimension: 874,
          },
        ],
        expected: 45.3389,
      },
      {
        name: "no detents: 1:1",
        args: [
          {
            start: 10,
            delta: -30,
            detents: [],
            dimension: 874,
          },
        ],
        expected: -20,
      },
    ],
  },
  {
    fn: "sheetSettleSpring",
    cases: [
      { name: "toward a taller detent: sheetUp", args: [600, 200], expected: [0.38, 0.95] },
      { name: "to a lower detent: sheetBack", args: [200, 600], expected: [0.35, 1] },
      { name: "back to the same detent: sheetBack", args: [437, 437], expected: [0.35, 1] },
      { name: "off the screen: sheetDismiss", args: [437, "dismiss"], expected: [0.35, 1] },
      { name: "into a bar: sheetMinimize", args: [437, "minimize"], expected: [0.34, 0.8] },
    ],
  },
  {
    fn: "peekPresentation",
    cases: [
      {
        name: "a phone peek past a third of the screen is a sheet",
        args: [true, 400, 844],
        expected: "sheet",
      },
      { name: "282 of 844 is past a third", args: [true, 282, 844], expected: "sheet" },
      { name: "281 of 844 is not", args: [true, 281, 844], expected: "popover" },
      { name: "a short phone peek is a popover", args: [true, 200, 844], expected: "popover" },
      {
        name: "a wide-screen peek is always a popover",
        args: [false, 900, 900],
        expected: "popover",
      },
    ],
  },
];
