// keel-check [root]: runs every consumer check. Exit 0 clean, 1 findings, 2 the repository could
// not be judged or the arguments were not understood.

import { resolve } from "node:path";
import { checkConsumer } from "../index.ts";

export async function main(args: readonly string[]): Promise<void> {
  const result = await checkConsumer(resolve(args[0] ?? process.cwd()));
  if (!result.ok) {
    const f = result.error;
    const detail =
      f.kind === "invalid_config"
        ? f.issues.join("; ")
        : f.kind === "unreadable"
          ? f.reason
          : f.path;
    console.error(`keel-check: ${f.message}: ${detail}`);
    process.exitCode = 2;
  } else if (result.value.length > 0) {
    for (const f of result.value) console.error(`${f.where}: ${f.check}: ${f.message}`);
    console.error(`keel-check: ${result.value.length} finding(s)`);
    process.exitCode = 1;
  } else {
    console.log("keel-check: clean");
  }
}
