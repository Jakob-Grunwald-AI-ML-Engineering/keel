import { InvariantError } from "@keel-kit/result/invariant";
import { describe, expect, it } from "vitest";
import {
  KERNEL,
  KERNEL_FIXTURES,
  type KernelFunctionName,
  kernelCoverage,
} from "../src/fixtures.ts";
import {
  calibration,
  createVelocityTracker,
  detentOnRelease,
  morphBox,
  morphPlan,
  pressFrame,
  runSpring,
  type SpringState,
  SWIPE_IDLE,
  sheetSettleSpring,
  stepSpring,
  swipeStep,
} from "../src/index.ts";
import { fakeScheduler } from "../src/testing/frame-scheduler.ts";
import { recordingHaptics } from "../src/testing/haptics.ts";

describe("calibration", () => {
  it("keeps the binding thresholds", () => {
    expect(calibration.SWIPE_ARM).toBe(0.62);
    expect(calibration.GESTURE_SLOP).toBe(10);
    expect(calibration.SWIPE_FLING_V).toBe(1000);
    expect(calibration.SHEET_FLING_V).toBe(800);
    expect(calibration.LONG_PRESS_MS).toBe(370);
    expect(calibration.LONG_PRESS_CLICK_EAT_MS).toBe(450);
    expect(calibration.JUST_DRAGGED_MS).toBe(60);
    expect(calibration.WHEEL_SETTLE_MS).toBe(140);
    expect(calibration.PEEK_SHEET_FRAC).toBe(1 / 3);
  });

  it("labels every number measured or tuned", () => {
    const numbers = Object.entries(calibration)
      .filter(([, v]) => typeof v === "number")
      .map(([k]) => k)
      .toSorted();
    expect(Object.keys(calibration.BASIS).toSorted()).toEqual(numbers);
    expect(Object.keys(calibration.SPRING_BASIS).toSorted()).toEqual(
      Object.keys(calibration.SPRINGS).toSorted(),
    );
    const labels = new Set(["BASIS", "SPRING_BASIS", "TABLE_BASIS", "SPRINGS", "MORPH_KINDS"]);
    const tables = Object.entries(calibration)
      .filter(([k, v]) => typeof v === "object" && !labels.has(k))
      .map(([k]) => k)
      .toSorted();
    expect(Object.keys(calibration.TABLE_BASIS).toSorted()).toEqual(tables);
  });

  it("tunes every morph kind's open and close separately", () => {
    for (const kind of calibration.MORPH_KINDS) {
      expect(calibration.MORPHS[kind].open).not.toEqual(calibration.MORPHS[kind].close);
    }
  });
});

describe("golden fixtures", () => {
  it("are plain JSON data", () => {
    expect(JSON.parse(JSON.stringify(KERNEL_FIXTURES))).toEqual(KERNEL_FIXTURES);
  });

  it("cover the kernel exactly", () => {
    expect(kernelCoverage(KERNEL, KERNEL_FIXTURES)).toEqual([]);
  });

  it("catch a function without a fixture and a fixture without a function (planted)", () => {
    expect(kernelCoverage({ ...KERNEL, extra: () => 0 }, KERNEL_FIXTURES)).toEqual([
      'function "extra" has no fixture',
    ]);
    const { morphPlan: _dropped, ...partial } = KERNEL;
    expect(kernelCoverage(partial, KERNEL_FIXTURES)).toEqual([
      'fixture "morphPlan" names no function of the subject',
    ]);
    const twice = [...KERNEL_FIXTURES, { fn: "rubberBand" as KernelFunctionName, cases: [] }];
    expect(kernelCoverage(KERNEL, twice)).toEqual([
      'function "rubberBand" has more than one fixture',
      'fixture "rubberBand" has no cases',
    ]);
  });
});

/** Frame timestamps of a callback that asks again on every frame. */
const firing = (scheduler: ReturnType<typeof fakeScheduler>): number[] => {
  const fired: number[] = [];
  const again = (t: number): void => {
    fired.push(t);
    scheduler.request(again);
  };
  scheduler.request(again);
  return fired;
};

