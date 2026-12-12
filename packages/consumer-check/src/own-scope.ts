// The scope of this package's own name. It imports nothing but node:fs, so the bins' launcher can
// read it before any dependency has loaded. The path is the same from src/ and from dist/.

import { readFileSync } from "node:fs";

/** "@keel-kit" for "@keel-kit/consumer-check"; undefined when the name carries no scope. */
export function ownScope(): string | undefined {
  const manifest: unknown = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  const name =
    typeof manifest === "object" && manifest !== null && "name" in manifest ? manifest.name : "";
  return typeof name === "string" ? /^(@[^/]+)\//.exec(name)?.[1] : undefined;
}
