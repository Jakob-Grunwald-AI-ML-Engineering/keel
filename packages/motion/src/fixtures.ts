// Golden traces of the kernel and the contract that replays them. Every implementation of the
// kernel (this one, or a port such as a worklet copy on native) passes the same traces. Coverage
// runs both ways: a fixture naming a function the subject lacks fails, and so does a function
// with no fixture.

import { type Contract, type ContractCase, defineContract } from "@keel-kit/contract-kit";
import { detentOnRelease, peekPresentation, sheetDrag, sheetSettleSpring } from "./detents.ts";
import { DETENT_FIXTURES } from "./fixtures/detents.ts";
import { LENS_FIXTURES } from "./fixtures/lens.ts";
import { MORPH_FIXTURES } from "./fixtures/morph.ts";
import { PHYSICS_FIXTURES } from "./fixtures/physics.ts";
import { PRESS_FIXTURES } from "./fixtures/press.ts";
import { SHEET_FRAME_FIXTURES } from "./fixtures/sheet-frame.ts";
import { SPRING_FIXTURES } from "./fixtures/spring.ts";
import { SWIPE_FIXTURES } from "./fixtures/swipe.ts";
import { SWIPE_ACTION_FIXTURES } from "./fixtures/swipe-actions.ts";
import { chipSelectFrame, segmentFrame, switchStretch } from "./lens.ts";
import { morphBox, morphPlan, retargetAnchor } from "./morph.ts";
import { contentPaint, morphHandoffOpacity, stretchMatrix, stretchTarget } from "./morph-paint.ts";
import { createVelocityTracker, projectRest, rubberBand, type Velocity } from "./physics.ts";
import { bloomReach, pressFrame } from "./press.ts";
import { round4 } from "./round.ts";
import { detentFrame, detentTop, floatGap, largeTop, mediumTop, scrimFor } from "./sheet-frame.ts";
import { isSettled, springEasing, stepSpring } from "./spring.ts";
import {
  SWIPE_IDLE,
  type SwipeEffect,
  type SwipeEvent,
  type SwipeGeometry,
  type SwipePhase,
  swipeStep,
} from "./swipe.ts";
import {
  swipeActionLayout,
  swipeActionSize,
  swipeBlockLayout,
  swipeBlockRest,
  swipeRest,
} from "./swipe-actions.ts";

/** The kernel's pure functions, root and `./layout`: the subject of kernelContract. */
export interface KernelFunctions {
  readonly stepSpring: typeof stepSpring;
  readonly isSettled: typeof isSettled;
  readonly springEasing: typeof springEasing;
  readonly rubberBand: typeof rubberBand;
  readonly projectRest: typeof projectRest;
  readonly createVelocityTracker: typeof createVelocityTracker;
  readonly detentOnRelease: typeof detentOnRelease;
  readonly sheetDrag: typeof sheetDrag;
  readonly swipeStep: typeof swipeStep;
  readonly pressFrame: typeof pressFrame;
  readonly morphPlan: typeof morphPlan;
  readonly sheetSettleSpring: typeof sheetSettleSpring;
  readonly peekPresentation: typeof peekPresentation;
  readonly bloomReach: typeof bloomReach;
  readonly morphBox: typeof morphBox;
  readonly retargetAnchor: typeof retargetAnchor;
  readonly floatGap: typeof floatGap;
  readonly largeTop: typeof largeTop;
  readonly mediumTop: typeof mediumTop;
  readonly detentTop: typeof detentTop;
  readonly detentFrame: typeof detentFrame;
  readonly scrimFor: typeof scrimFor;
  readonly swipeActionSize: typeof swipeActionSize;
  readonly swipeRest: typeof swipeRest;
  readonly swipeActionLayout: typeof swipeActionLayout;
  readonly swipeBlockRest: typeof swipeBlockRest;
  readonly swipeBlockLayout: typeof swipeBlockLayout;
  readonly stretchTarget: typeof stretchTarget;
  readonly stretchMatrix: typeof stretchMatrix;
  readonly contentPaint: typeof contentPaint;
  readonly morphHandoffOpacity: typeof morphHandoffOpacity;
  readonly segmentFrame: typeof segmentFrame;
  readonly switchStretch: typeof switchStretch;
  readonly chipSelectFrame: typeof chipSelectFrame;
}

export type KernelFunctionName = keyof KernelFunctions;

/** This package's kernel, as a contract subject. */
export const KERNEL: KernelFunctions = {
  stepSpring,
  isSettled,
  springEasing,
  rubberBand,
  projectRest,
  createVelocityTracker,
  detentOnRelease,
  sheetDrag,
  swipeStep,
  pressFrame,
  morphPlan,
  sheetSettleSpring,
  peekPresentation,
  bloomReach,
  morphBox,
  retargetAnchor,
  floatGap,
  largeTop,
  mediumTop,
  detentTop,
  detentFrame,
  scrimFor,
  swipeActionSize,
  swipeRest,
  swipeActionLayout,
  swipeBlockRest,
  swipeBlockLayout,
  stretchTarget,
  stretchMatrix,
  contentPaint,
  morphHandoffOpacity,
  segmentFrame,
  switchStretch,
  chipSelectFrame,
};

/** One call: its arguments and the result, compared to 4 decimals. */
export interface CallCase<F extends (...args: never[]) => unknown> {
  readonly name: string;
  readonly args: Parameters<F>;
  readonly expected: ReturnType<F>;
}

/** Samples [t ms, x, y] fed to a fresh tracker, then its velocity at `at`. */
export interface VelocityCase {
  readonly name: string;
  readonly windowMs?: number;
  readonly samples: readonly (readonly [t: number, x: number, y: number])[];
  readonly at: number;
  readonly expected: Velocity;
}

