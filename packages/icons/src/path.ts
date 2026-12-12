// SVG path data: a strict parser that returns the exact bounding box of the drawn outline (curve and arc
// extremes included, control points excluded), or null when the data does not parse. Internal: the
// conformance kit in ./testing uses it.

export interface Bounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

const ARITY: Readonly<Record<string, number>> = {
  m: 2,
  l: 2,
  h: 1,
  v: 1,
  c: 6,
  s: 4,
  q: 4,
  t: 2,
  a: 7,
  z: 0,
};

/** SVG whitespace; a regular expression's `\s` also matches characters a browser rejects in path data. */
const WSP: ReadonlySet<string> = new Set([" ", "\t", "\r", "\n", "\f"]);

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;

class Box {
  minX = Infinity;
  minY = Infinity;
  maxX = -Infinity;
  maxY = -Infinity;
  add(x: number, y: number): void {
    this.minX = Math.min(this.minX, x);
    this.minY = Math.min(this.minY, y);
    this.maxX = Math.max(this.maxX, x);
    this.maxY = Math.max(this.maxY, y);
  }
}

/** Parameters in [0, 1] where a 1-D cubic or quadratic Bézier has a derivative of zero. */
function extremaT(p0: number, p1: number, p2: number, p3?: number): number[] {
  if (p3 === undefined) {
    const den = p0 - 2 * p1 + p2;
    return den === 0 ? [] : [(p0 - p1) / den];
  }
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * (p0 - 2 * p1 + p2);
  const c = p1 - p0;
  if (Math.abs(a) < 1e-12) return b === 0 ? [] : [-c / b];
  const disc = b * b - 4 * a * c;
  if (disc < 0) return [];
  const root = Math.sqrt(disc);
  return [(-b + root) / (2 * a), (-b - root) / (2 * a)];
}

function bezierAt(t: number, p: readonly number[]): number {
  const u = 1 - t;
  if (p.length === 3) return u * u * (p[0] ?? 0) + 2 * u * t * (p[1] ?? 0) + t * t * (p[2] ?? 0);
  return (
    u * u * u * (p[0] ?? 0) +
    3 * u * u * t * (p[1] ?? 0) +
    3 * u * t * t * (p[2] ?? 0) +
    t * t * t * (p[3] ?? 0)
  );
}

function addBezier(box: Box, xs: readonly number[], ys: readonly number[]): void {
  for (const [ps, axis] of [
    [xs, "x"],
    [ys, "y"],
  ] as const) {
    const ts = extremaT(ps[0] ?? 0, ps[1] ?? 0, ps[2] ?? 0, ps[3]);
    for (const t of ts) {
      if (t > 0 && t < 1) {
        const v = bezierAt(t, ps);
        if (axis === "x") box.add(v, bezierAt(t, ys));
        else box.add(bezierAt(t, xs), v);
      }
    }
  }
}

const angle = (ux: number, uy: number): number => Math.atan2(uy, ux);

/** Adds an elliptical arc's extremes (SVG arc implementation notes, F.6.5 and F.6.6). */
function addArc(
  box: Box,
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  rotationDeg: number,
  large: boolean,
  sweep: boolean,
  x2: number,
  y2: number,
): void {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) return;
  const phi = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy;
  const y1p = -sin * dx + cos * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const coef = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const theta1 = angle((x1p - cxp) / rx, (y1p - cyp) / ry);
  let delta = angle((-x1p - cxp) / rx, (-y1p - cyp) / ry) - theta1;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  const at = (theta: number): readonly [number, number] => [
    cx + rx * cos * Math.cos(theta) - ry * sin * Math.sin(theta),
    cy + rx * sin * Math.cos(theta) + ry * cos * Math.sin(theta),
  ];
  const turn = 2 * Math.PI;
  const inSweep = (theta: number): boolean => {
    const along = delta >= 0 ? theta - theta1 : theta1 - theta;
    return along - Math.floor(along / turn) * turn <= Math.abs(delta) + 1e-12;
  };
  const tx = Math.atan2(-ry * sin, rx * cos);
  const ty = Math.atan2(ry * cos, rx * sin);
  for (const theta of [tx, tx + Math.PI, ty, ty + Math.PI]) {
    if (inSweep(theta)) box.add(...at(theta));
  }
}

/**
 * The bounds of the outline, or null when `d` is not valid path data or draws nothing. Separators follow
 * the SVG grammar: whitespace is space, tab, CR, LF or FF, and a single comma may stand only between two
 * numbers. A moveto counts only once a segment draws from it.
 */
