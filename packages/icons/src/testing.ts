// The conformance kit for an icon set: the base set, a project's set from defineIcons, or glyphs
// converted with ./lucide. Each case reports every offender by id, so one run lists all of them.
import {
  type Contract,
  defineContract,
  type RunOptions,
  runContract,
  type TestApi,
} from "@keel-kit/contract-kit";
import type { IconSet, IconShape } from "./index.ts";
import { pathBounds } from "./path.ts";

const GRID = 24;
const EPSILON = 1e-6;

const inside = (lo: number, hi: number): boolean => lo >= -EPSILON && hi <= GRID + EPSILON;

const isObject = (v: unknown): v is object => typeof v === "object" && v !== null;

/** The set's own glyph for an id: an inherited property such as `constructor` is not a glyph. */
const glyphOf = (set: IconSet<string>, id: string): unknown =>
  Object.hasOwn(set.glyphs, id) ? set.glyphs[id] : undefined;

/** The shapes of a glyph, or none when the glyph is not an object holding an array of them. */
function shapeList(glyph: unknown): readonly unknown[] {
  const shapes = isObject(glyph) ? (glyph as { readonly shapes?: unknown }).shapes : undefined;
  return Array.isArray(shapes) ? shapes : [];
}

function shapesOf(set: IconSet<string>): [label: string, shape: unknown][] {
  return set.ids.flatMap((id) =>
    shapeList(glyphOf(set, id)).map((s, k): [string, unknown] => [`${id}[${k}]`, s]),
  );
}

function isWellFormed(shape: unknown): shape is IconShape {
  if (!isObject(shape)) return false;
  const fill = (shape as { readonly fill?: unknown }).fill;
  if (fill !== undefined && fill !== "none" && fill !== "current") return false;
  if ("d" in shape) return typeof shape.d === "string" && !("circle" in shape);
  const c = (shape as { readonly circle?: unknown }).circle;
  return Array.isArray(c) && c.length === 3 && c.every(Number.isFinite) && (c[2] ?? 0) > 0;
}

/** True for a path that does not parse: the parse case reports it. */
function withinGrid(shape: IconShape): boolean {
  if ("d" in shape) {
    const b = pathBounds(shape.d);
    return b === null || (inside(b.minX, b.maxX) && inside(b.minY, b.maxY));
  }
  const [cx, cy, r] = shape.circle;
  return inside(cx - r, cx + r) && inside(cy - r, cy + r);
}

/** The drawing as a comparable key: an omitted fill and "none" draw the same. */
function drawingKey(glyph: unknown): string {
  return JSON.stringify(
    shapeList(glyph).map((s) =>
      !isWellFormed(s)
        ? ["malformed", s]
        : "d" in s
          ? ["d", s.d.trim(), s.fill ?? "none"]
          : ["circle", ...s.circle, s.fill ?? "none"],
    ),
  );
}

export const iconSetContract: Contract<IconSet<string>> = defineContract<IconSet<string>>(
  "icon-set",
  [
    {
      name: "lists every id once",
      run(set, ctx) {
        const repeated = set.ids.filter((id, k) => set.ids.indexOf(id) !== k);
        ctx.equal(repeated, [], "ids listed more than once");
      },
    },
    {
      name: "has a glyph for every id and none without an id",
      run(set, ctx) {
        const ids = new Set<string>(set.ids);
        ctx.equal(
          set.ids.filter((id) => glyphOf(set, id) === undefined),
          [],
          "ids without a glyph",
        );
        ctx.equal(
          Object.keys(set.glyphs).filter((id) => !ids.has(id)),
          [],
          "glyphs without an id",
        );
      },
    },
    {
      name: "draws every glyph on the 24 grid with at least one shape",
      run(set, ctx) {
        const bad = set.ids.filter((id) => {
          const g = glyphOf(set, id);
          if (g === undefined) return false;
          const grid = isObject(g) ? (g as { readonly grid?: unknown }).grid : undefined;
          return grid !== GRID || shapeList(g).length === 0;
        });
        ctx.equal(bad, [], "glyphs off the grid or empty");
      },
    },
    {
      name: "every shape is a path or a circle and every path parses",
      run(set, ctx) {
        const bad = shapesOf(set)
          .filter(([, s]) => !isWellFormed(s) || ("d" in s && pathBounds(s.d) === null))
          .map(([label]) => label);
        ctx.equal(bad, [], "malformed shapes");
      },
    },
    {
      name: "every shape stays inside the grid",
      run(set, ctx) {
        const bad = shapesOf(set)
          .filter(([, s]) => isWellFormed(s) && !withinGrid(s))
          .map(([label]) => label);
        ctx.equal(bad, [], "shapes outside the 24 grid");
      },
    },
    {
      name: "no two ids share identical shapes",
      run(set, ctx) {
        const seen = new Map<string, string>();
        const twins: string[] = [];
        for (const id of new Set(set.ids)) {
          const key = drawingKey(glyphOf(set, id));
          const other = seen.get(key);
          if (other === undefined) seen.set(key, id);
          else twins.push(`${other} = ${id}`);
        }
        ctx.equal(twins, [], "ids drawn identically");
      },
    },
  ],
);

/** Runs the icon set contract against a set; `make` is called once per case. */
export const describeIconSetConformance = (
  make: () => IconSet<string> | Promise<IconSet<string>>,
  api: TestApi,
  o?: RunOptions,
): void => runContract(iconSetContract, make, api, o);
