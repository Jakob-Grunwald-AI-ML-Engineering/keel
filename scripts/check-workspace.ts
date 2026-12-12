// Workspace package checks: packed exports, export condition order, the keel-source condition in
// every package tsconfig, the npm scope in package names, the publisher fields of every manifest,
// and Changesets fixed groups.
// Dependency-free so it runs with plain node. Absorbed by toolkit-check.
//
// Usage: node scripts/check-workspace.ts [root]   (exit 0 clean, 1 findings)

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

const SOURCE_CONDITION = "keel-source";

export interface Finding {
  readonly rule:
    | "workspace"
    | "publish-exports"
    | "condition-order"
    | "tsconfig-condition"
    | "scope"
    | "publisher"
    | "fixed-groups";
  readonly where: string;
  readonly message: string;
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

function isObject(value: unknown): value is { [key: string]: Json } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readJson(path: string): Json {
  return JSON.parse(readFileSync(path, "utf8"));
}

/** Reads the `packages:` list of pnpm-workspace.yaml; only `dir/*` and plain directories are supported. */
export function workspacePackageDirs(root: string): string[] {
  const text = readFileSync(join(root, "pnpm-workspace.yaml"), "utf8");
  const block = /^packages:\s*\n((?:[ \t]+-[^\n]*\n?)+)/m.exec(text)?.[1] ?? "";
  const patterns = [...block.matchAll(/-\s*["']?([^"'\s#]+)["']?/g)].map((m) => m[1] ?? "");
  const dirs: string[] = [];
  for (const pattern of patterns) {
    if (pattern.endsWith("/*")) {
      const base = join(root, pattern.slice(0, -2));
      if (!existsSync(base)) continue;
      for (const name of readdirSync(base).toSorted()) {
        const dir = join(base, name);
        if (statSync(dir).isDirectory() && existsSync(join(dir, "package.json"))) dirs.push(dir);
      }
    } else if (!pattern.includes("*")) {
      if (existsSync(join(root, pattern, "package.json"))) dirs.push(join(root, pattern));
    } else {
      throw new Error(`unsupported workspace pattern: ${pattern}`);
    }
  }
  return dirs;
}

/** The export map with the source condition removed from every entry, nested conditions included. */
export function withoutSourceCondition(value: Json): Json {
  if (!isObject(value)) return value;
  const out: { [key: string]: Json } = {};
  for (const [key, inner] of Object.entries(value)) {
    if (key !== SOURCE_CONDITION) out[key] = withoutSourceCondition(inner);
  }
  return out;
}

function hasSourceCondition(value: Json): boolean {
  return (
    isObject(value) &&
    Object.entries(value).some(([k, v]) => k === SOURCE_CONDITION || hasSourceCondition(v))
  );
}

function conditionOrder(value: Json, path: string, found: string[]): void {
  if (!isObject(value)) return;
  const keys = Object.keys(value);
  if (keys.includes(SOURCE_CONDITION) && keys[0] !== SOURCE_CONDITION) {
    found.push(
      `${path}: "${SOURCE_CONDITION}" must be the first condition, found ${JSON.stringify(keys)}`,
    );
  }
  for (const [key, inner] of Object.entries(value)) conditionOrder(inner, `${path}.${key}`, found);
}

function hasTypeScriptSources(dir: string): boolean {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name.startsWith("."))
      continue;
    if (entry.isDirectory() && hasTypeScriptSources(join(dir, entry.name))) return true;
    if (entry.isFile() && entry.name.endsWith(".ts")) return true;
  }
  return false;
}

function normaliseGroups(groups: readonly (readonly string[])[]): string[][] {
  return groups.map((g) => [...g].toSorted()).toSorted((a, b) => a.join().localeCompare(b.join()));
}

