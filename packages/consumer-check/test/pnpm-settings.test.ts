import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pnpmSettingsDrift } from "../src/pnpm-settings.ts";
import { parseYaml } from "../src/repo.ts";
import { KEEL_SCOPE } from "../src/scope.ts";

// keel's own workspace is a consumer of dev-config like any other: its pnpm-workspace.yaml is held
// to the template as installed in its node_modules, through the same comparison keel-check runs.
function parse(relative: string): ReturnType<typeof parseYaml> {
  const text = readFileSync(new URL(`../../../${relative}`, import.meta.url), "utf8");
  return parseYaml(relative, text);
}

describe("keel's own pnpm-workspace.yaml", () => {
  it("carries the settings of the dev-config template it installs, with reasoned builds", () => {
    const template = parse(`node_modules/${KEEL_SCOPE}/dev-config/pnpm-settings.yaml`);
    const workspace = parse("pnpm-workspace.yaml");
    if (!template.ok || !workspace.ok) throw new Error("keel's YAML files must parse");
    // An empty template would compare nothing and pass.
    expect(Object.keys(template.value.value)).toContain("minimumReleaseAge");
    expect(
      pnpmSettingsDrift(template.value.value, workspace.value.value, workspace.value.doc),
    ).toEqual([]);
  });
});