describe("fakeScheduler", () => {
  it("carries time shorter than a frame over to the next advance", () => {
    const scheduler = fakeScheduler({ now: 1000 });
    const fired = firing(scheduler);
    for (let i = 0; i < 10; i += 1) scheduler.advance(8);
    expect(fired).toEqual([1016, 1032, 1048, 1064, 1080]);
    expect(scheduler.now()).toBe(1080);
  });

  it("keeps frames on their grid across uneven steps", () => {
    const scheduler = fakeScheduler();
    const fired = firing(scheduler);
    for (let i = 0; i < 10; i += 1) scheduler.advance(10);
    expect(fired).toEqual([16, 32, 48, 64, 80, 96]);
  });

  it("times a changed frame length from the last frame", () => {
    const scheduler = fakeScheduler();
    const fired = firing(scheduler);
    scheduler.advance(20);
    scheduler.advance(20, 8);
    expect(fired).toEqual([16, 24, 32, 40]);
    scheduler.advance(100, 50);
    expect(fired.slice(4)).toEqual([90, 140]);
  });
});

describe("springs", () => {
  it("two half steps equal one: any frame time is stable", () => {
    const s: SpringState = { x: 0, v: 300 };
    for (const p of [
      [0.3, 0.8],
      [0.28, 1],
      [0.3, 1.4],
    ] as const) {
      const once = stepSpring(s, 100, p, 32);
      const twice = stepSpring(stepSpring(s, 100, p, 16), 100, p, 16);
      expect(twice.x).toBeCloseTo(once.x, 9);
      expect(twice.v).toBeCloseTo(once.v, 9);
    }
  });

  it("runSpring drives the value to rest on the scheduler's frames and calls onRest once", () => {
    const scheduler = fakeScheduler();
    const seen: number[] = [];
    const runner = runSpring(scheduler, (x) => seen.push(x), 0);
    let rested = 0;
    runner.to(100, calibration.SPRINGS.rowOpen, { onRest: () => (rested += 1) });
    expect(seen).toEqual([]);
    expect(runner.running).toBe(true);
    scheduler.advance(2000);
    expect(runner.running).toBe(false);
    expect(seen.at(-1)).toBe(100);
    expect(runner.value).toBe(100);
    expect(rested).toBe(1);
    expect(seen.every((x, i) => i === 0 || x >= (seen[i - 1] ?? 0))).toBe(true);
  });

  it("runSpring keeps its velocity across a retarget, and stop cancels the next frame", () => {
    const scheduler = fakeScheduler();
    let applies = 0;
    const runner = runSpring(scheduler, () => (applies += 1), 0);
    runner.to(100, calibration.SPRINGS.rowClose);
    scheduler.advance(48);
    const v = runner.velocity;
    expect(v).toBeGreaterThan(0);
    runner.to(0, calibration.SPRINGS.rowClose, { onRest: () => (applies += 100) });
    expect(runner.velocity).toBe(v);
    runner.stop();
    expect(runner.running).toBe(false);
    const before = applies;
    const at = runner.value;
    scheduler.advance(500);
    expect(applies).toBe(before);
    expect(runner.value).toBe(at);
  });

  it("runSpring keeps one frame chain when apply retargets, stops or settles into a new target", () => {
    const scheduler = fakeScheduler();
    const frames: number[] = [];
    let retarget = true;
    const runner = runSpring(
      scheduler,
      () => {
        frames.push(scheduler.now());
        if (retarget) runner.to(100, calibration.SPRINGS.rowOpen);
      },
      0,
    );
    runner.to(100, calibration.SPRINGS.rowOpen);
    scheduler.advance(64);
    expect(frames).toEqual([16, 32, 48, 64]);
    retarget = false;
    runner.stop();
    scheduler.advance(64);
    expect(frames).toHaveLength(4);

    let stops = 0;
    const stopper = runSpring(
      scheduler,
      () => {
        stops += 1;
        stopper.stop();
      },
      0,
    );
    stopper.to(100, calibration.SPRINGS.rowOpen);
    scheduler.advance(16);
    expect(stopper.running).toBe(false);
    scheduler.advance(64);
    expect(stops).toBe(1);

    const rested: number[] = [];
    let chained = false;
    const chain = runSpring(
      scheduler,
      (x) => {
        if (x === 1 && !chained) {
          chained = true;
          chain.to(2, calibration.SPRINGS.rowOpen, { onRest: () => rested.push(chain.value) });
        }
      },
      0,
    );
    chain.to(1, calibration.SPRINGS.rowOpen, { onRest: () => rested.push(chain.value) });
    scheduler.advance(4000);
    expect(rested).toEqual([1, 2]);
  });
});

const at = (ms: number): number => pressFrame("row", { w: 360, h: 72 }, ms).highlight;

