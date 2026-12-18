/**
 * vite-warnings-fail-tests - a vite plugin that turns every vite warning
 * in a test run into an error (card 200, owner decision 2026-11-04).
 *
 * Why: a "Duplicate key" warning stood in every test run for two months
 * and nobody reacted (card 134). A warning nobody has to read is never
 * read, so now it fails the run instead.
 *
 * How: vitest gives vite its own logger (it overrides `customLogger`), so
 * the plugin wraps that logger once the config is resolved. A warning
 * raised while a file is transformed, such as esbuild's "Duplicate key",
 * fails that test file with the warning as the message.
 *
 * One notice is let through: vitest hides "The above dynamic import cannot
 * be analyzed by Vite" in every test run, because tests often import a
 * computed path on purpose (packages/web/test/filePayloadParity.test.ts
 * does). It was never shown, so it is not a warning anybody missed, and
 * it still goes to vitest's own filter.
 *
 * Used by every vitest config in the repo:
 *   packages/app/vitest.config.ts
 *   packages/core/vitest.config.ts
 *   packages/mcp-server/vitest.config.ts
 *   packages/web/vitest.config.ts
 *   packages/web/vitest.core-on-wasm.config.ts
 */

import type { Logger, Plugin } from "vite";

/** The notice vitest itself hides in test runs (see above). */
const HIDDEN_BY_VITEST = "The above dynamic import cannot be analyzed by Vite";

function failOnWarning(passOn: Logger["warn"]): Logger["warn"] {
  return (msg, options) => {
    if (msg.includes(HIDDEN_BY_VITEST)) return passOn(msg, options);
    throw new Error(
      `vite warning, which fails the test run (card 200): ${msg}`,
    );
  };
}

export function viteWarningsFailTests(): Plugin {
  return {
    name: "vite-warnings-fail-tests",
    configResolved(config) {
      const { logger } = config;
      logger.warn = failOnWarning(logger.warn);
      logger.warnOnce = failOnWarning(logger.warnOnce);
    },
  };
}
