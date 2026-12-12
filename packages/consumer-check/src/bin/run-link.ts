// keel-link <keel-dir> <pkg...>: points this repository's installed keel packages at a local keel
// checkout. Run keel-unlink to undo. Exit 0 linked, 2 nothing changed or a link failed.

import { relative } from "node:path";
import { keelLink, repositoryRoot } from "../link.ts";

export function main(args: readonly string[]): void {
  const [keelDir = "", ...packages] = args;
  const cwd = process.cwd();
  const root = repositoryRoot(cwd);
  if (root !== cwd) console.log(`keel-link: working at the repository root ${relative(cwd, root)}`);
  const result = keelLink(root, keelDir, packages);
  if (result.ok) {
    for (const link of result.value.links) console.log(`linked ${link.path} -> ${link.linkedTo}`);
  } else {
    console.error(`keel-link: ${result.error.message}`);
    process.exitCode = 2;
  }
}
