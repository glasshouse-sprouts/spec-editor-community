import { defineConfig } from "vitest/config";

import { viteWarningsFailTests } from "../../scripts/vite-warnings-fail-tests";

export default defineConfig({
  plugins: [viteWarningsFailTests()],
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 20_000,
  },
});
