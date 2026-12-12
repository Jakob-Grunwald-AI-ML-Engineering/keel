// Springs as stated by response and damping: ω₀ = 2π / response, ζ = damping. The step is the
// exact solution of the damped oscillator, so any frame time is stable and two half steps equal
// one whole step.

import { round4 } from "./round.ts";

/** A spring: response in seconds, damping as a fraction of critical. */
export type SpringParams = readonly [response: number, damping: number];

/** A value and its velocity (units per second). */
export interface SpringState {
  readonly x: number;
  readonly v: number;
}

/** Advances a displacement and its velocity by dt seconds, toward 0. */
function stepDisplacement(x: number, v: number, dt: number, p: SpringParams): SpringState {
  const [response, zeta] = p;
  const w = (2 * Math.PI) / response;
  if (zeta < 0.9999) {
    const wd = w * Math.sqrt(1 - zeta * zeta);
    const e = Math.exp(-zeta * w * dt);
    const c = Math.cos(wd * dt);
    const s = Math.sin(wd * dt);
    return {
      x: e * (x * c + ((v + zeta * w * x) / wd) * s),
      v: e * (v * c - ((w * w * x + zeta * w * v) / wd) * s),
    };
  }
  if (zeta <= 1.0001) {
    const e = Math.exp(-w * dt);
    const b = v + w * x;
    return { x: e * (x + b * dt), v: e * (v - w * b * dt) };
  }
  const q = Math.sqrt(zeta * zeta - 1);
  const r1 = -w * (zeta - q);
  const r2 = -w * (zeta + q);
  const c1 = (v - r2 * x) / (r1 - r2);
  const c2 = x - c1;
  const a = Math.exp(r1 * dt);
  const d = Math.exp(r2 * dt);
  return { x: c1 * a + c2 * d, v: c1 * r1 * a + c2 * r2 * d };
}

/** Advances a spring toward target by dtMs. Exact for under-, critically and over-damped springs. */
export function stepSpring(
  s: SpringState,
  target: number,
  p: SpringParams,
  dtMs: number,
): SpringState {
  const next = stepDisplacement(s.x - target, s.v, Math.max(0, dtMs) / 1000, p);
  return { x: target + next.x, v: next.v };
}

/** The default rest tolerance, in the spring's own units. */
export const SETTLE_EPS = 0.01;

/** At rest: within eps of the target and slower than 100 · eps per second. */
export function isSettled(s: SpringState, target: number, eps: number = SETTLE_EPS): boolean {
  return Math.abs(s.x - target) <= eps && Math.abs(s.v) <= eps * 100;
}

/**
 * The spring from 0 to 1 as a CSS `linear()` easing with samples + 1 stops, over the time it takes
 * to settle within 0.2 % (at least 100 ms).
 */
export function springEasing(
  p: SpringParams,
  samples = 40,
): { readonly easing: string; readonly durationMs: number } {
  const n = Math.max(1, Math.round(samples));
  let settle = 0;
  let s: SpringState = { x: -1, v: 0 };
  for (let t = 0; t < 4; t += 0.002) {
    s = stepDisplacement(s.x, s.v, 0.002, p);
    if (Math.abs(s.x) > 0.002) settle = t;
  }
  const total = Math.max(settle, 0.1);
  const stops: number[] = [];
  for (let i = 0; i <= n; i++) {
    stops.push(i === n ? 1 : round4(1 + stepDisplacement(-1, 0, (total * i) / n, p).x));
  }
  return { easing: `linear(${stops.join(",")})`, durationMs: Math.round(total * 1000) };
}
