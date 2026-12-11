import { fileURLToPath } from "node:url";
import { defineConfig, type ViteUserConfig } from "vitest/config";

// Runs one runner fixture at a time; the driver in ../runners.test.ts names the file.
const config: ViteUserConfig = defineConfig({
  root: fileURLToPath(new URL("../..", import.meta.url)),
  ssr: {
    resolve: { conditions: ["keel-source", "module", "node", "development|production"] },
  },
  test: { include: ["test/fixtures/*.vitest.ts"] },
});

export default config;