describe("gestures", () => {
  it("a tracker reads the same speed for the sheet as for the row", () => {
    const t = createVelocityTracker();
    for (let i = 0; i <= 5; i += 1) t.add(0, i * 16, i * 16);
    expect(t.velocity(80).y).toBe(1000);
    expect(
      detentOnRelease({
        position: 420,
        velocity: -t.velocity(80).y,
        detents: [72, 437],
        dismissAt: 874,
        dismissible: true,
      }),
    ).toEqual({ to: 72 });
  });

  it("a swipe's haptic effects play through the Haptics seam", () => {
    const haptics = recordingHaptics();
    const g = { width: 360, trail: { rest: 140, edge: true } } as const;
    let s = SWIPE_IDLE;
    for (const e of [
      { kind: "down", x: 300, y: 0 },
      { kind: "move", x: 290, y: 0, shown: 0 },
      { kind: "move", x: 50, y: 0, shown: 0 },
      { kind: "up", vx: 0, shown: -337 },
    ] as const) {
      const r = swipeStep(s, e, g);
      for (const fx of r.effects) if (fx.kind === "haptic") haptics.play(fx.haptic);
      s = r.state;
    }
    expect(haptics.played).toEqual(["arm", "commit"]);
    expect(s.phase).toBe("committed");
  });

  it("a press highlight never flashes on, and deepens only after the long press", () => {
    expect(at(0)).toBe(0);
    expect(at(16)).toBeLessThan(at(100));
    expect(at(calibration.LONG_PRESS_MS)).toBeLessThanOrEqual(calibration.PRESS.row.highlight);
    expect(at(calibration.LONG_PRESS_MS + 300)).toBeGreaterThan(calibration.PRESS.row.highlight);
  });

  it("an unknown kind from an untyped caller throws InvariantError naming it", () => {
    const rect = { x: 0, y: 0, w: 10, h: 10 };
    expect(() => {
      Reflect.apply(morphPlan, undefined, [rect, rect, "open", "nope"]);
    }).toThrow(InvariantError);
    expect(() => {
      Reflect.apply(morphPlan, undefined, [rect, rect, "open", "nope"]);
    }).toThrow(/unknown morph kind "nope"/);
    expect(() => {
      Reflect.apply(morphPlan, undefined, [rect, rect, "sideways"]);
    }).toThrow(/unknown morph direction "sideways"/);
    expect(() => {
      Reflect.apply(pressFrame, undefined, ["nope", { w: 1, h: 1 }, 0]);
    }).toThrow(/unknown press kind "nope"/);
  });

  it("a morph's box starts on the source and lands on the surface", () => {
    const from = { x: 300, y: 40, w: 44, h: 44, r: 22 };
    const to = { x: 160, y: 90, w: 220, h: 300, r: 26 };
    const plan = morphPlan(from, to, "open");
    expect(morphBox(plan, plan.start)).toEqual(from);
    expect(morphBox(plan, plan.end)).toEqual(to);
    expect(morphPlan(to, from, "close").tuning).toBe(calibration.MORPHS.menu.close);
  });
});

