// Golden morph plans.
import type { KernelFixture } from "../fixtures.ts";

export const MORPH_FIXTURES: readonly KernelFixture[] = [
  {
    fn: "morphPlan",
    cases: [
      {
        name: "a menu opens out of its button",
        args: [
          {
            x: 300,
            y: 40,
            w: 44,
            h: 44,
            r: 22,
          },
          {
            x: 160,
            y: 90,
            w: 220,
            h: 300,
            r: 26,
          },
          "open",
        ],
        expected: {
          dir: "open",
          anchor: [0.7364, 0],
          start: {
            ax: 332.4016,
            ay: 40,
            w: 44,
            h: 44,
            r: 22,
          },
          end: {
            ax: 322.008,
            ay: 90,
            w: 220,
            h: 300,
            r: 26,
          },
          tuning: {
            ax: [0.3, 0.78],
            ay: [0.3, 0.74],
            w: [0.22, 0.8],
            h: [0.26, 0.8],
            r: [0.3, 1],
            content: [0.24, 1],
            contentDelayMs: 50,
            staggerMs: 14,
            blur: 8,
            contentScale: 0.94,
            delayMs: 0,
          },
        },
      },
      {
        name: "a menu folds back into its button",
        args: [
          {
            x: 160,
            y: 90,
            w: 220,
            h: 300,
            r: 26,
          },
          {
            x: 300,
            y: 40,
            w: 44,
            h: 44,
            r: 22,
          },
          "close",
        ],
        expected: {
          dir: "close",
          anchor: [0.7364, 0],
          start: {
            ax: 322.008,
            ay: 90,
            w: 220,
            h: 300,
            r: 26,
          },
          end: {
            ax: 332.4016,
            ay: 40,
            w: 44,
            h: 44,
            r: 22,
          },
          tuning: {
            ax: [0.24, 1],
            ay: [0.24, 1],
            w: [0.24, 1],
            h: [0.2, 1],
            r: [0.24, 1],
            content: [0.12, 1],
            contentDelayMs: 0,
            staggerMs: 0,
            blur: 6,
            contentScale: 0.96,
            delayMs: 0,
          },
        },
      },
      {
        name: "a sheet grows from a bar",
        args: [
          {
            x: 16,
            y: 800,
            w: 370,
            h: 50,
            r: 25,
          },
          {
            x: 0,
            y: 72,
            w: 402,
            h: 802,
            r: 34,
          },
          "open",
          "sheet",
        ],
        expected: {
          dir: "open",
          anchor: [0.5, 0.9389],
          start: {
            ax: 201,
            ay: 846.945,
            w: 370,
            h: 50,
            r: 25,
          },
          end: {
            ax: 201,
            ay: 824.9978,
            w: 402,
            h: 802,
            r: 34,
          },
          tuning: {
            ax: [0.3, 0.9],
            ay: [0.46, 1],
            w: [0.24, 0.76],
            h: [0.42, 0.8],
            r: [0.36, 1],
            content: [0.28, 1],
            contentDelayMs: 40,
            staggerMs: 12,
            blur: 10,
            contentScale: 0.96,
            delayMs: 0,
          },
        },
      },
      {
        name: "a radius larger than the box is clamped concentric",
        args: [
          {
            x: 0,
            y: 0,
            w: 20,
            h: 10,
            r: 40,
          },
          {
            x: 0,
            y: 0,
            w: 100,
            h: 60,
          },
          "open",
        ],
        expected: {
          dir: "open",
          anchor: [0.1, 0.0833],
          start: {
            ax: 2,
            ay: 0.833,
            w: 20,
            h: 10,
            r: 5,
          },
          end: {
            ax: 10,
            ay: 4.998,
            w: 100,
            h: 60,
            r: 0,
          },
          tuning: {
            ax: [0.3, 0.78],
            ay: [0.3, 0.74],
            w: [0.22, 0.8],
            h: [0.26, 0.8],
            r: [0.3, 1],
            content: [0.24, 1],
            contentDelayMs: 50,
            staggerMs: 14,
            blur: 8,
            contentScale: 0.94,
            delayMs: 0,
          },
        },
      },
    ],
  },
  {
    fn: "morphBox",
    cases: [
      {
        name: "a plan's start channels give back the source",
        args: [{ anchor: [0.7364, 0] }, { ax: 332.4016, ay: 40, w: 44, h: 44, r: 22 }],
        expected: { x: 300, y: 40, w: 44, h: 44, r: 22 },
      },
      {
        name: "mid-flight the anchor stays put",
        args: [{ anchor: [0.25, 0.5] }, { ax: 150, ay: 50, w: 200, h: 100, r: 30 }],
        expected: { x: 100, y: 0, w: 200, h: 100, r: 30 },
      },
      {
        name: "the radius is clamped concentric",
        args: [{ anchor: [0.25, 0.5] }, { ax: 150, ay: 50, w: 200, h: 100, r: 999 }],
        expected: { x: 100, y: 0, w: 200, h: 100, r: 50 },
      },
      {
        name: "the shorter side sets the clamp",
        args: [{ anchor: [0, 0] }, { ax: 0, ay: 0, w: 10, h: 40, r: 30 }],
        expected: { x: 0, y: 0, w: 10, h: 40, r: 5 },
      },
      {
        name: "a negative radius is 0",
        args: [{ anchor: [0, 0] }, { ax: 0, ay: 0, w: 10, h: 40, r: -3 }],
        expected: { x: 0, y: 0, w: 10, h: 40, r: 0 },
      },
    ],
  },
  {
    fn: "retargetAnchor",
    cases: [
      {
        name: "a new anchor keeps the box and every edge's speed",
        args: [
          { x: 100, y: 50, w: 200, h: 100 },
          { ax: 500, ay: -200, w: 400, h: 100 },
          [0.5, 0.5],
          [1, 0],
        ],
        expected: { ax: 300, ay: 50, vax: 700, vay: -250 },
      },
      {
        name: "the same anchor changes nothing",
        args: [
          { x: 0, y: 0, w: 100, h: 100 },
          { ax: 10, ay: 20, w: 30, h: 40 },
          [0.25, 0.75],
          [0.25, 0.75],
        ],
        expected: { ax: 25, ay: 75, vax: 10, vay: 20 },
      },
    ],
  },
  {
    fn: "stretchTarget",
    cases: [
      { name: "at rest none", args: [0], expected: 0 },
      { name: "1000 px/s", args: [1000], expected: 0.015 },
      { name: "3000 px/s", args: [3000], expected: 0.045 },
      { name: "capped at 0.05", args: [10000], expected: 0.05 },
      { name: "a speed has no sign", args: [-1000], expected: 0.015 },
    ],
  },
  {
    fn: "stretchMatrix",
    cases: [
      { name: "at rest the identity", args: [1, 0, 0], expected: { s: 0, matrix: [1, 0, 1] } },
      {
        name: "below the floor the identity",
        args: [1, 0, 0.0001],
        expected: { s: 0, matrix: [1, 0, 1] },
      },
      {
        name: "horizontal: long axis 1 + s, short 1 / sqrt(1 + s)",
        args: [1, 0, 0.05],
        expected: { s: 0.05, matrix: [1.05, 0, 0.9759] },
      },
      {
        name: "diagonal: a shear",
        args: [Math.SQRT1_2, Math.SQRT1_2, 0.05],
        expected: { s: 0.05, matrix: [1.013, 0.037, 1.013] },
      },
    ],
  },
  {
    fn: "contentPaint",
    cases: [
      {
        name: "hidden",
        args: [0, { blur: 8, contentScale: 0.94 }],
        expected: { opacity: 0, blur: 8, scale: 0.94 },
      },
      {
        name: "half way",
        args: [0.5, { blur: 8, contentScale: 0.94 }],
        expected: { opacity: 0.5, blur: 4, scale: 0.97 },
      },
      {
        name: "shown",
        args: [1, { blur: 8, contentScale: 0.94 }],
        expected: { opacity: 1, blur: 0, scale: 1 },
      },
      {
        name: "under 0.05 px of blur is none",
        args: [0.995, { blur: 8, contentScale: 0.94 }],
        expected: { opacity: 0.995, blur: 0, scale: 0.9997 },
      },
      {
        name: "the scale follows the spring past 1",
        args: [1.2, { blur: 8, contentScale: 0.94 }],
        expected: { opacity: 1, blur: 0, scale: 1.012 },
      },
      {
        name: "no content scale",
        args: [0.5, { blur: 6, contentScale: 1 }],
        expected: { opacity: 0.5, blur: 3, scale: 1 },
      },
    ],
  },
  {
    fn: "morphHandoffOpacity",
    cases: [
      {
        name: "on its source the surface is clear",
        args: [
          { x: 300, y: 740, w: 50, h: 26 },
          { x: 300, y: 740, w: 50, h: 26 },
          { x: 12, y: 192, w: 378, h: 540 },
        ],
        expected: 0,
      },
      {
        name: "half the hand-off share grown: half opaque",
        args: [
          { x: 12, y: 192, w: 99.2, h: 77.4 },
          { x: 300, y: 740, w: 50, h: 26 },
          { x: 12, y: 192, w: 378, h: 540 },
        ],
        expected: 0.5,
      },
      {
        name: "past the hand-off share: opaque",
        args: [
          { x: 12, y: 192, w: 300, h: 400 },
          { x: 300, y: 740, w: 50, h: 26 },
          { x: 12, y: 192, w: 378, h: 540 },
        ],
        expected: 1,
      },
      {
        name: "the axis grown most decides",
        args: [
          { x: 100, y: 600, w: 80, h: 60 },
          { x: 300, y: 740, w: 50, h: 26 },
          { x: 12, y: 192, w: 378, h: 540 },
        ],
        expected: 0.3049,
      },
      {
        name: "no growth holds nothing back",
        args: [
          { x: 300, y: 740, w: 50, h: 26 },
          { x: 300, y: 740, w: 50, h: 26 },
          { x: 300, y: 740, w: 50, h: 26 },
        ],
        expected: 1,
      },
    ],
  },
];
