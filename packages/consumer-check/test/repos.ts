// Small invented repositories, written to a temp folder per test. `cleanRepo` passes every check;
// a case overrides a few files to break exactly one.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { KEEL_SCOPE } from "../src/scope.ts";

export type Manager = "pnpm" | "npm";
export type Files = Record<string, string | undefined>;

export const S: string = KEEL_SCOPE;
export const SHA_A: string = "a".repeat(40);
export const SHA_B: string = "b".repeat(40);
export const DIGEST_A: string = `sha256:${"1".repeat(64)}`;
export const DIGEST_B: string = `sha256:${"2".repeat(64)}`;

export const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

export function rootManifest(manager: Manager, extra: Record<string, unknown> = {}): string {
  return json({
    name: "sample-app",
    private: true,
    engines: { node: ">=24" },
    ...(manager === "npm" ? { workspaces: ["apps/*"] } : {}),
    dependencies: { [`${S}/result`]: "1.2.3", zod: manager === "pnpm" ? "catalog:" : "4.6.7" },
    ...extra,
  });
}

export const webManifest: string = json({
  name: "web",
  private: true,
  devDependencies: { [`${S}/base`]: "1.0.0" },
});

/**
 * An invented settings template, installed in the fixture as the dev-config package's
 * pnpm-settings.yaml: one scalar, one list and one map, which is what the comparison rules tell apart.
 */
export const settingsTemplate: string = [
  "minimumReleaseAge: 1440",
  "minimumReleaseAgeExclude:",
  `  - "${S}/*"`,
  "resolutionMode: highest",
  "allowBuilds: {}",
  "",
].join("\n");

export const SETTINGS_TEMPLATE_PATH: string = `node_modules/${S}/dev-config/pnpm-settings.yaml`;

export function pnpmWorkspace(
  o: { zod?: string; age?: string; exclude?: string; builds?: string; extra?: string } = {},
): string {
  return [
    "packages:",
    "  - apps/*",
    "catalog:",
    `  zod: ${o.zod ?? "4.6.7"}`,
    `minimumReleaseAge: ${o.age ?? "1440"}`,
    "minimumReleaseAgeExclude:",
    `  - "${o.exclude ?? `${S}/*`}"`,
    "resolutionMode: highest",
    "allowBuilds:",
    o.builds ?? "  esbuild: true # the bundler ships its binary through a build script",
    ...(o.extra === undefined ? [] : [o.extra]),
    "",
  ].join("\n");
}

/** Two documents, as pnpm 11 writes them: its own toolchain first, then the project. */
export const pnpmLock = (resultVersion = "1.2.3"): string =>
  [
    "---",
    "lockfileVersion: '9.0'",
    "importers:",
    "  .:",
    "    configDependencies: {}",
    "---",
    "lockfileVersion: '9.0'",
    "importers:",
    "  .:",
    "    dependencies:",
    `      '${S}/result':`,
    "        specifier: 1.2.3",
    `        version: ${resultVersion}`,
    "",
  ].join("\n");

export const npmLock = (resultEntry: Record<string, unknown> = { version: "1.2.3" }): string =>
  json({
    name: "sample-app",
    lockfileVersion: 3,
    packages: { "": { name: "sample-app" }, [`node_modules/${S}/result`]: resultEntry },
  });

export const dockerfile = (node = "24.11.0"): string =>
  [
    `ARG NODE_IMAGE=node:${node}-slim@${DIGEST_A}`,
    "FROM ${NODE_IMAGE} AS build",
    "FROM build",
    "",
  ].join("\n");

/**
 * The image name also appears as a service key, a password, a URL scheme, user and host:port, and
 * a host:port command argument; none of those is an image reference. The image line stays line 3.
 */
export const compose = (image = `postgres:17@${DIGEST_A}`): string =>
  [
    "services:",
    "  postgres:",
    `    image: ${image}`,
    '    command: ["./wait-for-it.sh", "postgres:5432", "--", "serve"]',
    "    environment:",
    "      POSTGRES_PASSWORD: postgres",
    "      DATABASE_URL: postgres://postgres:postgres@postgres:5432",
    "    healthcheck:",
    "      test: pg_isready -U postgres",
    "",
  ].join("\n");

export const ciWorkflow = (o: { checkout?: string; postgres?: string } = {}): string =>
  [
    "name: ci",
    "on: [pull_request, merge_group]",
    "jobs:",
    "  check:",
    "    runs-on: ubuntu-24.04",
    "    services:",
    "      postgres:",
    `        image: ${o.postgres ?? `postgres:17@${DIGEST_A}`}`,
    "    steps:",
    `      - uses: actions/checkout@${o.checkout ?? SHA_A} # v1.0.0`,
    "  gate:",
    `    uses: example/keel/.github/workflows/node-gate.yml@${SHA_A}`,
    "",
  ].join("\n");

export const deployWorkflow = (
  o: { on?: string; buildIf?: string; checkout?: string } = {},
): string =>
  [
    "name: deploy",
    `on: ${o.on ?? "push"}`,
    "jobs:",
    "  build:",
    "    runs-on: ubuntu-24.04",
    ...(o.buildIf === undefined ? [] : [`    if: ${o.buildIf}`]),
    "    steps:",
    `      - uses: actions/checkout@${o.checkout ?? SHA_A}`,
    "  publish:",
    "    needs: build",
    `    uses: example/platform/.github/workflows/k3s-publish.yml@${SHA_A}`,
    "",
  ].join("\n");

export const adoption = (entries: readonly Record<string, unknown>[] = defaultAdoption): string =>
  json(entries);

const defaultAdoption = [
  { package: `${S}/result`, status: "adopted" },
  { package: `${S}/base`, status: "adopted" },
  { package: `${S}/log`, status: "declined", reason: "logs go to the platform's collector" },
];

export function cleanRepo(manager: Manager): Files {
  return {
    "package.json": rootManifest(manager),
    "apps/web/package.json": webManifest,
    ...(manager === "pnpm"
      ? {
          "pnpm-workspace.yaml": pnpmWorkspace(),
          "pnpm-lock.yaml": pnpmLock(),
          [SETTINGS_TEMPLATE_PATH]: settingsTemplate,
        }
      : { "package-lock.json": npmLock(), ".npmrc": "engine-strict=true\n" }),
    ".node-version": "24.11.0\n",
    Dockerfile: dockerfile(),
    "compose.yaml": compose(),
    ".github/workflows/ci.yml": ciWorkflow(),
    ".github/workflows/deploy.yml": deployWorkflow(),
    ".keel/adoption.json": adoption(),
    ".keel/check.json": json({
      pinnedImages: [{ pattern: "postgres", files: ["compose.yaml", ".github/workflows/ci.yml"] }],
    }),
  };
}

/** Writes the files to a fresh temp folder; undefined removes a file from the set. */
export function writeRepo(files: Files): { root: string; dispose: () => void } {
  const root = mkdtempSync(join(tmpdir(), "consumer-check-"));
  for (const [path, text] of Object.entries(files)) {
    if (text === undefined) continue;
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return { root, dispose: () => rmSync(root, { recursive: true, force: true }) };
}
