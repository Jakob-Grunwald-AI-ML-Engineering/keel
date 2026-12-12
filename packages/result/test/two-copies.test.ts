// An application can end up with two copies of this package (two versions, or a bundled copy). An
// InvariantError from one copy must still be recognised as a bug by the other.
import { describe, expect, it } from "vitest";
import * as first from "../src/index.ts";

type Module = typeof import("../src/invariant.ts");

// A query string makes the loader evaluate the module again, as a separate copy. The error lives in
// ./invariant, so that is the module to copy.
const secondCopy = "../src/invariant.ts?copy=second";
const loadSecondCopy = async (): Promise<Module> => await import(/* @vite-ignore */ secondCopy);

describe("isInvariantError across module copies", () => {
  it("recognises an error from a second copy where instanceof does not", async () => {
    const second = await loadSecondCopy();
    expect(second.InvariantError).not.toBe(first.InvariantError);

    const fromSecond = new second.InvariantError("from the second copy");
    expect(fromSecond instanceof first.InvariantError).toBe(false);
    expect(first.isInvariantError(fromSecond)).toBe(true);
    expect(second.isInvariantError(new first.InvariantError("from the first copy"))).toBe(true);
    expect(first.isInvariantError(new Error("plain"))).toBe(false);
  });

  it("lets attempt rethrow a bug thrown through the other copy", async () => {
    const second = await loadSecondCopy();
    const bug = async (): Promise<void> => second.invariant(false, "bug in the second copy");
    await expect(
      first.attempt(bug, () => ({ kind: "io", message: "not a bug" })),
    ).rejects.toBeInstanceOf(second.InvariantError);
  });
});