describe("untyped and non-finite input", () => {
  const g = { width: 390, trail: { rest: 118, edge: true } } as const;
  const tracking = (): typeof SWIPE_IDLE => {
    let s = swipeStep(SWIPE_IDLE, { kind: "down", x: 200, y: 10 }, g).state;
    s = swipeStep(s, { kind: "move", x: 150, y: 10, shown: 0 }, g).state;
    expect(s.phase).toBe("tracking");
    return s;
  };

  it("swipeStep throws InvariantError naming an unknown event kind", () => {
    for (const kind of ["tap", "pointerdown"]) {
      const step = (): unknown =>
        Reflect.apply(swipeStep, undefined, [SWIPE_IDLE, { kind, x: 1, y: 1 }, g]);
      expect(step).toThrow(InvariantError);
      expect(step).toThrow(new RegExp(`unknown swipe event kind "${kind}"`));
    }
  });

  it("swipeStep throws InvariantError on a non-finite coordinate, offset or velocity", () => {
    const s = tracking();
    expect(() => swipeStep(SWIPE_IDLE, { kind: "down", x: Number.NaN, y: 0 }, g)).toThrow(
      /swipe down x must be a finite number/,
    );
    expect(() => swipeStep(s, { kind: "move", x: Number.NaN, y: 0, shown: 0 }, g)).toThrow(
      InvariantError,
    );
    expect(() => swipeStep(s, { kind: "move", x: Number.NaN, y: 0, shown: 0 }, g)).toThrow(
      /swipe move x must be a finite number, got NaN/,
    );
    expect(() => swipeStep(s, { kind: "move", x: 100, y: 10, shown: Number.NaN }, g)).toThrow(
      /swipe move shown/,
    );
    expect(() => swipeStep(s, { kind: "up", vx: Number.NaN, shown: -30 }, g)).toThrow(
      /swipe up vx/,
    );
  });

  it("sheetSettleSpring throws InvariantError on an unknown or non-finite target", () => {
    expect(() => {
      Reflect.apply(sheetSettleSpring, undefined, [100, "away"]);
    }).toThrow(/unknown sheet settle target "away"/);
    expect(() => {
      Reflect.apply(sheetSettleSpring, undefined, [100, undefined]);
    }).toThrow(InvariantError);
    expect(() => {
      Reflect.apply(sheetSettleSpring, undefined, [100, undefined]);
    }).toThrow(/unknown sheet settle target undefined/);
    expect(() => sheetSettleSpring(100, Number.NaN)).toThrow(InvariantError);
    expect(() => sheetSettleSpring(100, Number.NaN)).toThrow(
      /sheet settle target must be a finite number, got NaN/,
    );
    expect(() => sheetSettleSpring(Number.NaN, 100)).toThrow(InvariantError);
    expect(() => sheetSettleSpring(Number.NaN, 100)).toThrow(
      /sheet settle from must be a finite number, got NaN/,
    );
    expect(sheetSettleSpring(100, 40)).toBe(calibration.SPRINGS.sheetUp);
  });

  it("the velocity tracker and the spring runner refuse a non-finite value", () => {
    const t = createVelocityTracker();
    expect(() => t.add(Number.NaN, 0, 0)).toThrow(InvariantError);
    expect(() => t.add(Number.NaN, 0, 0)).toThrow(/velocity sample x/);
    expect(() => t.add(0, 0, Number.POSITIVE_INFINITY)).toThrow(/velocity sample t/);
    const runner = runSpring(fakeScheduler(), () => undefined, 0);
    expect(() => runner.to(Number.NaN, calibration.SPRINGS.rowOpen)).toThrow(/spring target/);
    expect(() => runner.to(1, calibration.SPRINGS.rowOpen, { velocity: Number.NaN })).toThrow(
      /spring velocity/,
    );
    expect(() => runner.jump(Number.NaN)).toThrow(/spring jump/);
    expect(() => runSpring(fakeScheduler(), () => undefined, Number.NaN)).toThrow(/spring x0/);
    expect(() => runner.to(100, [Number.NaN, 1])).toThrow(/spring response/);
    expect(() => runner.to(100, [0.3, Number.POSITIVE_INFINITY])).toThrow(/spring damping/);
    expect(() => runner.to(100, [0, 1])).toThrow(InvariantError);
    expect(() => runner.to(100, [0, 1])).toThrow(/spring response must be greater than 0/);
    expect(() => runner.to(100, [0.3, -1])).toThrow(InvariantError);
    expect(() => runner.to(100, [0.3, -1])).toThrow(/spring damping must not be negative/);
    const rowOpen = calibration.SPRINGS.rowOpen;
    expect(() => runner.to(100, rowOpen, { eps: Number.NaN })).toThrow(/spring eps/);
    expect(() => runner.to(100, rowOpen, { eps: 0 })).toThrow(InvariantError);
    expect(() => runner.to(100, rowOpen, { eps: 0 })).toThrow(/spring eps must be greater than 0/);
    expect(runner.target).toBe(0);
    expect(runner.running).toBe(false);
  });

  it("names a non-number's type when it refuses it as a number", () => {
    const t = createVelocityTracker();
    // An untyped caller passing a numeric string.
    expect(() =>
      Reflect.apply(swipeStep, undefined, [
        tracking(),
        { kind: "move", x: "100", y: 0, shown: 0 },
        g,
      ]),
    ).toThrow('swipe move x must be a finite number, got "100"');
    expect(() => Reflect.apply(sheetSettleSpring, undefined, ["100", "dismiss"])).toThrow(
      'got "100"',
    );
    expect(() => t.add(Number.NaN, 0, 0)).toThrow("got NaN");
  });
});
