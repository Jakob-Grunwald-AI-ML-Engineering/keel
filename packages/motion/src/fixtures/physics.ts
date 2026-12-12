// Golden physics: rubber band, fling rest and finger velocity.
import type { KernelFixture } from "../fixtures.ts";

export const PHYSICS_FIXTURES: readonly KernelFixture[] = [
  {
    fn: "rubberBand",
    cases: [
      {
        name: "no overshoot gives 0",
        args: [0, 874],
        expected: 0,
      },
      {
        name: "50 px past a tall viewport",
        args: [50, 874],
        expected: 26.6611,
      },
      {
        name: "100 px resists more than half the finger",
        args: [100, 874],
        expected: 51.7438,
      },
      {
        name: "huge pulls never reach the dimension",
        args: [1000000, 874],
        expected: 872.6133,
      },
      {
        name: "sign preserving",
        args: [-50, 874],
        expected: -26.6611,
      },
      {
        name: "the bare-side dimension of a swipe row",
        args: [40, 30],
        expected: 12.6923,
      },
      {
        name: "a custom stiffness",
        args: [50, 874, 0.3],
        expected: 14.7469,
      },
      {
        name: "a zero dimension gives 0",
        args: [50, 0],
        expected: 0,
      },
    ],
  },
  {
    fn: "projectRest",
    cases: [
      {
        name: "a fling of 1000 px/s travels 499 px",
        args: [0, 1000],
        expected: 499,
      },
      {
        name: "upward from 437",
        args: [437, -1000],
        expected: -62,
      },
      {
        name: "no velocity rests where it is",
        args: [120, 0],
        expected: 120,
      },
    ],
  },
  {
    fn: "createVelocityTracker",
    cases: [
      {
        name: "a constant 1 px/ms finger reads 1000 px/s",
        samples: [
          [0, 0, 0],
          [8, 8, -4],
          [16, 16, -8],
          [24, 24, -12],
        ],
        at: 24,
        expected: {
          x: 1000,
          y: -500,
        },
      },
      {
        name: "one sample reads 0",
        samples: [[0, 10, 10]],
        at: 0,
        expected: {
          x: 0,
          y: 0,
        },
      },
      {
        name: "a finger that rested 80 ms before lift reads 0",
        samples: [
          [0, 0, 0],
          [10, 20, 0],
          [20, 40, 0],
        ],
        at: 101,
        expected: {
          x: 0,
          y: 0,
        },
      },
      {
        name: "only the last 100 ms count: an old fast start does not",
        samples: [
          [0, 0, 0],
          [10, 100, 0],
          [150, 110, 0],
          [160, 120, 0],
          [170, 130, 0],
        ],
        at: 170,
        expected: {
          x: 1000,
          y: 0,
        },
      },
      {
        name: "a shorter window",
        windowMs: 20,
        samples: [
          [0, 0, 0],
          [10, 50, 0],
          [20, 60, 0],
          [30, 70, 0],
        ],
        at: 30,
        expected: {
          x: 1000,
          y: 0,
        },
      },
    ],
  },
];
