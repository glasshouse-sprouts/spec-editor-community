/**
 * npm-command - how our helper scripts start npm without a shell, on
 * macOS, Linux and Windows (cards 171 and 200).
 *
 * Used by scripts/test-with-rebuild.cjs (`npm test`) and by
 * packages/app/scripts/check-native-abi.cjs (`npm run dev`). Tested in
 * packages/app/test/npmCommand.test.ts.
 *
 * The problem: on Windows npm is `npm.cmd`, and spawning "npm" (or
 * "npx") without a shell fails with ENOENT. Spawning "npm.cmd" does not
 * help: since the fix for CVE-2024-27980 (Node 18.20.2, 20.12.2, all of
 * 22) Node refuses to spawn a .cmd or .bat file without `shell: true`
 * (EINVAL), and every Node version in `engines` has that fix. A shell is
 * what we want to avoid: it re-parses the arguments.
 *
 * So we run npm's own JavaScript entry point (npm-cli.js) with the Node
 * that runs the script, which works the same on every platform:
 *
 *   1. Under npm (`npm test`, `npm run dev`), npm puts the path of
 *      npm-cli.js in `npm_execpath`.
 *   2. Run directly with node on Windows, npm-cli.js is looked for where
 *      the Node installer puts it, next to node.exe.
 *   3. Otherwise plain "npm", which works on macOS and Linux.
 *
 * For what npx does, pass `["exec", "--", tool, ...]`: npx is
 * `npm exec`, so there is no need for a second entry point.
 */

"use strict";

const fs = require("node:fs");
const path = require("node:path");

/**
 * The command and arguments that start npm with `args`.
 *
 * @param {string[]} args  npm's arguments, e.g. ["rebuild", "better-sqlite3"]
 * @param {object} [host]  only for tests; defaults to this process
 * @returns {{ command: string, args: string[] }}
 */
function npmCommand(args, host = {}) {
  const env = host.env ?? process.env;
  const platform = host.platform ?? process.platform;
  const execPath = host.execPath ?? process.execPath;
  const exists = host.exists ?? fs.existsSync;

  const fromNpm = env.npm_execpath;
  if (fromNpm && /\.c?js$/.test(fromNpm)) {
    return { command: execPath, args: [fromNpm, ...args] };
  }

  if (platform === "win32") {
    const pathApi = path.win32;
    const besideNode = pathApi.join(
      pathApi.dirname(execPath),
      "node_modules",
      "npm",
      "bin",
      "npm-cli.js",
    );
    if (exists(besideNode)) {
      return { command: execPath, args: [besideNode, ...args] };
    }
  }

  return { command: "npm", args };
}

module.exports = { npmCommand };
