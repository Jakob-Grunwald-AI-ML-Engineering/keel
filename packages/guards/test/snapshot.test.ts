import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { compareSnapshot, snapshotFlags } from "../src/snapshot.ts";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "guards-snap-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("compareSnapshot", () => {
  it("passes an equal snapshot and writes nothing", () => {
    const path = join(dir, "a.txt");
    writeFileSync(path, "one\ntwo\n");
    expect(compareSnapshot({ path, actual: "one\ntwo\n", update: false, ci: false })).toEqual({
      ok: true,
      value: { written: false },
    });
  });

  it("fails a drift with a line diff, and a missing file", () => {
    const path = join(dir, "a.txt");
    writeFileSync(path, "one\ntwo\nthree\n");
    const drift = compareSnapshot({ path, actual: "one\n2\nthree\n", update: false, ci: false });
    expect(drift.ok ? "ok" : drift.error).toMatchObject({
      kind: "drift",
      path,
      diff: "@@ from line 2 @@\n- two\n+ 2",
    });
    const missing = compareSnapshot({
      path: join(dir, "b.txt"),
      actual: "x",
      update: false,
      ci: false,
    });
    expect(missing.ok ? "ok" : missing.error.kind).toBe("missing");
  });

  it("updates only on request, and never in CI", () => {
    const path = join(dir, "nested", "a.txt");
    expect(compareSnapshot({ path, actual: "new", update: true, ci: false })).toEqual({
      ok: true,
      value: { written: true },
    });
    expect(readFileSync(path, "utf8")).toBe("new");
    const refused = compareSnapshot({ path, actual: "newer", update: true, ci: true });
    expect(refused.ok ? "ok" : refused.error.kind).toBe("update_in_ci");
    expect(readFileSync(path, "utf8")).toBe("new");
  });

  it("returns a snapshot it cannot write as unwritable, without throwing", () => {
    const locked = join(dir, "locked");
    mkdirSync(locked);
    chmodSync(locked, 0o500);
    try {
      const result = compareSnapshot({
        path: join(locked, "a.txt"),
        actual: "a",
        update: true,
        ci: false,
      });
      expect(result.ok ? "ok" : result.error).toMatchObject({
        kind: "unwritable",
        reason: "EACCES",
      });
      expect(readdirSync(locked)).toEqual([]);
    } finally {
      chmodSync(locked, 0o700);
    }
  });

  it("tells a snapshot it cannot read from a missing one", () => {
    mkdirSync(join(dir, "snap"));
    for (const update of [false, true]) {
      const read = compareSnapshot({ path: join(dir, "snap"), actual: "a", update, ci: false });
      expect(read.ok ? "ok" : read.error).toMatchObject({ kind: "unreadable", reason: "EISDIR" });
    }
    expect(readdirSync(dir)).toEqual(["snap"]);
  });

  it("reads the flags from the environment it is given", () => {
    expect(snapshotFlags({ KEEL_SNAPSHOT_UPDATE: "1", CI: "true" })).toEqual({
      update: true,
      ci: true,
    });
    expect(snapshotFlags({ KEEL_SNAPSHOT_UPDATE: "true" })).toEqual({ update: false, ci: false });
    // Any CI value other than empty, 0 or false marks a CI run, which refuses the update.
    for (const ci of ["true", "TRUE", "1", "yes", "some-ci-name", " true "])
      expect(snapshotFlags({ KEEL_SNAPSHOT_UPDATE: "1", CI: ci }).ci, ci).toBe(true);
    for (const ci of [undefined, "", " ", "0", "false", "False"])
      expect(snapshotFlags({ KEEL_SNAPSHOT_UPDATE: "1", CI: ci }).ci, String(ci)).toBe(false);
  });
});
