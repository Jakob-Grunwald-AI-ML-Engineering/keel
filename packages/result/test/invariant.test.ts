// ./invariant is the entry for packages whose code must not load zod. It stays that way only while the
// module imports nothing.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as root from "../src/index.ts";
import * as entry from "../src/invariant.ts";

describe("./invariant", () => {
  it("imports nothing", () => {
    const source = readFileSync(new URL("../src/invariant.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/^\s*(import|export)\b[^;]*\bfrom\b/m);
    expect(source).not.toMatch(/\bimport\s*\(/);
  });

  it("is the same error the root exports", () => {
    expect(entry.InvariantError).toBe(root.InvariantError);
    expect(root.isInvariantError(new entry.InvariantError("bug"))).toBe(true);
    expect(() => entry.invariant(false, "bug")).toThrow(root.InvariantError);
  });
});
