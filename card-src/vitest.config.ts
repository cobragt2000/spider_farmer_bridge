import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  // The cards use legacy TypeScript decorators (@property/@state).
  oxc: { decorator: { legacy: true }, typescript: {} } as never,
  resolve: {
    alias: [{ find: /^lit(\/.*)?$/, replacement: resolve(here, "node_modules/lit") + "$1" }],
  },
  test: {
    environment: "happy-dom",
    include: ["test/**/*.test.ts"],
    env: { TZ: "UTC" },
    sequence: { concurrent: false },
    isolate: true,
    testTimeout: 30_000,   // the 3D tests try thousands of layouts: over the default 5 s on a busy machine
  },
});
