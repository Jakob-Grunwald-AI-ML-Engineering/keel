import { readFileSync } from "node:fs";
import { InvariantError } from "@keel-kit/result";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  BASE_ICON_IDS,
  BASE_ICONS,
  type BaseIconId,
  defineIcons,
  ICON_STROKES,
  type IconGlyph,
  type IconSet,
  type IconShape,
} from "../src/index.ts";
import { fromLucide } from "../src/lucide.ts";
import { pathBounds } from "../src/path.ts";
import { iconSetContract } from "../src/testing.ts";

const line = (d: string): IconGlyph => ({ grid: 24, shapes: [{ d }] });

const plant = (ids: readonly string[], glyphs: Record<string, IconGlyph>): IconSet<string> => ({
  ids,
  glyphs,
});

/** Untyped code is trusted to pass a glyph; the kit must survive when it does not. */
const trustedAsGlyph = (_v: unknown): _v is IconGlyph => true;

/** A glyph as untyped code may pass it: parsed JSON, unchecked. */
function untyped(json: string): IconGlyph {
  const v: unknown = JSON.parse(json);
  if (!trustedAsGlyph(v)) throw new Error("unreachable");
  return v;
}

const dOf = (s: IconShape | undefined): string => (s !== undefined && "d" in s ? s.d : "");

/** The names of the contract cases that fail for a set. */
async function failingCases(set: IconSet<string>): Promise<string[]> {
  const failing: string[] = [];
  for (const c of iconSetContract.cases) {
    let failed = false;
    await c.run(set, {
      signal: new AbortController().signal,
      onCleanup: () => {},
      equal: (actual, expected) => {
        if (JSON.stringify(actual) !== JSON.stringify(expected)) failed = true;
      },
    });
    if (failed) failing.push(c.name);
  }
  return failing;
}

describe("defineIcons", () => {
  it("lists the base ids first, then the extra ids in written order", () => {
    const set = defineIcons({ zeta: line("M2 2h4"), alpha: line("M2 2h6") });
    expect(set.ids).toEqual([...BASE_ICON_IDS, "zeta", "alpha"]);
    expect(set.glyphs.zeta).toEqual(line("M2 2h4"));
    expect(set.glyphs.add).toBe(BASE_ICONS.add);
    expect(Object.isFrozen(set.ids) && Object.isFrozen(set.glyphs)).toBe(true);
    expectTypeOf(set).toEqualTypeOf<IconSet<BaseIconId | "zeta" | "alpha">>();
  });

  it("lets an extra glyph redraw a base id, which keeps its place", async () => {
    const own = line("M2 2h4");
    const set = defineIcons({ add: own, zeta: line("M2 2h6") });
    expect(set.ids).toEqual([...BASE_ICON_IDS, "zeta"]);
    expect(set.glyphs.add).toBe(own);
    expect(await failingCases(set)).toEqual([]);
  });

  it("rejects an id that reads as a number at compile time", () => {
    // @ts-expect-error: object keys that read as numbers cannot keep their written order
    defineIcons({ zeta: line("M2 2h4"), "2": line("M2 2h6") });
    // @ts-expect-error: a numeric key is listed as a string, ahead of the others
    defineIcons({ zeta: line("M2 2h4"), 10: line("M2 2h6") });
  });
});

describe("iconSetContract", () => {
  const base = defineIcons({});

  it("passes the base set", async () => {
    expect(await failingCases(base)).toEqual([]);
  });

  it("bounds a shape's geometry, not its stroke: a path on the grid edge passes", async () => {
    expect(await failingCases(plant(["a"], { a: line("M0 12H24") }))).toEqual([]);
  });

  it.each<[string, IconSet<string>]>([
    ["lists every id once", plant(["a", "a"], { a: line("M1 1h2") })],
    ["has a glyph for every id and none without an id", plant(["a"], {})],
    ["has a glyph for every id and none without an id", plant([], { a: line("M1 1h2") })],
    [
      "draws every glyph on the 24 grid with at least one shape",
      plant(["a"], { a: { grid: 24, shapes: [] } }),
    ],
    ["every shape is a path or a circle and every path parses", plant(["a"], { a: line("M1 1q") })],
    [
      "every shape is a path or a circle and every path parses",
      plant(["a"], { a: { grid: 24, shapes: [{ circle: [12, 12, 0] }] } }),
    ],
    ["every shape is a path or a circle and every path parses", plant(["a"], { a: line("M5 5") })],
    [
      "every shape is a path or a circle and every path parses",
      plant(["a"], { a: untyped('{ "grid": 24, "shapes": [null] }') }),
    ],
    ["has a glyph for every id and none without an id", plant(["constructor"], {})],
    [
      "draws every glyph on the 24 grid with at least one shape",
      plant(["a"], { a: untyped('{ "grid": 24 }') }),
    ],
    ["every shape stays inside the grid", plant(["a"], { a: line("M12 12h12.5") })],
    [
      "every shape stays inside the grid",
      plant(["a"], { a: { grid: 24, shapes: [{ circle: [2, 12, 3] }] } }),
    ],
    ["every shape stays inside the grid", plant(["a"], { a: line("M4 12a10 10 0 1 1 16 0") })],
    [
      "no two ids share identical shapes",
      plant(["a", "b"], {
        a: { grid: 24, shapes: [{ d: "M1 1h2" }] },
        b: { grid: 24, shapes: [{ d: "M1 1h2", fill: "none" }] },
      }),
    ],
  ])("fails only %s for a planted set", async (name, set) => {
    expect(await failingCases(set)).toEqual([name]);
  });
});

