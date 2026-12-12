#!/usr/bin/env node
// keel-check: the bin's entry. It answers help and refuses wrong arguments itself, then loads its body,
// run-check.ts, through launch, so that a dependency that cannot load is exit 2 with a next step, never
// a stack trace.

import { launch } from "./launch.ts";

await launch(
  "keel-check",
  {
    usage: `keel-check [root]
  Runs every consumer check over root (default: the current directory).
  Exit 0 clean, 1 findings, 2 the repository could not be judged.`,
    min: 0,
    max: 1,
  },
  () => import("./run-check.ts"),
);