export function checkWorkspace(rootArg: string): Finding[] {
  const root = resolve(rootArg);
  const findings: Finding[] = [];
  const add = (rule: Finding["rule"], where: string, message: string): void => {
    findings.push({ rule, where, message });
  };

  const scopeFile = readJson(join(root, "packages/dev-config/keel.json"));
  const scope =
    isObject(scopeFile) && typeof scopeFile["scope"] === "string" ? scopeFile["scope"] : "";
  if (!/^@[a-z0-9][a-z0-9-]*$/.test(scope)) {
    add(
      "scope",
      "packages/dev-config/keel.json",
      `"scope" must be an npm scope such as "@name", found ${JSON.stringify(scope)}`,
    );
  }

  const author =
    isObject(scopeFile) && typeof scopeFile["author"] === "string" ? scopeFile["author"] : "";
  const repository =
    isObject(scopeFile) && typeof scopeFile["repository"] === "string"
      ? scopeFile["repository"]
      : "";
  // The manifests derive `git+<repository>.git`, so the owner holds the plain page URL.
  const plainRepository =
    /^https:\/\/[^\s/?#]+(\/[^\s/?#]+)+$/.test(repository) && !repository.endsWith(".git");
  if (author === "" || author !== author.trim() || !plainRepository) {
    add(
      "publisher",
      "packages/dev-config/keel.json",
      '"author" must be a name and "repository" a plain https URL: no trailing slash, ".git", query or fragment',
    );
  }

  const dirs = workspacePackageDirs(root);
  if (dirs.length === 0)
    add(
      "workspace",
      "pnpm-workspace.yaml",
      "no workspace packages found; nothing would be checked",
    );

  const derivedGroups = new Map<string, string[]>();
  for (const dir of dirs) {
    const where = relative(root, join(dir, "package.json"));
    const manifest = readJson(join(dir, "package.json"));
    if (!isObject(manifest)) {
      add("workspace", where, "package.json is not an object");
      continue;
    }
    const name = typeof manifest["name"] === "string" ? manifest["name"] : "";

    if (scope !== "" && !name.startsWith(`${scope}/`)) {
      add("scope", where, `name ${JSON.stringify(name)} must use the scope ${scope}`);
    }

    const wantRepository = {
      type: "git",
      url: `git+${repository}.git`,
      directory: relative(root, dir).split("\\").join("/"),
    };
    if (
      manifest["author"] !== author ||
      !isDeepStrictEqual(manifest["repository"], wantRepository)
    ) {
      add(
        "publisher",
        where,
        `"author" must be ${JSON.stringify(author)} and "repository" ${JSON.stringify(wantRepository)}`,
      );
    }

    const exportsMap = manifest["exports"];
    if (exportsMap !== undefined) {
      const order: string[] = [];
      conditionOrder(exportsMap, "exports", order);
      for (const message of order) add("condition-order", where, message);

      const expected = withoutSourceCondition(exportsMap);
      const publishConfig = manifest["publishConfig"];
      const published = isObject(publishConfig) ? publishConfig["exports"] : undefined;
      if (published === undefined) {
        if (hasSourceCondition(exportsMap)) {
          add(
            "publish-exports",
            where,
            `exports use "${SOURCE_CONDITION}" but publishConfig.exports is missing`,
          );
        }
      } else if (JSON.stringify(published) !== JSON.stringify(expected)) {
        const want = isObject(expected) ? expected : {};
        const got = isObject(published) ? published : {};
        const subpaths = new Set([...Object.keys(want), ...Object.keys(got)]);
        const differing = [...subpaths].filter(
          (s) => JSON.stringify(want[s]) !== JSON.stringify(got[s]),
        );
        add(
          "publish-exports",
          where,
          `publishConfig.exports must equal exports without "${SOURCE_CONDITION}", key order included; differs at ${differing.length > 0 ? differing.join(", ") : "the top level"}`,
        );
      }
    }

    if (hasTypeScriptSources(dir)) {
      const tsconfigPath = join(dir, "tsconfig.json");
      const tsconfigWhere = relative(root, tsconfigPath);
      if (!existsSync(tsconfigPath)) {
        add(
          "tsconfig-condition",
          tsconfigWhere,
          "package has TypeScript sources but no tsconfig.json",
        );
      } else {
        let tsconfig: Json = null;
        try {
          tsconfig = readJson(tsconfigPath);
        } catch {
          add("tsconfig-condition", tsconfigWhere, "tsconfig.json is not plain JSON");
        }
        const options = isObject(tsconfig) ? tsconfig["compilerOptions"] : undefined;
        const conditions = isObject(options) ? options["customConditions"] : undefined;
        if (
          tsconfig !== null &&
          !(Array.isArray(conditions) && conditions.includes(SOURCE_CONDITION))
        ) {
          add(
            "tsconfig-condition",
            tsconfigWhere,
            `compilerOptions.customConditions must include "${SOURCE_CONDITION}"`,
          );
        }
      }
    }

    const keel = manifest["keel"];
    const group = isObject(keel) ? keel["fixedGroup"] : undefined;
    if (typeof group === "string")
      derivedGroups.set(group, [...(derivedGroups.get(group) ?? []), name]);
  }

  const changesetConfigPath = join(root, ".changeset/config.json");
  const changesetConfig = existsSync(changesetConfigPath) ? readJson(changesetConfigPath) : null;
  const fixed = isObject(changesetConfig) ? changesetConfig["fixed"] : undefined;
  if (
    !Array.isArray(fixed) ||
    !fixed.every((g) => Array.isArray(g) && g.every((n) => typeof n === "string"))
  ) {
    add(
      "fixed-groups",
      ".changeset/config.json",
      '"fixed" must be an array of package-name arrays',
    );
  } else {
    const configured = normaliseGroups(fixed.map((g) => (Array.isArray(g) ? g.map(String) : [])));
    const derived = normaliseGroups([...derivedGroups.values()]);
    if (!isDeepStrictEqual(configured, derived)) {
      add(
        "fixed-groups",
        ".changeset/config.json",
        `"fixed" must equal the groups declared by keel.fixedGroup: want ${JSON.stringify(derived)}, found ${JSON.stringify(configured)}`,
      );
    }
  }

  return findings;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] ?? process.cwd();
  const findings = checkWorkspace(root);
  for (const f of findings) console.error(`${f.where}: ${f.rule}: ${f.message}`);
  if (findings.length > 0) {
    console.error(`workspace check: ${findings.length} finding(s)`);
    process.exitCode = 1;
  } else {
    console.log(`workspace check: ${workspacePackageDirs(root).length} package(s), clean`);
  }
}