describe("pathBounds", () => {
  it("measures curve and arc extremes, not control points", () => {
    expect(pathBounds("M0 0C0 10 10 10 10 0")).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 7.5 });
    const top = pathBounds("M2 12a10 10 0 0 1 20 0");
    expect(
      [top?.minX, top?.minY, top?.maxX, top?.maxY].map((n) => Math.round((n ?? 0) * 1e9) / 1e9),
    ).toEqual([2, 2, 22, 12]);
    expect(pathBounds("M2 12a10 10 0 0 0 20 0")?.maxY).toBeCloseTo(22, 9);
  });

  it("reads compact numbers and arc flags written without separators", () => {
    expect(pathBounds("M2 12a10 10 0 0120 0")).toEqual(pathBounds("M2 12a10 10 0 0 1 20 0"));
    expect(pathBounds("M1.5.5l-.5.5")).toEqual({ minX: 1, minY: 0.5, maxX: 1.5, maxY: 1 });
  });

  it("measures quadratic extremes, S and T reflections, both cubic roots, scaled and rotated arcs", () => {
    // Expected values worked by hand from the Bézier and arc formulas.
    expect(pathBounds("M2 20Q12 30 22 20")?.maxY).toBe(25);
    const s = pathBounds("M2 12C2 6 8 6 8 12S14 18 14 12");
    expect([s?.minY, s?.maxY]).toEqual([7.5, 16.5]);
    const t = pathBounds("M2 12Q5 6 8 12T14 12");
    expect([t?.minY, t?.maxY]).toEqual([9, 15]);
    const tx = pathBounds("M12 2Q6 5 12 8T12 14");
    expect([tx?.minX, tx?.maxX]).toEqual([9, 15]);
    expect(pathBounds("M2 12A1 1 0 0 1 22 12")?.minY).toBeCloseTo(2, 9);
    // x(t) = 18t(1 - t)(1 - 2t) about 12: extremes at t = (1 ± 1/√3) / 2, worth ±√3.
    const two = pathBounds("M12 12C18 12 6 12 12 12");
    expect(two?.minX).toBeCloseTo(12 - Math.sqrt(3), 9);
    expect(two?.maxX).toBeCloseTo(12 + Math.sqrt(3), 9);
    // A half ellipse turned a quarter: its 5-unit radius lies along x.
    const r = pathBounds("M12 2A10 5 90 0 1 12 22");
    expect(
      [r?.minX, r?.minY, r?.maxX, r?.maxY].map((n) => Math.round((n ?? 0) * 1e9) / 1e9),
    ).toEqual([12, 2, 17, 22]);
  });

  it("counts a moveto only once a segment draws from it", () => {
    expect(pathBounds("M5 5")).toBeNull();
    expect(pathBounds("M5 5 ")).toBeNull();
    expect(pathBounds("M1 1L2 2M30 30")).toEqual({ minX: 1, minY: 1, maxX: 2, maxY: 2 });
    expect(pathBounds("M5 5z")).toEqual({ minX: 5, minY: 5, maxX: 5, maxY: 5 });
    expect(pathBounds("M1,1,2,2 3 3")).toEqual({ minX: 1, minY: 1, maxX: 3, maxY: 3 });
  });

  it.each([
    "",
    "L1 1",
    "M1",
    "M1 1x",
    "M1 1a1 1 0 2 0 2 2",
    "M1 1 Z 2",
    "M1 1e",
    "M1,,1h2",
    "M,1 1h2",
    `M1${String.fromCharCode(0xa0)}1h2`,
    `M1${String.fromCharCode(0x2028)}1h2`,
    "M1 1,h2",
    ",M1 1h2",
    "M1 1h2,",
    "M1 1h2 3,,4",
  ])("rejects %j", (d) => {
    expect(pathBounds(d)).toBeNull();
  });

  it("keeps every base glyph 1.5 units clear of the grid edge, room for the boldest stroke", () => {
    for (const id of BASE_ICON_IDS) {
      for (const s of BASE_ICONS[id].shapes) {
        const b =
          "d" in s
            ? pathBounds(s.d)
            : {
                minX: s.circle[0] - s.circle[2],
                minY: s.circle[1] - s.circle[2],
                maxX: s.circle[0] + s.circle[2],
                maxY: s.circle[1] + s.circle[2],
              };
        const margin = b === null ? -1 : Math.min(b.minX, b.minY, 24 - b.maxX, 24 - b.maxY);
        expect({ id, clear: margin >= 1.5 - 1e-9 }).toEqual({ id, clear: true });
      }
    }
  });
});

