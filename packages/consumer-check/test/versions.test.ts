import { describe, expect, it } from "vitest";
import { satisfies } from "../src/versions.ts";

describe("satisfies", () => {
  const table: [version: string, range: string, expected: boolean | undefined][] = [
    ["22.22.3", ">=22", true],
    ["26.9.0", ">=26 <27", true],
    ["27.0.0", ">=26 <27", false],
    ["22.18.0", ">=22.18.0", true],
    ["22.17.9", ">=22.18.0", false],
    ["24.1.0", "^24.0.0", true],
    ["25.0.0", "^24", false],
    ["24.1.5", "~24.1.0", true],
    ["24.2.0", "~24.1", false],
    ["24.3.1", "24.x", true],
    ["24.3.1", "24", true],
    ["22.5.0", "20 || 22", true],
    ["21.0.0", "20 || 22", false],
    ["23.0.0", ">22", true],
    ["22.9.0", ">22", false],
    ["22.9.0", "<=22", true],
    ["22.9.0", "20.1 - 22.9", true],
    ["22.10.0", "20.1 - 22.9", false],
    ["22.9.0", "*", true],
    ["22.9.0", "latest", undefined],
  ];
  for (const [version, range, expected] of table) {
    it(`${version} in "${range}" is ${String(expected)}`, () => {
      expect(satisfies(version, range)).toBe(expected);
    });
  }
});