/** A gesture from SWIPE_IDLE: each event with the phase and effects it must produce. */
export interface SwipeTrace {
  readonly name: string;
  readonly geometry: SwipeGeometry;
  readonly steps: readonly {
    readonly event: SwipeEvent;
    readonly phase: SwipePhase;
    readonly effects: readonly SwipeEffect[];
  }[];
}

type CaseOf<K extends KernelFunctionName> = K extends "createVelocityTracker"
  ? VelocityCase
  : K extends "swipeStep"
    ? SwipeTrace
    : CallCase<KernelFunctions[K]>;

/** All traces of one function. */
export type KernelFixture = {
  [K in KernelFunctionName]: { readonly fn: K; readonly cases: readonly CaseOf<K>[] };
}[KernelFunctionName];

export const KERNEL_FIXTURES: readonly KernelFixture[] = [
  ...SPRING_FIXTURES,
  ...PHYSICS_FIXTURES,
  ...DETENT_FIXTURES,
  ...SWIPE_FIXTURES,
  ...PRESS_FIXTURES,
  ...MORPH_FIXTURES,
  ...SHEET_FRAME_FIXTURES,
  ...SWIPE_ACTION_FIXTURES,
  ...LENS_FIXTURES,
];

/** Every number rounded to 4 decimals, so ports agree below a ten-thousandth. */
export function roundDeep(value: unknown): unknown {
  if (typeof value === "number") return round4(value);
  if (Array.isArray(value)) return value.map(roundDeep);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, roundDeep(v)]));
  }
  return value;
}

/**
 * Problems with the coverage of a subject by fixtures, empty when complete: a fixture whose
 * function the subject lacks, a function of the subject without a fixture, a function with two
 * fixtures, a fixture without cases.
 */
export function kernelCoverage(
  subject: object,
  fixtures: readonly { readonly fn: string; readonly cases: readonly unknown[] }[],
): string[] {
  const problems: string[] = [];
  const functions = new Set(
    Object.entries(subject)
      .filter(([, v]) => typeof v === "function")
      .map(([k]) => k),
  );
  const seen = new Set<string>();
  for (const f of fixtures) {
    if (!functions.has(f.fn)) problems.push(`fixture "${f.fn}" names no function of the subject`);
    if (seen.has(f.fn)) problems.push(`function "${f.fn}" has more than one fixture`);
    if (f.cases.length === 0) problems.push(`fixture "${f.fn}" has no cases`);
    seen.add(f.fn);
  }
  for (const fn of functions) {
    if (!seen.has(fn)) problems.push(`function "${fn}" has no fixture`);
  }
  return problems;
}

type Equal = (actual: unknown, expected: unknown, label?: string) => void;

function call<F extends (...args: never[]) => unknown>(fn: F, c: CallCase<F>, equal: Equal): void {
  equal(roundDeep(fn(...c.args)), roundDeep(c.expected), c.name);
}

function replayVelocity(make: typeof createVelocityTracker, c: VelocityCase, equal: Equal): void {
  const tracker = c.windowMs === undefined ? make() : make(c.windowMs);
  for (const [t, x, y] of c.samples) tracker.add(x, y, t);
  equal(roundDeep(tracker.velocity(c.at)), roundDeep(c.expected), c.name);
}

function replaySwipe(step: typeof swipeStep, c: SwipeTrace, equal: Equal): void {
  let state = SWIPE_IDLE;
  c.steps.forEach((s, i) => {
    const next = step(state, s.event, c.geometry);
    const label = `${c.name}, step ${i + 1} (${s.event.kind})`;
    equal(next.state.phase, s.phase, `${label}: phase`);
    equal(roundDeep(next.effects), roundDeep(s.effects), `${label}: effects`);
    state = next.state;
  });
}

function casesOf(f: KernelFixture): ContractCase<KernelFunctions>[] {
  const named = (name: string, run: (k: KernelFunctions, equal: Equal) => void) => ({
    name: `${f.fn}: ${name}`,
    run: (k: KernelFunctions, ctx: { equal: Equal }) => run(k, ctx.equal),
  });
  switch (f.fn) {
    case "createVelocityTracker":
      return f.cases.map((c) => named(c.name, (k, eq) => replayVelocity(k[f.fn], c, eq)));
    case "swipeStep":
      return f.cases.map((c) => named(c.name, (k, eq) => replaySwipe(k[f.fn], c, eq)));
    case "stepSpring":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "isSettled":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "springEasing":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "rubberBand":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "projectRest":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "detentOnRelease":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "sheetDrag":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "pressFrame":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "morphPlan":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "sheetSettleSpring":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "peekPresentation":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "bloomReach":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "morphBox":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "retargetAnchor":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "floatGap":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "largeTop":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "mediumTop":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "detentTop":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "detentFrame":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "scrimFor":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "swipeActionSize":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "swipeRest":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "swipeActionLayout":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "swipeBlockRest":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "swipeBlockLayout":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "stretchTarget":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "stretchMatrix":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "contentPaint":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "morphHandoffOpacity":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "segmentFrame":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "switchStretch":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    case "chipSelectFrame":
      return f.cases.map((c) => named(c.name, (k, eq) => call(k[f.fn], c, eq)));
    default: {
      const unknown: never = f;
      return unknown;
    }
  }
}

/** Replays every golden trace against a kernel, and checks coverage both ways. */
export const kernelContract: Contract<KernelFunctions> = defineContract<KernelFunctions>(
  "motion kernel",
  [
    {
      name: "every function has a fixture and every fixture a function",
      run(k, ctx) {
        ctx.equal(kernelCoverage(k, KERNEL_FIXTURES), [], "coverage problems");
      },
    },
    ...KERNEL_FIXTURES.flatMap(casesOf),
  ],
);
