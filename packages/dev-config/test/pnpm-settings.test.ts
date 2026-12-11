import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { isMap, isScalar, parseDocument } from "yaml";

// The template owns the settings block; every keel workspace copies it into pnpm-workspace.yaml.
// Lists and maps named here may gain entries, but every template entry must stay unchanged.
const EXTENSIBLE = new Set(["minimumReleaseAgeExclude", "allowBuilds"]);

const read = (relative: string): string => readFileSync(new URL(relative, import.meta.url), "utf8");

function toRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? Object.fromEntries(Object.entries(value))
    : {};
}

function settingsDrift(templateText: string, workspaceText: string): string[] {
  const template = toRecord(parseDocument(templateText).toJS());
  const workspaceDoc = parseDocument(workspaceText);
  const workspace = toRecord(workspaceDoc.toJS());
  const problems: string[] = [];

  for (const [key, want] of Object.entries(template)) {
    const got = workspace[key];
    if (EXTENSIBLE.has(key) && Array.isArray(want)) {
      const present = Array.isArray(got) ? got : [];
      for (const item of want) {
        if (!present.includes(item)) problems.push(`${key}: missing ${JSON.stringify(item)}`);
      }
    } else if (EXTENSIBLE.has(key)) {
      const present = toRecord(got);
      for (const [name, value] of Object.entries(toRecord(want))) {
        if (present[name] !== value) problems.push(`${key}.${name}: want ${String(value)}`);
      }
    } else if (!isDeepStrictEqual(got, want)) {
      problems.push(`${key}: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
    }
  }

  const builds = workspaceDoc.get("allowBuilds", true);
  if (isMap(builds)) {
    for (const pair of builds.items) {
      const name = isScalar(pair.key) ? String(pair.key.value) : String(pair.key);
      const value = pair.value;
      if (!isScalar(value) || typeof value.value !== "boolean") {
        problems.push(`allowBuilds.${name}: value must be true or false`);
      }
      if (!isScalar(value) || !value.comment?.trim()) {
        problems.push(`allowBuilds.${name}: add the reason as a trailing comment`);
      }
    }
  }
  return problems;
}

const template = read("../pnpm-settings.yaml");
const workspaceHead = "packages:\n  - packages/*\n";

describe("pnpm settings template", () => {
  it("is copied into the root pnpm-workspace.yaml without drift", () => {
    expect(settingsDrift(template, read("../../../pnpm-workspace.yaml"))).toEqual([]);
  });

  it("accepts a copy that adds an exclude and a reasoned build entry", () => {
    const copy = template
      .replace('  - "@keel-kit/*"', '  - "@keel-kit/*"\n  - "@other/*"')
      .replace("allowBuilds: {}", "allowBuilds:\n  esbuild: false # optional binary package");
    expect(settingsDrift(template, workspaceHead + copy)).toEqual([]);
  });

  it("fails when a setting drifts", () => {
    const drifted = template.replace("minimumReleaseAge: 1440", "minimumReleaseAge: 60");
    expect(settingsDrift(template, workspaceHead + drifted)).toEqual([
      "minimumReleaseAge: want 1440, got 60",
    ]);
  });

  it("fails when a setting or a template entry is missing", () => {
    const missing = template
      .replace("trustPolicy: no-downgrade\n", "")
      .replace('  - "@keel-kit/*"', '  - "@other/*"');
    expect(settingsDrift(template, workspaceHead + missing)).toEqual([
      'minimumReleaseAgeExclude: missing "@keel-kit/*"',
      'trustPolicy: want "no-downgrade", got undefined',
    ]);
  });

  it("fails when an allowBuilds entry has no reason or is not a boolean", () => {
    const builds = template.replace(
      "allowBuilds: {}",
      "allowBuilds:\n  esbuild: false\n  sharp: maybe # undecided",
    );
    expect(settingsDrift(template, workspaceHead + builds)).toEqual([
      "allowBuilds.esbuild: add the reason as a trailing comment",
      "allowBuilds.sharp: value must be true or false",
    ]);
  });
});