describe("fromLucide", () => {
  it("turns rectangles, lines, point lists and ellipses into paths and keeps circles", () => {
    const glyph = fromLucide([
      ["rect", { x: "3", y: "4", width: "18", height: "16", rx: "2" }],
      ["line", { x1: "2", y1: "2", x2: "22", y2: "22" }],
      ["polyline", { points: "4 4 8 8 12 4" }],
      ["polygon", { points: "4,20 8,16 12,20" }],
      ["ellipse", { cx: "12", cy: "12", rx: "4", ry: "2" }],
      ["circle", { cx: "12", cy: "12", r: "1", fill: "none" }],
      ["path", { d: "M5 12h14", fill: "none" }],
    ]);
    expect(glyph).toEqual({
      grid: 24,
      shapes: [
        {
          d: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2z",
        },
        { d: "M2 2L22 22" },
        { d: "M4 4L8 8L12 4" },
        { d: "M4 20L8 16L12 20z" },
        { d: "M8 12a4 2 0 1 0 8 0a4 2 0 1 0 -8 0z" },
        { circle: [12, 12, 1] },
        { d: "M5 12h14" },
      ],
    });
    expect(pathBounds(dOf(glyph.shapes[0]))).toEqual({
      minX: 3,
      minY: 4,
      maxX: 21,
      maxY: 20,
    });
    expect(pathBounds(dOf(glyph.shapes[4]))).toEqual({
      minX: 8,
      minY: 10,
      maxX: 16,
      maxY: 14,
    });
  });

  it("grows a filled circle by half lucide's stroke, which lucide draws around it", () => {
    // lucide's root svg strokes every child 2 units wide: an r .5 dot is drawn 3 units across.
    expect(
      fromLucide([["circle", { cx: "7.5", cy: "7.5", r: ".5", fill: "currentColor" }]]),
    ).toEqual({
      grid: 24,
      shapes: [{ circle: [7.5, 7.5, 1.5], fill: "current" }],
    });
    expect(
      fromLucide([
        ["circle", { cx: "12", cy: "12", r: "1", fill: "currentColor", "stroke-width": "3" }],
        ["circle", { cx: "6", cy: "6", r: "1", fill: "currentColor", stroke: "none" }],
        ["path", { d: "M2 2h4v4z", fill: "currentColor", stroke: "none" }],
      ]).shapes,
    ).toEqual([
      { circle: [12, 12, 2.5], fill: "current" },
      { circle: [6, 6, 1], fill: "current" },
      { d: "M2 2h4v4z", fill: "current" },
    ]);
  });

  it.each<[string, Record<string, string>]>([
    ["path", { d: "M2 2h4v4z", fill: "currentColor" }],
    ["rect", { x: "2", y: "2", width: "0", height: "10" }],
    ["rect", { x: "2", y: "2", width: "-5", height: "10", rx: "2" }],
    ["rect", { x: "2", y: "2", width: "5", height: "10", rx: "-1" }],
    ["ellipse", { cx: "12", cy: "12", rx: "0", ry: "3" }],
    ["circle", { cx: "12", cy: "12", r: "0" }],
    ["text", { x: "1" }],
    ["circle", { cx: "12", cy: "12" }],
    ["circle", { cx: "12", cy: "12", r: "2", fill: "red" }],
    ["polyline", { points: "1 2 3" }],
    ["path", { d: " " }],
  ])("throws InvariantError for <%s> %j", (tag, attrs) => {
    expect(() => fromLucide([[tag, attrs]])).toThrow(InvariantError);
  });
});

it("draws every direction of a directional glyph, so no call site mirrors one", () => {
  const ids: readonly string[] = BASE_ICON_IDS;
  for (const stem of ["arrow", "chevron"]) {
    for (const way of ["up", "down", "left", "right"]) expect(ids).toContain(`${stem}-${way}`);
  }
});

it("orders the stroke weights from light to bold", () => {
  expect(
    ICON_STROKES.light < ICON_STROKES.regular && ICON_STROKES.regular < ICON_STROKES.bold,
  ).toBe(true);
});

it("leaves the conformance kit out of the runtime dependencies: only ./testing imports it", () => {
  const manifest: unknown = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  expect(manifest).toMatchObject({
    peerDependencies: { "@keel-kit/contract-kit": expect.any(String) },
    peerDependenciesMeta: { "@keel-kit/contract-kit": { optional: true } },
  });
  expect(manifest).not.toHaveProperty(["dependencies", "@keel-kit/contract-kit"]);
});
