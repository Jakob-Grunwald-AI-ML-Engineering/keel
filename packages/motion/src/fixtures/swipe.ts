// Golden swipe traces on a 360 px row (and the boundary traces on a 400 px one): lead actions rest
// at 100, trail at 140.
import type { KernelFixture } from "../fixtures.ts";

/** A 400 px row: arms at 248, armed offset 377, fling travel 160. */
const wide = { width: 400, lead: { rest: 100, edge: true }, trail: { rest: 140, edge: true } };
/** A row not yet measured. */
const unmeasured = { width: 0, trail: { rest: 140, edge: true } };

export const SWIPE_FIXTURES: readonly KernelFixture[] = [
  {
    fn: "swipeStep",
    cases: [
      {
        name: "swipe commit: arms at 62%, jumps to W - 23, commits on release",
        geometry: {
          width: 360,
          lead: {
            rest: 100,
            edge: true,
          },
          trail: {
            rest: 140,
            edge: true,
          },
        },
        steps: [
          {
            event: {
              kind: "down",
              x: 300,
              y: 100,
            },
            phase: "undecided",
            effects: [],
          },
          {
            event: {
              kind: "move",
              x: 295,
              y: 100,
              shown: 0,
            },
            phase: "undecided",
            effects: [],
          },
          {
            event: {
              kind: "move",
              x: 290,
              y: 100,
              shown: 0,
            },
            phase: "tracking",
            effects: [
              {
                kind: "claim",
              },
              {
                kind: "follow",
                to: 0,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "move",
              x: 240,
              y: 100,
              shown: 0,
            },
            phase: "tracking",
            effects: [
              {
                kind: "follow",
                to: -35,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "move",
              x: 100,
              y: 100,
              shown: -35,
            },
            phase: "tracking",
            effects: [
              {
                kind: "follow",
                to: -175,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "move",
              x: 50,
              y: 100,
              shown: -175,
            },
            phase: "armed",
            effects: [
              {
                kind: "haptic",
                haptic: "arm",
              },
              {
                kind: "follow",
                to: -337,
                spring: [0.3, 0.8],
              },
            ],
          },
          {
            event: {
              kind: "up",
              vx: -100,
              shown: -337,
            },
            phase: "committed",
            effects: [
              {
                kind: "haptic",
                haptic: "commit",
              },
              {
                kind: "commit",
                side: "trail",
              },
              {
                kind: "settle",
                to: -360,
                spring: [0.28, 1],
                velocity: -100,
              },
            ],
          },
          {
            event: {
              kind: "settled",
            },
            phase: "committed",
            effects: [],
          },
          {
            event: {
              kind: "reset",
            },
            phase: "idle",
            effects: [],
          },
        ],
      },
      {
        name: "swipe rest: a short drag opens, a tap elsewhere closes",
        geometry: {
          width: 360,
          lead: {
            rest: 100,
            edge: true,
          },
          trail: {
            rest: 140,
            edge: true,
          },
        },
        steps: [
          {
            event: {
              kind: "down",
              x: 300,
              y: 100,
            },
            phase: "undecided",
            effects: [],
          },
          {
            event: {
              kind: "move",
              x: 290,
              y: 100,
              shown: 0,
            },
            phase: "tracking",
            effects: [
              {
                kind: "claim",
              },
              {
                kind: "follow",
                to: 0,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "move",
              x: 240,
              y: 100,
              shown: 0,
            },
            phase: "tracking",
            effects: [
              {
                kind: "follow",
                to: -35,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "move",
              x: 255,
              y: 100,
              shown: -35,
            },
            phase: "tracking",
            effects: [
              {
                kind: "follow",
                to: -20,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "up",
              vx: -50,
              shown: -45,
            },
            phase: "settling",
            effects: [
              {
                kind: "settle",
                to: -140,
                spring: [0.49, 1],
                velocity: -50,
              },
            ],
          },
          {
            event: {
              kind: "settled",
            },
            phase: "open",
            effects: [],
          },
          {
            event: {
              kind: "close",
            },
            phase: "settling",
            effects: [
              {
                kind: "settle",
                to: 0,
                spring: [0.28, 1],
                velocity: 0,
              },
            ],
          },
          {
            event: {
              kind: "settled",
            },
            phase: "idle",
            effects: [],
          },
        ],
      },
      {
        name: "swipe fling: 1000 px/s past 40% of the width commits",
        geometry: {
          width: 360,
          lead: {
            rest: 100,
            edge: true,
          },
          trail: {
            rest: 140,
            edge: true,
          },
        },
        steps: [
          {
            event: {
              kind: "down",
              x: 300,
              y: 100,
            },
            phase: "undecided",
            effects: [],
          },
          {
            event: {
              kind: "move",
              x: 290,
              y: 100,
              shown: 0,
            },
            phase: "tracking",
            effects: [
              {
                kind: "claim",
              },
              {
                kind: "follow",
                to: 0,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "move",
              x: 140,
              y: 100,
              shown: 0,
            },
            phase: "tracking",
            effects: [
              {
                kind: "follow",
                to: -135,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "up",
              vx: -1000,
              shown: -135,
            },
            phase: "committed",
            effects: [
              {
                kind: "haptic",
                haptic: "commit",
              },
              {
                kind: "commit",
                side: "trail",
              },
              {
                kind: "settle",
                to: -360,
                spring: [0.28, 1],
                velocity: -1000,
              },
            ],
          },
        ],
      },
      {
        name: "swipe fling: short of 40% it opens",
        geometry: {
          width: 360,
          lead: {
            rest: 100,
            edge: true,
          },
          trail: {
            rest: 140,
            edge: true,
          },
        },
        steps: [
          {
            event: {
              kind: "down",
              x: 300,
              y: 100,
            },
            phase: "undecided",
            effects: [],
          },
          {
            event: {
              kind: "move",
              x: 290,
              y: 100,
              shown: 0,
            },
            phase: "tracking",
            effects: [
              {
                kind: "claim",
              },
              {
                kind: "follow",
                to: 0,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "move",
              x: 200,
              y: 100,
              shown: 0,
            },
            phase: "tracking",
            effects: [
              {
                kind: "follow",
                to: -75,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "up",
              vx: -1200,
              shown: -75,
            },
            phase: "settling",
            effects: [
              {
                kind: "settle",
                to: -140,
                spring: [0.49, 1],
                velocity: -1200,
              },
            ],
          },
        ],
      },
      {
        name: "swipe disarm: 12 px below the arm point",
        geometry: {
          width: 360,
          lead: {
            rest: 100,
            edge: true,
          },
          trail: {
            rest: 140,
            edge: true,
          },
        },
        steps: [
          {
            event: {
              kind: "down",
              x: 300,
              y: 100,
            },
            phase: "undecided",
            effects: [],
          },
          {
            event: {
              kind: "move",
              x: 290,
              y: 100,
              shown: 0,
            },
            phase: "tracking",
            effects: [
              {
                kind: "claim",
              },
              {
                kind: "follow",
                to: 0,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "move",
              x: 50,
              y: 100,
              shown: 0,
            },
            phase: "armed",
            effects: [
              {
                kind: "haptic",
                haptic: "arm",
              },
              {
                kind: "follow",
                to: -337,
                spring: [0.3, 0.8],
              },
            ],
          },
          {
            event: {
              kind: "move",
              x: 58,
              y: 100,
              shown: -337,
            },
            phase: "armed",
            effects: [
              {
                kind: "follow",
                to: -337,
                spring: [0.3, 0.8],
              },
            ],
          },
          {
            event: {
              kind: "move",
              x: 66,
              y: 100,
              shown: -337,
            },
            phase: "tracking",
            effects: [
              {
                kind: "haptic",
                haptic: "arm",
              },
              {
                kind: "follow",
                to: -209,
                spring: [0.3, 0.8],
              },
            ],
          },
          {
            event: {
              kind: "up",
              vx: 0,
              shown: -209,
            },
            phase: "settling",
            effects: [
              {
                kind: "settle",
                to: -140,
                spring: [0.49, 1],
                velocity: 0,
              },
            ],
          },
          {
            event: {
              kind: "settled",
            },
            phase: "open",
            effects: [],
          },
        ],
      },
      {
        name: "confirm edge: never arms and never commits, even on a fling",
        geometry: {
          width: 360,
          lead: {
            rest: 100,
            edge: true,
          },
          trail: {
            rest: 140,
            edge: false,
          },
        },
        steps: [
          {
            event: {
              kind: "down",
              x: 300,
              y: 100,
            },
            phase: "undecided",
            effects: [],
          },
          {
            event: {
              kind: "move",
              x: 290,
              y: 100,
              shown: 0,
            },
            phase: "tracking",
            effects: [
              {
                kind: "claim",
              },
              {
                kind: "follow",
                to: 0,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "move",
              x: 50,
              y: 100,
              shown: 0,
            },
            phase: "tracking",
            effects: [
              {
                kind: "follow",
                to: -225,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "move",
              x: -100,
              y: 100,
              shown: -225,
            },
            phase: "tracking",
            effects: [
              {
                kind: "follow",
                to: -348.1715,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "up",
              vx: -1500,
              shown: -340,
            },
            phase: "settling",
            effects: [
              {
                kind: "settle",
                to: -140,
                spring: [0.49, 1],
                velocity: -1500,
              },
            ],
          },
        ],
      },
      {
        name: "a side with no actions only rubber-bands, and closes on release",
        geometry: {
          width: 360,
          trail: {
            rest: 140,
            edge: true,
          },
        },
        steps: [
          {
            event: {
              kind: "down",
              x: 100,
              y: 100,
            },
            phase: "undecided",
            effects: [],
          },
          {
            event: {
              kind: "move",
              x: 110,
              y: 100,
              shown: 0,
            },
            phase: "tracking",
            effects: [
              {
                kind: "claim",
              },
              {
                kind: "follow",
                to: 0,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "move",
              x: 200,
              y: 100,
              shown: 0,
            },
            phase: "tracking",
            effects: [
              {
                kind: "follow",
                to: 17.3684,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "up",
              vx: 0,
              shown: 30,
            },
            phase: "settling",
            effects: [
              {
                kind: "settle",
                to: 0,
                spring: [0.3, 0.8],
                velocity: 0,
              },
            ],
          },
        ],
      },
      {
        name: "a vertical drift is not a swipe; 20 degrees still is",
        geometry: {
          width: 360,
          lead: {
            rest: 100,
            edge: true,
          },
          trail: {
            rest: 140,
            edge: true,
          },
        },
        steps: [
          {
            event: {
              kind: "down",
              x: 300,
              y: 100,
            },
            phase: "undecided",
            effects: [],
          },
          {
            event: {
              kind: "move",
              x: 298,
              y: 125,
              shown: 0,
            },
            phase: "idle",
            effects: [],
          },
          {
            event: {
              kind: "up",
              vx: 0,
              shown: 0,
            },
            phase: "idle",
            effects: [],
          },
          {
            event: {
              kind: "down",
              x: 300,
              y: 100,
            },
            phase: "undecided",
            effects: [],
          },
          {
            event: {
              kind: "move",
              x: 260,
              y: 114,
              shown: 0,
            },
            phase: "tracking",
            effects: [
              {
                kind: "claim",
              },
              {
                kind: "follow",
                to: -15,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "move",
              x: 250,
              y: 114,
              shown: -15,
            },
            phase: "tracking",
            effects: [
              {
                kind: "follow",
                to: -25,
                spring: [0.15, 0.86],
              },
            ],
          },
        ],
      },
      {
        name: "an open row is grabbed where it is shown; a reverse fling closes it",
        geometry: {
          width: 360,
          lead: {
            rest: 100,
            edge: true,
          },
          trail: {
            rest: 140,
            edge: true,
          },
        },
        steps: [
          {
            event: {
              kind: "down",
              x: 300,
              y: 100,
            },
            phase: "undecided",
            effects: [],
          },
          {
            event: {
              kind: "move",
              x: 290,
              y: 100,
              shown: 0,
            },
            phase: "tracking",
            effects: [
              {
                kind: "claim",
              },
              {
                kind: "follow",
                to: 0,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "move",
              x: 200,
              y: 100,
              shown: 0,
            },
            phase: "tracking",
            effects: [
              {
                kind: "follow",
                to: -75,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "up",
              vx: 0,
              shown: -75,
            },
            phase: "settling",
            effects: [
              {
                kind: "settle",
                to: -140,
                spring: [0.49, 1],
                velocity: 0,
              },
            ],
          },
          {
            event: {
              kind: "settled",
            },
            phase: "open",
            effects: [],
          },
          {
            event: {
              kind: "down",
              x: 280,
              y: 100,
            },
            phase: "undecided",
            effects: [],
          },
          {
            event: {
              kind: "move",
              x: 260,
              y: 100,
              shown: -140,
            },
            phase: "tracking",
            effects: [
              {
                kind: "claim",
              },
              {
                kind: "follow",
                to: -160,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "up",
              vx: 400,
              shown: -160,
            },
            phase: "settling",
            effects: [
              {
                kind: "settle",
                to: 0,
                spring: [0.3, 0.8],
                velocity: 400,
              },
            ],
          },
        ],
      },
      {
        name: "a cancelled drag closes; a release with no drag does nothing",
        geometry: {
          width: 360,
          lead: {
            rest: 100,
            edge: true,
          },
          trail: {
            rest: 140,
            edge: true,
          },
        },
        steps: [
          {
            event: {
              kind: "down",
              x: 300,
              y: 100,
            },
            phase: "undecided",
            effects: [],
          },
          {
            event: {
              kind: "up",
              vx: 0,
              shown: 0,
            },
            phase: "idle",
            effects: [],
          },
          {
            event: {
              kind: "down",
              x: 300,
              y: 100,
            },
            phase: "undecided",
            effects: [],
          },
          {
            event: {
              kind: "move",
              x: 290,
              y: 100,
              shown: 0,
            },
            phase: "tracking",
            effects: [
              {
                kind: "claim",
              },
              {
                kind: "follow",
                to: 0,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "move",
              x: 200,
              y: 100,
              shown: 0,
            },
            phase: "tracking",
            effects: [
              {
                kind: "follow",
                to: -75,
                spring: [0.15, 0.86],
              },
            ],
          },
          {
            event: {
              kind: "cancel",
            },
            phase: "settling",
            effects: [
              {
                kind: "settle",
                to: 0,
                spring: [0.3, 0.8],
                velocity: 0,
              },
            ],
          },
        ],
      },
      {
        name: "19.9 degrees still claims the swipe",
        geometry: wide,
        steps: [
          { event: { kind: "down", x: 300, y: 100 }, phase: "undecided", effects: [] },
          {
            event: { kind: "move", x: 260, y: 114.48, shown: 0 },
            phase: "tracking",
            effects: [{ kind: "claim" }, { kind: "follow", to: -15, spring: [0.15, 0.86] }],
          },
        ],
      },
      {
        name: "20.1 degrees is vertical",
        geometry: wide,
        steps: [
          { event: { kind: "down", x: 300, y: 100 }, phase: "undecided", effects: [] },
          { event: { kind: "move", x: 260, y: 114.64, shown: 0 }, phase: "idle", effects: [] },
        ],
      },
      {
        name: "arms exactly at 62 %, keeps jumping while the row lags over 4 px, stays armed 12 px below and disarms under it",
        geometry: wide,
        steps: [
          { event: { kind: "down", x: 300, y: 100 }, phase: "undecided", effects: [] },
          {
            event: { kind: "move", x: 290, y: 100, shown: 0 },
            phase: "tracking",
            effects: [{ kind: "claim" }, { kind: "follow", to: 0, spring: [0.15, 0.86] }],
          },
          {
            event: { kind: "move", x: 27, y: 100, shown: 0 },
            phase: "armed",
            effects: [
              { kind: "haptic", haptic: "arm" },
              { kind: "follow", to: -377, spring: [0.3, 0.8] },
            ],
          },
          {
            event: { kind: "move", x: 35, y: 100, shown: -350 },
            phase: "armed",
            effects: [{ kind: "follow", to: -377, spring: [0.3, 0.8] }],
          },
          {
            event: { kind: "move", x: 37, y: 100, shown: -375 },
            phase: "armed",
            effects: [{ kind: "follow", to: -377, spring: [0.3, 0.8] }],
          },
          {
            event: { kind: "move", x: 39, y: 100, shown: -377 },
            phase: "armed",
            effects: [{ kind: "follow", to: -377, spring: [0.15, 0.86] }],
          },
          {
            event: { kind: "move", x: 39.5, y: 100, shown: -377 },
            phase: "tracking",
            effects: [
              { kind: "haptic", haptic: "arm" },
              { kind: "follow", to: -235.5, spring: [0.3, 0.8] },
            ],
          },
          {
            event: { kind: "up", vx: 0, shown: -300 },
            phase: "settling",
            effects: [{ kind: "settle", to: -140, spring: [0.49, 1], velocity: 0 }],
          },
        ],
      },
      {
        name: "a fling at 1,000 px/s after exactly 40 % travel commits",
        geometry: wide,
        steps: [
          { event: { kind: "down", x: 300, y: 100 }, phase: "undecided", effects: [] },
          {
            event: { kind: "move", x: 290, y: 100, shown: 0 },
            phase: "tracking",
            effects: [{ kind: "claim" }, { kind: "follow", to: 0, spring: [0.15, 0.86] }],
          },
          {
            event: { kind: "move", x: 140, y: 100, shown: 0 },
            phase: "tracking",
            effects: [{ kind: "follow", to: -135, spring: [0.15, 0.86] }],
          },
          {
            event: { kind: "up", vx: -1000, shown: -135 },
            phase: "committed",
            effects: [
              { kind: "haptic", haptic: "commit" },
              { kind: "commit", side: "trail" },
              { kind: "settle", to: -400, spring: [0.28, 1], velocity: -1000 },
            ],
          },
        ],
      },
      {
        name: "a fling whose finger travelled against the row's side does not commit",
        geometry: wide,
        steps: [
          { event: { kind: "down", x: 300, y: 100 }, phase: "undecided", effects: [] },
          {
            event: { kind: "move", x: 290, y: 100, shown: 0 },
            phase: "tracking",
            effects: [{ kind: "claim" }, { kind: "follow", to: 0, spring: [0.15, 0.86] }],
          },
          {
            event: { kind: "move", x: 35, y: 100, shown: 0 },
            phase: "tracking",
            effects: [{ kind: "follow", to: -240, spring: [0.15, 0.86] }],
          },
          {
            event: { kind: "up", vx: 0, shown: -240 },
            phase: "settling",
            effects: [{ kind: "settle", to: -140, spring: [0.49, 1], velocity: 0 }],
          },
          { event: { kind: "down", x: 300, y: 100 }, phase: "undecided", effects: [] },
          {
            event: { kind: "move", x: 310, y: 100, shown: -230 },
            phase: "tracking",
            effects: [{ kind: "claim" }, { kind: "follow", to: -220, spring: [0.15, 0.86] }],
          },
          {
            event: { kind: "move", x: 465, y: 100, shown: -220 },
            phase: "tracking",
            effects: [{ kind: "follow", to: -65, spring: [0.15, 0.86] }],
          },
          {
            event: { kind: "up", vx: -1200, shown: -65 },
            phase: "settling",
            effects: [{ kind: "settle", to: -140, spring: [0.49, 1], velocity: -1200 }],
          },
        ],
      },
      {
        name: "a release shown under 2 px closes",
        geometry: wide,
        steps: [
          { event: { kind: "down", x: 300, y: 100 }, phase: "undecided", effects: [] },
          {
            event: { kind: "move", x: 290, y: 100, shown: 0 },
            phase: "tracking",
            effects: [{ kind: "claim" }, { kind: "follow", to: 0, spring: [0.15, 0.86] }],
          },
          {
            event: { kind: "move", x: 273, y: 100, shown: 0 },
            phase: "tracking",
            effects: [{ kind: "follow", to: -2, spring: [0.15, 0.86] }],
          },
          {
            event: { kind: "up", vx: 0, shown: -1.9 },
            phase: "settling",
            effects: [{ kind: "settle", to: 0, spring: [0.3, 0.8], velocity: 0 }],
          },
        ],
      },
      {
        name: "a release shown at 2 px opens",
        geometry: wide,
        steps: [
          { event: { kind: "down", x: 300, y: 100 }, phase: "undecided", effects: [] },
          {
            event: { kind: "move", x: 290, y: 100, shown: 0 },
            phase: "tracking",
            effects: [{ kind: "claim" }, { kind: "follow", to: 0, spring: [0.15, 0.86] }],
          },
          {
            event: { kind: "move", x: 273, y: 100, shown: 0 },
            phase: "tracking",
            effects: [{ kind: "follow", to: -2, spring: [0.15, 0.86] }],
          },
          {
            event: { kind: "up", vx: 0, shown: -2 },
            phase: "settling",
            effects: [{ kind: "settle", to: -140, spring: [0.49, 1], velocity: 0 }],
          },
        ],
      },
      {
        name: "a reverse release at exactly 300 px/s still opens",
        geometry: wide,
        steps: [
          { event: { kind: "down", x: 300, y: 100 }, phase: "undecided", effects: [] },
          {
            event: { kind: "move", x: 290, y: 100, shown: 0 },
            phase: "tracking",
            effects: [{ kind: "claim" }, { kind: "follow", to: 0, spring: [0.15, 0.86] }],
          },
          {
            event: { kind: "move", x: 175, y: 100, shown: 0 },
            phase: "tracking",
            effects: [{ kind: "follow", to: -100, spring: [0.15, 0.86] }],
          },
          {
            event: { kind: "up", vx: 300, shown: -100 },
            phase: "settling",
            effects: [{ kind: "settle", to: -140, spring: [0.49, 1], velocity: 300 }],
          },
        ],
      },
      {
        name: "before the row is measured (width 0) a slow drag never arms",
        geometry: unmeasured,
        steps: [
          { event: { kind: "down", x: 300, y: 100 }, phase: "undecided", effects: [] },
          {
            event: { kind: "move", x: 270, y: 100, shown: 0 },
            phase: "tracking",
            effects: [{ kind: "claim" }, { kind: "follow", to: -5, spring: [0.15, 0.86] }],
          },
          {
            event: { kind: "up", vx: 0, shown: -5 },
            phase: "settling",
            effects: [{ kind: "settle", to: -140, spring: [0.49, 1], velocity: 0 }],
          },
        ],
      },
      {
        name: "before the row is measured (width 0) a fast fling never commits",
        geometry: unmeasured,
        steps: [
          { event: { kind: "down", x: 300, y: 100 }, phase: "undecided", effects: [] },
          {
            event: { kind: "move", x: 200, y: 100, shown: 0 },
            phase: "tracking",
            effects: [{ kind: "claim" }, { kind: "follow", to: -75, spring: [0.15, 0.86] }],
          },
          {
            event: { kind: "up", vx: -1500, shown: -75 },
            phase: "settling",
            effects: [{ kind: "settle", to: -140, spring: [0.49, 1], velocity: -1500 }],
          },
        ],
      },
    ],
  },
];
