/**
 * Tests for scripts/vite-warnings-fail-tests.ts (card 200): a vite
 * warning fails the test run.
 *
 * The end-to-end proof (a duplicate key in a test file fails `npm test`)
 * is on card 200. These tests keep the two halves from drifting: the
 * plugin turns a warning into an error, and every vitest config in the
 * repo uses it, including one added later.
 */

import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { Logger, ResolvedConfig } from "vite";
import { describe, expect, it } from "vitest";

import { viteWarningsFailTests } from "../../../scripts/vite-warnings-fail-tests";

describe("viteWarningsFailTests", () => {
  const passedOn: string[] = [];

  function resolvedLogger(): Logger {
    const logger = {
      warn: (msg: string) => passedOn.push(msg),
      warnOnce: (msg: string) => passedOn.push(msg),
    } as unknown as Logger;
    const plugin = viteWarningsFailTests();
    const hook = plugin.configResolved as (c: ResolvedConfig) => void;
    hook({ logger } as ResolvedConfig);
    return logger;
  }

  it("turns a warning into an error that carries the warning", () => {
    const logger = resolvedLogger();
    expect(() => logger.warn('Duplicate key "a" in object literal')).toThrow(
      /vite warning.*Duplicate key "a"/,
    );
  });

  it("does the same for a warning vite only gives once", () => {
    const logger = resolvedLogger();
    expect(() => logger.warnOnce("once")).toThrow(/vite warning.*once/);
  });

  it("leaves the dynamic-import notice to vitest, which hides it", () => {
    const logger = resolvedLogger();
    const notice =
      "The above dynamic import cannot be analyzed by Vite. See ...";
    expect(() => logger.warn(notice)).not.toThrow();
    expect(passedOn).toContain(notice);
  });
});

describe("every vitest config uses viteWarningsFailTests", () => {
  const packagesDir = resolve(__dirname, "../..");
  const configs = readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((pkg) =>
      readdirSync(resolve(packagesDir, pkg.name))
        .filter((f) => /^vitest(\..+)?\.config\.[cm]?[jt]s$/.test(f))
        .map((f) => `${pkg.name}/${f}`),
    );

  it("finds the configs", () => {
    expect(configs).toContain("core/vitest.config.ts");
  });

  for (const config of configs) {
    it(`packages/${config}`, () => {
      const source = readFileSync(resolve(packagesDir, config), "utf8");
      expect(source).toMatch(/plugins:\s*\[[^\]]*viteWarningsFailTests\(\)/);
    });
  }
});
