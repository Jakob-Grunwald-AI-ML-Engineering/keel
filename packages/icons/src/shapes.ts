// Outlines written as path data. The base set and ./lucide build their rectangles, ellipses and point
// lists here, so a glyph is only ever paths and circles. Internal: not an export of the package.

const num = (n: number): string => String(Math.round(n * 1000) / 1000);

/** A rectangle with optional corner radii, clamped to half the side, as one closed path. */
export function rectPath(
  x: number,
  y: number,
  w: number,
  h: number,
  rx = 0,
  ry: number = rx,
): string {
  const cx = Math.min(Math.max(rx, 0), w / 2);
  const cy = Math.min(Math.max(ry, 0), h / 2);
  if (cx === 0 || cy === 0) return `M${num(x)} ${num(y)}h${num(w)}v${num(h)}h${num(-w)}z`;
  const arc = (dx: number, dy: number): string =>
    `a${num(cx)} ${num(cy)} 0 0 1 ${num(dx)} ${num(dy)}`;
  return (
    `M${num(x + cx)} ${num(y)}h${num(w - 2 * cx)}${arc(cx, cy)}v${num(h - 2 * cy)}${arc(-cx, cy)}` +
    `h${num(-(w - 2 * cx))}${arc(-cx, -cy)}v${num(-(h - 2 * cy))}${arc(cx, -cy)}z`
  );
}

/** An ellipse as two half arcs. */
export function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  const half = (dx: number): string => `a${num(rx)} ${num(ry)} 0 1 0 ${num(dx)} 0`;
  return `M${num(cx - rx)} ${num(cy)}${half(2 * rx)}${half(-2 * rx)}z`;
}

/** Straight segments through the points; closed when `close` is set. */
export function pointsPath(points: readonly (readonly [number, number])[], close: boolean): string {
  const [first, ...rest] = points;
  if (first === undefined) return "";
  const lines = rest.map(([x, y]) => `L${num(x)} ${num(y)}`).join("");
  return `M${num(first[0])} ${num(first[1])}${lines}${close ? "z" : ""}`;
}

/** A line from one point to another. */
export function linePath(x1: number, y1: number, x2: number, y2: number): string {
  return pointsPath(
    [
      [x1, y1],
      [x2, y2],
    ],
    false,
  );
}
