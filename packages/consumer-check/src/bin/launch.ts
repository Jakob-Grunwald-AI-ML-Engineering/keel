// The entry of every bin. A bin's body runs on @keel-kit/result, zod and yaml as the consumer's
// repository installed them, so whatever is linked or missing there decides whether it can load.
// This entry loads none of them: it answers help and refuses wrong arguments, loads the body, and
// turns a failure to load or to run into exit 2 with a message that says what to do, never a stack
// trace or the findings code.

import { lstatSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { LINK_STATE_FILE, STASH_DIR } from "../link-paths.ts";
import { ownScope } from "../own-scope.ts";
import { type BinUsage, binArgs } from "./args.ts";

/** A bin's body: everything that needs a dependency. It sets process.exitCode itself. */
export interface BinBody {
  main(args: readonly string[]): Promise<void> | void;
}

function firstLine(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  return text.split("\n")[0] ?? text;
}

/** A local link's target: a symbolic link to a folder outside any node_modules; else undefined. */
function localTarget(path: string): string | undefined {
  try {
    if (!lstatSync(path).isSymbolicLink()) return undefined;
    const target = readlinkSync(path);
    return resolve(dirname(path), target).split(sep).includes("node_modules") ? undefined : target;
  } catch {
    return undefined; // Gone or unreadable: not a link this message can name.
  }
}

/**
 * The entries a bin at `from` resolves its scoped packages through that are local links (link:,
 * file:, portal: or keel-link), not a package manager's store. Node looks a package up in
 * node_modules of `from` and of each folder above it and takes the nearest, so each name counts
 * once, where it is nearest. Paths are shown relative to cwd.
 */
export function localLinks(from: string, scope: string | undefined, cwd: string): string[] {
  if (scope === undefined) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (let d = resolve(from); ; d = dirname(d)) {
    const modules = join(d, "node_modules", scope);
    let names: string[] = [];
    try {
      names = readdirSync(modules);
    } catch {
      // No such folder here.
    }
    for (const name of names.toSorted()) {
      if (seen.has(name)) continue;
      seen.add(name);
      const path = join(modules, name);
      const target = localTarget(path);
      if (target !== undefined) out.push(`${relative(cwd, path)} -> ${target}`);
    }
    if (dirname(d) === d) break;
  }
  return out;
}

/** This file's folder, as Node resolved it: the bin's peers are looked up from here. */
function binDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  try {
    return realpathSync(here);
  } catch {
    return here;
  }
}

/** keel-unlink itself cannot load: the next step is the restore it would have done, by hand. */
const MANUAL_UNLINK = `  Undo the link by hand at the repository root instead. For each entry ${LINK_STATE_FILE} lists, delete the symbolic link at its "path"; then put back what was there: for "moved", move the folder at its "stash" (under node_modules/${STASH_DIR}/) back to "path"; for "symlink", recreate the link to its "target". Or reinstall instead of putting entries back. Then delete ${LINK_STATE_FILE}.`;

/**
 * Answers help and argument errors, then loads and runs a bin's body; any failure is exit 2 with its
 * next step.
 */
export async function launch(
  name: string,
  usage: BinUsage,
  load: () => Promise<BinBody>,
): Promise<void> {
  const args = binArgs(name, usage);
  if (args === undefined) return;
  let body: BinBody;
  try {
    body = await load();
  } catch (e) {
    const links = localLinks(binDir(), ownScope(), process.cwd());
    const lines = [
      `${name}: cannot load the packages it runs on (@keel-kit/result, zod and yaml, as installed in this repository): ${firstLine(e)}`,
      ...(links.length > 0
        ? ["  These entries are local links:", ...links.map((l) => `    ${l}`)]
        : []),
      name === "keel-unlink"
        ? MANUAL_UNLINK
        : `  ${name} runs on the copies installed here. Install them from the registry: run keel-unlink if keel-link made a link, replace a link:, file: or portal: dependency with a version, run the install, then run ${name} again.`,
    ];
    console.error(lines.join("\n"));
    process.exitCode = 2;
    return;
  }
  try {
    await body.main(args);
  } catch (e) {
    console.error(
      `${name}: stopped by an unexpected error, which is a fault in ${name}, not a finding: ${firstLine(e)}`,
    );
    process.exitCode = 2;
  }
}
