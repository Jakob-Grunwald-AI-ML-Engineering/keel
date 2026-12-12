// Converts a lucide icon node into a glyph. Lucide draws on the same 24 grid with round caps and joins;
// its rectangles, lines, ellipses and point lists become paths here. The lucide package itself is never
// imported: a caller passes one of its exported nodes.
import { InvariantError } from "@keel-kit/result/invariant";
import type { IconGlyph, IconShape } from "./index.ts";
import { ellipsePath, linePath, pointsPath, rectPath } from "./shapes.ts";

type Attrs = Readonly<Record<string, string | number | undefined>>;

function numberAttr(tag: string, attrs: Attrs, name: string, fallback?: number): number {
  const raw = attrs[name];
  if (raw === undefined && fallback !== undefined) return fallback;
  const n =
    typeof raw === "number"
      ? raw
      : raw === undefined || raw.trim() === ""
        ? Number.NaN
        : Number(raw);
  if (!Number.isFinite(n)) {
    throw new InvariantError(
      `fromLucide: <${tag}> needs a numeric "${name}", found ${JSON.stringify(raw)}`,
    );
  }
  return n;
}

/** The stroke width lucide sets on its root svg; every child inherits it unless it sets its own. */
const LUCIDE_STROKE_WIDTH = 2;

/** True when the element is filled with the current colour. */
function isFilled(tag: string, attrs: Attrs): boolean {
  const fill = attrs["fill"];
  if (fill === undefined || fill === "none") return false;
  if (fill === "currentColor") return true;
  throw new InvariantError(
    `fromLucide: <${tag}> has fill ${JSON.stringify(fill)}; only "none" and "currentColor" are drawn`,
  );
}

function positive(tag: string, name: string, n: number): number {
  if (n <= 0)
    throw new InvariantError(`fromLucide: <${tag}> needs a positive "${name}", found ${n}`);
  return n;
}

function points(tag: string, attrs: Attrs): readonly (readonly [number, number])[] {
  const raw = attrs["points"];
  const nums =
    typeof raw === "string"
      ? raw
          .trim()
          .split(/[\s,]+/)
          .map(Number)
      : [];
  if (nums.length < 4 || nums.length % 2 !== 0 || !nums.every(Number.isFinite)) {
    throw new InvariantError(
      `fromLucide: <${tag}> needs at least two points, found ${JSON.stringify(raw)}`,
    );
  }
  const out: (readonly [number, number])[] = [];
  for (let k = 0; k < nums.length; k += 2) out.push([nums[k] ?? 0, nums[k + 1] ?? 0]);
  return out;
}

/**
 * Lucide strokes every child with the root's stroke, filled ones too, so a filled circle is drawn as wide as
 * its radius plus half the stroke. A keel shape with fill "current" is not stroked: the circle grows by that
 * half stroke and keeps its drawn size. A filled shape of any other kind that is stroked cannot keep it.
 */
function filledShape(tag: string, attrs: Attrs, shape: IconShape): IconShape {
  if (attrs["stroke"] === "none") return { ...shape, fill: "current" };
  if (!("circle" in shape)) {
    throw new InvariantError(
      `fromLucide: <${tag}> is filled and stroked; only a filled circle keeps its drawn size`,
    );
  }
  const half = numberAttr(tag, attrs, "stroke-width", LUCIDE_STROKE_WIDTH) / 2;
  const [cx, cy, r] = shape.circle;
  return { circle: [cx, cy, r + half], fill: "current" };
}

function outlineOf(tag: string, attrs: Attrs): IconShape {
  const n = (name: string, fallback?: number): number => numberAttr(tag, attrs, name, fallback);
  switch (tag) {
    case "path": {
      const d = attrs["d"];
      if (typeof d !== "string" || d.trim() === "") {
        throw new InvariantError(`fromLucide: <path> needs a "d", found ${JSON.stringify(d)}`);
      }
      return { d };
    }
    case "circle":
      return { circle: [n("cx"), n("cy"), positive(tag, "r", n("r"))] };
    case "rect": {
      const rx = attrs["rx"] === undefined ? undefined : n("rx");
      const ry = attrs["ry"] === undefined ? undefined : n("ry");
      if ((rx ?? 0) < 0 || (ry ?? 0) < 0) {
        throw new InvariantError(`fromLucide: <rect> has a negative corner radius`);
      }
      const width = positive(tag, "width", n("width"));
      const height = positive(tag, "height", n("height"));
      return { d: rectPath(n("x", 0), n("y", 0), width, height, rx ?? ry ?? 0, ry ?? rx ?? 0) };
    }
    case "line":
      return { d: linePath(n("x1", 0), n("y1", 0), n("x2", 0), n("y2", 0)) };
    case "ellipse":
      return {
        d: ellipsePath(
          n("cx", 0),
          n("cy", 0),
          positive(tag, "rx", n("rx")),
          positive(tag, "ry", n("ry")),
        ),
      };
    case "polyline":
      return { d: pointsPath(points(tag, attrs), false) };
    case "polygon":
      return { d: pointsPath(points(tag, attrs), true) };
    default:
      throw new InvariantError(`fromLucide: <${tag}> is not a shape a glyph can hold`);
  }
}

function shapeOf(tag: string, attrs: Attrs): IconShape {
  const filled = isFilled(tag, attrs);
  const shape = outlineOf(tag, attrs);
  return filled ? filledShape(tag, attrs, shape) : shape;
}

/** A glyph from a lucide icon node; an element it cannot draw throws InvariantError. */
export function fromLucide(node: readonly (readonly [tag: string, attrs: Attrs])[]): IconGlyph {
  return { grid: 24, shapes: node.map(([tag, attrs]) => shapeOf(tag, attrs)) };
}
