import { readFileSync } from "node:fs";
import { InvariantError } from "@keel-kit/result";
import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  deltaEOk,
  type Hex,
  legibleOn,
  over,
  parseHex,
  toHex,
  toOklch,
} from "../src/color.ts";
import { WCAG_PAIRS } from "../src/fixtures.ts";
import { cubehelixAt } from "../src/ramp.ts";

describe("contrastRatio", () => {
  it.each(WCAG_PAIRS)("$fg on $bg is $ratio:1", ({ fg, bg, ratio }) => {
    expect(contrastRatio(fg, bg)).toBeCloseTo(ratio, 2);
  });

  it("is symmetric, and a colour on itself is 1:1", () => {
    expect(contrastRatio("#777777", "#ffffff")).toBe(contrastRatio("#ffffff", "#777777"));
    expect(contrastRatio("#336699", "#336699")).toBe(1);
  });
});

describe("parseHex", () => {
  it("accepts six-digit hex in either case and returns lowercase", () => {
    expect(parseHex("#a0b1c2")).toBe("#a0b1c2");
    expect(parseHex("#A0B1C2")).toBe("#a0b1c2");
  });

  it.each(["#abc", "red", "a0b1c2", "#a0b1c2ff", " #a0b1c2", ""])("misses %j", (s) => {
    expect(parseHex(s)).toBeNull();
  });
});

describe("toOklch and toHex", () => {
  it("round-trips every sRGB colour on a grid", () => {
    for (let r = 0; r < 256; r += 17)
      for (let g = 0; g < 256; g += 17)
        for (let b = 0; b < 256; b += 17) {
          const hex = `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}` as const;
          expect(toHex(toOklch(hex))).toBe(hex);
        }
  });

  it("maps out-of-gamut chroma down, keeping lightness and hue", () => {
    const back = toOklch(toHex({ l: 0.6, c: 0.4, h: 200 }));
    expect(back.l).toBeCloseTo(0.6, 2);
    expect(Math.abs(back.h - 200)).toBeLessThan(2);
    expect(back.c).toBeLessThan(0.2);
  });

  it("gives a grey hue 0 and clamps lightness", () => {
    expect(toOklch("#808080").h).toBe(0);
    expect(toHex({ l: 1.4, c: 0.1, h: 30 })).toBe("#ffffff");
    expect(toHex({ l: -1, c: 0.1, h: 30 })).toBe("#000000");
  });

  it("throws on a malformed literal, a bug in the caller", () => {
    expect(() => toOklch("#fff")).toThrow(InvariantError);
  });

  it("treats a non-finite lightness or chroma as a bug, and reads a non-finite hue as 0", () => {
    expect(() => toHex({ l: Number.NaN, c: 0.1, h: 20 })).toThrow(InvariantError);
    expect(() => toHex({ l: 0.5, c: Number.NaN, h: 20 })).toThrow(InvariantError);
    expect(() => toHex({ l: 0.5, c: Number.POSITIVE_INFINITY, h: 20 })).toThrow(InvariantError);
    expect(toHex({ l: 0.5, c: 0.1, h: Number.NaN })).toBe(toHex({ l: 0.5, c: 0.1, h: 0 }));
  });
});

describe("over and deltaEOk", () => {
  it("blends in sRGB", () => {
    expect(over("#000000", 0.5, "#ffffff")).toBe("#808080");
    expect(over("#123456", 0, "#abcdef")).toBe("#abcdef");
    expect(over("#123456", 1, "#abcdef")).toBe("#123456");
  });

  it("treats a non-finite alpha as a bug", () => {
    expect(() => over("#000000", Number.NaN, "#ffffff")).toThrow(InvariantError);
  });

  it("measures OKLab distance times 100", () => {
    expect(deltaEOk("#000000", "#ffffff")).toBeCloseTo(100, 3);
    expect(deltaEOk("#40a0c0", "#40a0c0")).toBe(0);
    // OKLab red (0.62796, 0.22486, 0.1258) and green (0.86644, -0.23389, 0.1795)
    const expected = 100 * Math.hypot(0.62796 - 0.86644, 0.22486 + 0.23389, 0.1258 - 0.1795);
    expect(deltaEOk("#ff0000", "#00ff00")).toBeCloseTo(expected, 1);
  });
});

describe("legibleOn", () => {
  const cases: [Hex, Hex, 3 | 4.5][] = [
    ["#8ab4f8", "#ffffff", 4.5],
    ["#ffcc00", "#fafafa", 3],
    ["#3a3a3a", "#000000", 4.5],
    ["#e06666", "#1c1c1e", 4.5],
    ["#777777", "#777777", 4.5],
  ];

  it.each(cases)("%s on %s reaches %s and moves only lightness", (color, ground, min) => {
    const out = legibleOn(color, ground, min);
    expect(contrastRatio(out, ground)).toBeGreaterThanOrEqual(min);
    const a = toOklch(color);
    const b = toOklch(out);
    if (a.c > 0.02 && b.c > 0.02) expect(Math.abs(a.h - b.h)).toBeLessThan(6);
    expect(b.c).toBeLessThanOrEqual(a.c + 0.005);
  });

  it("returns a passing colour unchanged", () => {
    expect(legibleOn("#000000", "#ffffff", 4.5)).toBe("#000000");
  });
});

// Reference: d3's interpolateCubehelixDefault (start 0.5, rotations -1.5, saturation 1, gamma 1).
describe("cubehelix matches d3", () => {
  const curve = { start: 0.5, rotations: -1.5, saturation: 1, gamma: 1 };
  it.each([
    [0, "#000000"],
    [0.1, "#1a1530"],
    [0.25, "#16534c"],
    [0.5, "#a07949"],
    [0.75, "#c7b3ed"],
    [0.9, "#d2eeef"],
    [1, "#ffffff"],
  ] as const)("at t=%s", (t, hex) => {
    expect(deltaEOk(cubehelixAt(curve, t), hex)).toBeLessThan(0.6);
  });
});

// ./color is for apps that only adjust data colours, so nothing it reaches may load zod.
function specifiers(file: URL): string[] {
  return [...readFileSync(file, "utf8").matchAll(/\bfrom\s+"([^"]+)"/g)].map((m) => m[1] ?? "");
}

describe("./color stays free of zod", () => {
  it("reaches only its own files and result's ./invariant", () => {
    const seen = new Set<string>();
    const outside = new Set<string>();
    const queue = [new URL("../src/color.ts", import.meta.url)];
    for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
      if (seen.has(file.href)) continue;
      seen.add(file.href);
      for (const specifier of specifiers(file)) {
        if (specifier.startsWith(".")) queue.push(new URL(specifier, file));
        else outside.add(specifier);
      }
    }
    expect(seen.size).toBeGreaterThan(1);
    expect([...outside]).toEqual(["@keel-kit/result/invariant"]);
  });
});
