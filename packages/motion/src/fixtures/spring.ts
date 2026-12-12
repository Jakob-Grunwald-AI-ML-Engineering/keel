// Golden spring samples: steps, rest and CSS easings.
import type { KernelFixture } from "../fixtures.ts";

export const SPRING_FIXTURES: readonly KernelFixture[] = [
  {
    fn: "stepSpring",
    cases: [
      {
        name: "critically damped, one 60 Hz frame toward 100",
        args: [
          {
            x: 0,
            v: 0,
          },
          100,
          [0.28, 1],
          16,
        ],
        expected: {
          x: 5.0919,
          v: 562.6456,
        },
      },
      {
        name: "critically damped, 100 ms",
        args: [
          {
            x: 0,
            v: 0,
          },
          100,
          [0.28, 1],
          100,
        ],
        expected: {
          x: 65.6026,
          v: 533.9359,
        },
      },
      {
        name: "underdamped overshoots its target",
        args: [
          {
            x: 0,
            v: 0,
          },
          100,
          [0.3, 0.8],
          250,
        ],
        expected: {
          x: 101.5165,
          v: 0,
        },
      },
      {
        name: "overdamped never overshoots",
        args: [
          {
            x: 0,
            v: 0,
          },
          100,
          [0.3, 1.4],
          250,
        ],
        expected: {
          x: 86.5462,
          v: 118.3996,
        },
      },
      {
        name: "carries a release velocity",
        args: [
          {
            x: 50,
            v: -1200,
          },
          0,
          [0.49, 1],
          16,
        ],
        expected: {
          x: 33.4425,
          v: -884.0246,
        },
      },
      {
        name: "a zero step changes nothing",
        args: [
          {
            x: 12,
            v: 30,
          },
          0,
          [0.3, 0.8],
          0,
        ],
        expected: {
          x: 12,
          v: 30,
        },
      },
    ],
  },
  {
    fn: "isSettled",
    cases: [
      {
        name: "at the target and still",
        args: [
          {
            x: 100,
            v: 0,
          },
          100,
        ],
        expected: true,
      },
      {
        name: "near but moving",
        args: [
          {
            x: 100.005,
            v: 5,
          },
          100,
        ],
        expected: false,
      },
      {
        name: "still but short",
        args: [
          {
            x: 99.9,
            v: 0,
          },
          100,
        ],
        expected: false,
      },
      {
        name: "a coarse tolerance",
        args: [
          {
            x: 99.6,
            v: 10,
          },
          100,
          0.5,
        ],
        expected: true,
      },
    ],
  },
  {
    fn: "springEasing",
    cases: [
      {
        name: "critically damped, 4 stops",
        args: [[0.28, 1], 4],
        expected: {
          easing: "linear(0,0.6199,0.9218,0.9865,1)",
          durationMs: 374,
        },
      },
      {
        name: "underdamped overshoots 1",
        args: [[0.3, 0.8], 8],
        expected: {
          easing: "linear(0,0.2887,0.6727,0.9005,0.9924,1.0146,1.0124,1.0063,1)",
          durationMs: 380,
        },
      },
      {
        name: "overdamped never overshoots",
        args: [[0.3, 1.4], 6],
        expected: {
          easing: "linear(0,0.5818,0.8556,0.9502,0.9828,0.9941,1)",
          durationMs: 726,
        },
      },
    ],
  },
];
