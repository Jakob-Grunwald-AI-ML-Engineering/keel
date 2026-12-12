// Gesture physics: the platform rubber band, fling projection and finger velocity. Pure: the caller
// stamps every velocity sample and names "now"; the kernel reads no clock.

import {
  DECELERATION_TAU,
  RUBBER_STIFFNESS,
  VELOCITY_MAX_SAMPLES,
  VELOCITY_REST_MS,
  VELOCITY_WINDOW_MS,
} from "./calibration.ts";
import { finite } from "./closed.ts";
import { round4 } from "./round.ts";

/**
 * The rubber band, sign-preserving: (1 − 1 / (|x|·k / d + 1)) · d. The farther past the edge, the
 * less each px of finger moves; it never reaches the dimension. A non-positive dimension gives 0.
 */
export function rubberBand(
  overshoot: number,
  dimension: number,
  stiffness: number = RUBBER_STIFFNESS,
): number {
  if (dimension <= 0 || overshoot === 0) return 0;
  const a = Math.abs(overshoot);
  return round4(Math.sign(overshoot) * (1 - 1 / ((a * stiffness) / dimension + 1)) * dimension);
}

/** Where a fling released at position with velocity (px/s) comes to rest: position + v · τ. */
export function projectRest(
  position: number,
  velocity: number,
  tau: number = DECELERATION_TAU,
): number {
  return round4(position + velocity * tau);
}

/** px/s on each axis. */
export interface Velocity {
  readonly x: number;
  readonly y: number;
}

/** A sample buffer that fits the finger's velocity. */
export interface VelocityTracker {
  /**
   * Adds the pointer's position (px) at time t (ms, any monotonic clock, such as the event's
   * timeStamp). A non-finite x, y or t throws InvariantError.
   */
  add(x: number, y: number, t: number): void;
  /** Forgets every sample; call it on pointer down. */
  reset(): void;
  /**
   * The velocity at time t (ms, same clock), in px/s on each axis: least squares over the window
   * before the last sample; 0 with fewer than two samples or once the finger rested 80 ms before t.
   */
  velocity(t: number): Velocity;
}

interface Sample {
  readonly t: number;
  readonly x: number;
  readonly y: number;
}

function fit(samples: readonly Sample[], now: number, windowMs: number): Velocity {
  const last = samples.at(-1);
  if (samples.length < 2 || last === undefined) return { x: 0, y: 0 };
  if (now - last.t > VELOCITY_REST_MS) return { x: 0, y: 0 };
  let pts = samples.filter((p) => last.t - p.t <= windowMs);
  if (pts.length < 2) pts = samples.slice(-2);
  const n = pts.length;
  let mt = 0;
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mt += p.t;
    mx += p.x;
    my += p.y;
  }
  mt /= n;
  mx /= n;
  my /= n;
  let stt = 0;
  let stx = 0;
  let sty = 0;
  for (const p of pts) {
    const dt = p.t - mt;
    stt += dt * dt;
    stx += dt * (p.x - mx);
    sty += dt * (p.y - my);
  }
  return stt > 0
    ? { x: round4((stx / stt) * 1000), y: round4((sty / stt) * 1000) }
    : { x: 0, y: 0 };
}

/**
 * One estimator for every gesture, so a release carries the same speed everywhere. Keeps the newest
 * VELOCITY_MAX_SAMPLES samples.
 */
export function createVelocityTracker(windowMs: number = VELOCITY_WINDOW_MS): VelocityTracker {
  let samples: Sample[] = [];
  return {
    add(x, y, t) {
      samples.push({
        t: finite(t, "velocity sample t"),
        x: finite(x, "velocity sample x"),
        y: finite(y, "velocity sample y"),
      });
      if (samples.length > VELOCITY_MAX_SAMPLES) samples.shift();
    },
    reset() {
      samples = [];
    },
    velocity: (t) => fit(samples, t, windowMs),
  };
}