export function pathBounds(d: string): Bounds | null {
  let i = 0;
  const wsp = (): void => {
    while (i < d.length && WSP.has(d[i] ?? "")) i++;
  };
  const commaWsp = (): void => {
    wsp();
    if (d[i] === ",") i++;
    wsp();
  };
  const number = (sep: boolean): number | null => {
    if (sep) commaWsp();
    else wsp();
    const m = NUMBER.exec(d.slice(i));
    if (m === null) return null;
    i += m[0].length;
    const n = Number(m[0]);
    return Number.isFinite(n) ? n : null;
  };
  const flag = (sep: boolean): boolean | null => {
    if (sep) commaWsp();
    else wsp();
    const ch = d[i];
    if (ch !== "0" && ch !== "1") return null;
    i++;
    return ch === "1";
  };

  const box = new Box();
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let lastCubic: readonly [number, number] | null = null;
  let lastQuad: readonly [number, number] | null = null;
  let first = true;

  wsp();
  while (i < d.length) {
    const letter = d[i] ?? "";
    const cmd = letter.toLowerCase();
    const arity = ARITY[cmd];
    if (arity === undefined || (first && cmd !== "m")) return null;
    first = false;
    i++;
    const rel = letter !== letter.toUpperCase();
    let groups = 0;
    let implicit = cmd;
    for (;;) {
      if (cmd === "z") {
        // A closepath draws from the current point, so a lone moveto closed with z is drawn.
        box.add(x, y);
        x = startX;
        y = startY;
        lastCubic = null;
        lastQuad = null;
        break;
      }
      const args: number[] = [];
      for (let k = 0; k < arity; k++) {
        const sep = k > 0 || groups > 0;
        const v = cmd === "a" && (k === 3 || k === 4) ? flag(sep) : number(sep);
        if (v === null) return null;
        args.push(typeof v === "boolean" ? (v ? 1 : 0) : v);
      }
      const [a0 = 0, a1 = 0, a2 = 0, a3 = 0, a4 = 0, a5 = 0, a6 = 0] = args;
      const ox = rel ? x : 0;
      const oy = rel ? y : 0;
      let nextCubic: readonly [number, number] | null = null;
      let nextQuad: readonly [number, number] | null = null;
      // Every segment but a moveto draws from the current point.
      if (implicit !== "m") box.add(x, y);
      switch (implicit) {
        case "m":
          x = ox + a0;
          y = oy + a1;
          startX = x;
          startY = y;
          implicit = "l";
          break;
        case "l":
          x = ox + a0;
          y = oy + a1;
          box.add(x, y);
          break;
        case "h":
          x = ox + a0;
          box.add(x, y);
          break;
        case "v":
          y = oy + a0;
          box.add(x, y);
          break;
        case "c":
        case "s": {
          const [c1x, c1y]: readonly [number, number] =
            implicit === "c"
              ? [ox + a0, oy + a1]
              : lastCubic === null
                ? [x, y]
                : [2 * x - lastCubic[0], 2 * y - lastCubic[1]];
          const rest = implicit === "c" ? [a2, a3, a4, a5] : [a0, a1, a2, a3];
          const c2x = ox + (rest[0] ?? 0);
          const c2y = oy + (rest[1] ?? 0);
          const ex = ox + (rest[2] ?? 0);
          const ey = oy + (rest[3] ?? 0);
          addBezier(box, [x, c1x, c2x, ex], [y, c1y, c2y, ey]);
          x = ex;
          y = ey;
          box.add(x, y);
          nextCubic = [c2x, c2y];
          break;
        }
        case "q":
        case "t": {
          const prior: readonly [number, number] | null = lastQuad;
          const cx: number = implicit === "q" ? ox + a0 : prior === null ? x : 2 * x - prior[0];
          const cy: number = implicit === "q" ? oy + a1 : prior === null ? y : 2 * y - prior[1];
          const ex = ox + (implicit === "q" ? a2 : a0);
          const ey = oy + (implicit === "q" ? a3 : a1);
          addBezier(box, [x, cx, ex], [y, cy, ey]);
          x = ex;
          y = ey;
          box.add(x, y);
          nextQuad = [cx, cy];
          break;
        }
        case "a": {
          const ex = ox + a5;
          const ey = oy + a6;
          addArc(box, x, y, a0, a1, a2, a3 === 1, a4 === 1, ex, ey);
          x = ex;
          y = ey;
          box.add(x, y);
          break;
        }
      }
      lastCubic = nextCubic;
      lastQuad = nextQuad;
      groups++;
      wsp();
      if (i >= d.length || /[A-Za-z]/.test(d[i] ?? "")) break;
    }
    wsp();
  }
  if (first || box.minX === Infinity) return null;
  return { minX: box.minX, minY: box.minY, maxX: box.maxX, maxY: box.maxY };
}
