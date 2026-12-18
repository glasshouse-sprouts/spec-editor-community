/**
 * Tests for scripts/npm-command.cjs (cards 171 and 200): how `npm test`
 * and `npm run dev` start npm without a shell, also on Windows.
 *
 * The function takes the platform, environment and Node path as input,
 * so every platform is tested here, whatever machine runs the tests.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { npmCommand } = require("../../../scripts/npm-command.cjs") as {
  npmCommand: (
    args: string[],
    host?: {
      env?: Record<string, string | undefined>;
      platform?: string;
      execPath?: string;
      exists?: (p: string) => boolean;
    },
  ) => { command: string; args: string[] };
};

const WIN_NODE = "C:\\Program Files\\nodejs\\node.exe";
const WIN_NPM_CLI =
  "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js";

describe("npmCommand", () => {
  it("runs npm-cli.js from npm_execpath with this Node, on Windows", () => {
    expect(
      npmCommand(["rebuild", "better-sqlite3"], {
        platform: "win32",
        env: { npm_execpath: WIN_NPM_CLI },
        execPath: WIN_NODE,
      }),
    ).toEqual({
      command: WIN_NODE,
      args: [WIN_NPM_CLI, "rebuild", "better-sqlite3"],
    });
  });

  it("does the same on macOS", () => {
    const cli = "/usr/local/lib/node_modules/npm/bin/npm-cli.js";
    expect(
      npmCommand(["test"], {
        platform: "darwin",
        env: { npm_execpath: cli },
        execPath: "/usr/local/bin/node",
      }),
    ).toEqual({ command: "/usr/local/bin/node", args: [cli, "test"] });
  });

  it("ignores an npm_execpath that is not a JavaScript file", () => {
    // pnpm and yarn can set npm_execpath to their own binary.
    expect(
      npmCommand(["test"], {
        platform: "linux",
        env: { npm_execpath: "/usr/bin/pnpm" },
        execPath: "/usr/bin/node",
      }),
    ).toEqual({ command: "npm", args: ["test"] });
  });

  it("finds npm-cli.js next to node.exe on Windows when run outside npm", () => {
    const looked: string[] = [];
    const result = npmCommand(["exec", "--", "electron-rebuild"], {
      platform: "win32",
      env: {},
      execPath: WIN_NODE,
      exists: (p) => {
        looked.push(p);
        return true;
      },
    });
    expect(looked).toEqual([WIN_NPM_CLI]);
    expect(result).toEqual({
      command: WIN_NODE,
      args: [WIN_NPM_CLI, "exec", "--", "electron-rebuild"],
    });
  });

  it("falls back to plain npm on Windows when npm-cli.js is not found", () => {
    expect(
      npmCommand(["test"], {
        platform: "win32",
        env: {},
        execPath: WIN_NODE,
        exists: () => false,
      }),
    ).toEqual({ command: "npm", args: ["test"] });
  });

  it("falls back to plain npm on macOS and Linux outside npm", () => {
    for (const platform of ["darwin", "linux"]) {
      expect(
        npmCommand(["test"], {
          platform,
          env: {},
          execPath: "/usr/bin/node",
          exists: () => true,
        }),
      ).toEqual({ command: "npm", args: ["test"] });
    }
  });
});

/**
 * The rule, not the one caller: no helper script may start npm or npx by
 * name, because that is what fails on Windows. Both go through
 * npmCommand.
 */
describe("helper scripts start npm through npmCommand", () => {
  const repoRoot = resolve(__dirname, "../../..");
  const scripts = [
    "scripts/test-with-rebuild.cjs",
    "packages/app/scripts/check-native-abi.cjs",
  ];

  for (const script of scripts) {
    it(`${script} uses npm-command.cjs and never spawns "npm" or "npx"`, () => {
      const source = readFileSync(resolve(repoRoot, script), "utf8");
      expect(source).toMatch(/require\([^)]*npm-command\.cjs["']\)/);
      expect(source).not.toMatch(/spawn(Sync)?\(\s*["']npx?(\.cmd)?["']/);
    });
  }
});
