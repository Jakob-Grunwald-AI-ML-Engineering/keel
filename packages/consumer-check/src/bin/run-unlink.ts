// keel-unlink: restores what keel-link replaced and removes .keel/link-state.json. It imports
// link-state.ts, not link.ts: that module loads without @keel-kit/result and zod, the packages a
// link may have replaced with a checkout that does not load.

import { relative } from "node:path";
import { keelUnlink, repositoryRoot } from "../link-state.ts";

export function main(): void {
  const cwd = process.cwd();
  const root = repositoryRoot(cwd);
  if (root !== cwd)
    console.log(`keel-unlink: working at the repository root ${relative(cwd, root)}`);
  const result = keelUnlink(root);
  if (result.ok) {
    const { restored, skipped, untouched } = result.value;
    for (const path of restored) console.log(`restored ${path}`);
    for (const path of untouched) console.log(`left ${path}: as it was before the link`);
    for (const path of skipped) console.log(`left ${path}: replaced since the link`);
  } else {
    console.error(`keel-unlink: ${result.error.message}`);
    process.exitCode = 2;
  }
}
