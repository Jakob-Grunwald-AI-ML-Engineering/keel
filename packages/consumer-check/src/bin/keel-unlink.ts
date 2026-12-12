#!/usr/bin/env node
// keel-unlink: the bin's entry. It answers help and refuses arguments itself, then loads its body,
// run-unlink.ts, through launch. That body loads without the packages keel-link can replace, so it
// can undo a link of @keel-kit/result to a checkout that does not load.

import { launch } from "./launch.ts";

await launch(
  "keel-unlink",
  {
    usage: `keel-unlink
  Restores what keel-link replaced and removes .keel/link-state.json. It acts on the repository
  root, also when run from a workspace package.`,
    min: 0,
    max: 0,
  },
  () => import("./run-unlink.ts"),
);
