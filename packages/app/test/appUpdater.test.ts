/**
 * Tests for how update failures are described to the user.
 *
 * The state machine itself is event plumbing around electron-updater
 * and is only meaningful against a real feed, which is what the
 * two-version acceptance test covers. What IS worth pinning down here
 * is the translation of an error into something a person reads,
 * because two of the three cases are not errors at all:
 *
 *   - a build with no update channel is a fact about the build, not a
 *     fault, and must not show a red error the user cannot act on
 *   - being offline is normal on a laptop and says nothing about the
 *     app being broken
 *
 * Get those wrong and every Community user, and everyone on a train,
 * sees a failure message.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { isPackaged: true },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: { handle: vi.fn() },
}));

vi.mock("electron-updater", () => ({
  default: {
    autoUpdater: {
      on: vi.fn(),
      checkForUpdates: vi.fn(),
      quitAndInstall: vi.fn(),
      autoDownload: false,
      autoInstallOnAppQuit: false,
    },
  },
}));

const { describeUpdateError, isCriticalUpdate, makeFileLogger, redactHome } =
  await import("../src/main/appUpdater.js");

describe("describeUpdateError", () => {
  it("treats a missing update channel as unsupported, not an error", () => {
    const s = describeUpdateError(
      new Error("ENOENT: no such file or directory, open 'app-update.yml'"),
    );
    expect(s.kind).toBe("unsupported");
  });

  it("says something a person can act on when the network is down", () => {
    for (const msg of [
      "getaddrinfo ENOTFOUND bskriver-releases.s3.fr-par.scw.cloud",
      "connect ECONNREFUSED 1.2.3.4:443",
      "getaddrinfo EAI_AGAIN example",
    ]) {
      const s = describeUpdateError(new Error(msg));
      expect(s.kind).toBe("error");
      // No hostnames, no error codes - the user's move is the same in
      // all three cases: check the connection.
      if (s.kind === "error") {
        expect(s.message).toContain("connection");
        expect(s.message).not.toContain("ENOTFOUND");
      }
    }
  });

  it("passes an unexpected failure through rather than hiding it", () => {
    const s = describeUpdateError(new Error("sha512 checksum mismatch"));
    expect(s.kind).toBe("error");
    if (s.kind === "error") expect(s.message).toContain("sha512");
  });

  it("survives something that is not an Error", () => {
    expect(describeUpdateError("plain string").kind).toBe("error");
    expect(describeUpdateError(undefined).kind).toBe("error");
  });
});

describe("the state a build starts in (Task 128)", () => {
  // Both "unsupported" reasons are knowable at startup without any
  // network. Leaving them to be DISCOVERED by a failing check 20
  // seconds later meant the About panel described automatic updating
  // to a build that has none, for the whole of that window.
  const originalResourcesPath = process.resourcesPath;

  function setResourcesPath(value: string | undefined): void {
    Object.defineProperty(process, "resourcesPath", {
      value,
      configurable: true,
      writable: true,
    });
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.resetModules();
    setResourcesPath(originalResourcesPath);
  });

  /** Boot the updater in a made-up build and report where it lands. */
  async function initIn(opts: {
    packaged: boolean;
    channelFile: boolean;
  }): Promise<{ state: string; timers: number }> {
    vi.useFakeTimers();
    vi.resetModules();
    setResourcesPath("/fake/Resources");
    vi.doMock("electron", () => ({
      app: {
        isPackaged: opts.packaged,
        getPath: () => os.tmpdir(),
        getVersion: () => "1.2.0",
      },
      BrowserWindow: { getAllWindows: () => [] },
      ipcMain: { handle: vi.fn() },
    }));
    vi.doMock("electron-updater", () => ({
      default: {
        autoUpdater: {
          on: vi.fn(),
          checkForUpdates: vi.fn(),
          quitAndInstall: vi.fn(),
          autoDownload: false,
          autoInstallOnAppQuit: false,
        },
      },
    }));
    vi.doMock("node:fs", async (orig) => ({
      ...(await orig<typeof import("node:fs")>()),
      existsSync: () => opts.channelFile,
    }));

    const mod = await import("../src/main/appUpdater.js");
    mod.initAppUpdater();
    const s = mod.getUpdateState();
    return {
      state: s.kind === "unsupported" ? `unsupported:${s.reason}` : s.kind,
      timers: vi.getTimerCount(),
    };
  }

  it("a packaged build with no app-update.yml says so at once", async () => {
    const r = await initIn({ packaged: true, channelFile: false });
    expect(r.state).toBe("unsupported:noChannel");
    // And it does not sit waiting to fail a check it cannot pass.
    expect(r.timers).toBe(0);
  });

  it("a development run says so at once", async () => {
    const r = await initIn({ packaged: false, channelFile: false });
    expect(r.state).toBe("unsupported:dev");
    expect(r.timers).toBe(0);
  });

  it("a build WITH a channel is untouched and still schedules checks", async () => {
    const r = await initIn({ packaged: true, channelFile: true });
    // Nothing is claimed before the first check has anything to say.
    expect(r.state).toBe("idle");
    // The delayed first check plus the recurring one.
    expect(r.timers).toBe(2);
  });
});

/* ------------------------------------------------------------------ */
/* Card 212 - Windows installs only when the user asks                 */
/* ------------------------------------------------------------------ */

/**
 * electron-updater's own parser for latest.yml, required straight from
 * the package so `vi.mock("electron-updater")` above does not replace
 * it. This is the function both providers call: GenericProvider.js
 * (bskriver's bucket) and GitHubProvider.js (Community's GitHub
 * Release).
 */
const realRequire = createRequire(import.meta.url);
const { parseUpdateInfo } = realRequire(
  "electron-updater/out/providers/Provider.js",
) as {
  parseUpdateInfo: (raw: string, file: string, url: unknown) => unknown;
};

const FEED = `version: 1.2.1
files:
  - url: bskriver-1.2.1-x64.exe
    sha512: abc
    size: 100
path: bskriver-1.2.1-x64.exe
sha512: abc
releaseDate: '2026-12-15T10:00:00.000Z'
`;

describe("the critical marking in latest.yml (card 212, 2B)", () => {
  it("reaches the app through electron-updater's own parser", () => {
    const info = parseUpdateInfo(`${FEED}critical: true\n`, "latest.yml", "");
    expect(isCriticalUpdate(info)).toBe(true);
  });

  it("is absent in an ordinary feed, which means not critical", () => {
    const info = parseUpdateInfo(FEED, "latest.yml", "");
    expect(isCriticalUpdate(info)).toBe(false);
  });

  it("survives the CRLF line endings the Windows build writes", () => {
    const crlf = `${FEED}critical: true\n`.replace(/\n/g, "\r\n");
    expect(isCriticalUpdate(parseUpdateInfo(crlf, "latest.yml", ""))).toBe(
      true,
    );
  });

  it("counts only the boolean true - a typo never takes the skip away", () => {
    for (const v of ['"true"', "yes", "1", "false", "TRUE-ish"]) {
      const info = parseUpdateInfo(`${FEED}critical: ${v}\n`, "latest.yml", "");
      expect(isCriticalUpdate(info)).toBe(false);
    }
    expect(isCriticalUpdate(null)).toBe(false);
    expect(isCriticalUpdate(undefined)).toBe(false);
  });
});

describe("install at quit per platform (card 212)", () => {
  const originalPlatform = process.platform;
  const originalResourcesPath = process.resourcesPath;

  function setProp(name: "platform" | "resourcesPath", value: unknown): void {
    Object.defineProperty(process, name, {
      value,
      configurable: true,
      writable: true,
    });
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.resetModules();
    setProp("platform", originalPlatform);
    setProp("resourcesPath", originalResourcesPath);
  });

  /** Boot a packaged build with a channel on `platform`, and hand back
   *  the updater mock plus the event handlers it registered. */
  async function boot(platform: string) {
    vi.useFakeTimers();
    vi.resetModules();
    setProp("platform", platform);
    setProp("resourcesPath", "/fake/Resources");
    const handlers = new Map<string, (...a: unknown[]) => void>();
    const autoUpdater = {
      on: vi.fn((ev: string, fn: (...a: unknown[]) => void) => {
        handlers.set(ev, fn);
      }),
      checkForUpdates: vi.fn(),
      quitAndInstall: vi.fn(),
      autoDownload: false,
      autoInstallOnAppQuit: "untouched" as unknown,
      logger: null as unknown,
    };
    vi.doMock("electron", () => ({
      app: {
        isPackaged: true,
        getPath: () => os.tmpdir(),
        getVersion: () => "1.2.0",
      },
      BrowserWindow: { getAllWindows: () => [] },
      ipcMain: { handle: vi.fn() },
    }));
    vi.doMock("electron-updater", () => ({ default: { autoUpdater } }));
    vi.doMock("node:fs", async (orig) => ({
      ...(await orig<typeof import("node:fs")>()),
      existsSync: () => true,
    }));
    const mod = await import("../src/main/appUpdater.js");
    mod.initAppUpdater();
    return { mod, autoUpdater, handlers };
  }

  it("Windows does NOT install at quit", async () => {
    const { autoUpdater } = await boot("win32");
    expect(autoUpdater.autoInstallOnAppQuit).toBe(false);
  });

  it("macOS still installs at quit, unchanged", async () => {
    const { autoUpdater } = await boot("darwin");
    expect(autoUpdater.autoInstallOnAppQuit).toBe(true);
  });

  it("a downloaded update carries the critical marking into the state", async () => {
    const { mod, handlers } = await boot("win32");
    handlers.get("update-downloaded")!({ version: "1.2.1", critical: true });
    expect(mod.getUpdateState()).toEqual({
      kind: "ready",
      version: "1.2.1",
      critical: true,
    });
    handlers.get("update-downloaded")!({ version: "1.2.2" });
    expect(mod.getUpdateState()).toEqual({
      kind: "ready",
      version: "1.2.2",
      critical: false,
    });
  });

  it("a failed check does not take a downloaded update away", async () => {
    // On Windows the card and the toolbar button live as long as the
    // state says "ready". Going offline must not hide an installer that
    // is still on disk.
    const { mod, handlers } = await boot("win32");
    handlers.get("update-downloaded")!({ version: "1.2.1" });
    handlers.get("error")!(new Error("getaddrinfo ENOTFOUND example"));
    expect(mod.getUpdateState().kind).toBe("ready");
  });

  it("an error before anything was downloaded is still an error", async () => {
    const { mod, handlers } = await boot("win32");
    handlers.get("error")!(new Error("sha512 checksum mismatch"));
    expect(mod.getUpdateState().kind).toBe("error");
  });

  it("gives electron-updater a file logger", async () => {
    const { autoUpdater } = await boot("win32");
    expect(autoUpdater.logger).not.toBeNull();
    expect(typeof (autoUpdater.logger as { info: unknown }).info).toBe(
      "function",
    );
  });
});

describe("the updater log file (card 212, 2D)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0))
      fs.rmSync(d, { recursive: true, force: true });
  });

  it("replaces the home folder with ~ on both platforms", () => {
    expect(
      redactHome(
        "Downloading to /Users/tore/Library/Caches/x.zip",
        "/Users/tore",
      ),
    ).toBe("Downloading to ~/Library/Caches/x.zip");
    // Windows: either case, either slash.
    expect(
      redactHome(
        "Installer at c:\\users\\Tore\\AppData\\Local\\x.exe and C:/Users/Tore/y",
        "C:\\Users\\Tore",
      ),
    ).toBe("Installer at ~\\AppData\\Local\\x.exe and ~/y");
  });

  it("does not cut a longer folder name in half", () => {
    expect(redactHome("/Users/tore2/file", "/Users/tore")).toBe(
      "/Users/tore2/file",
    );
  });

  it("writes timestamped lines without the user's name", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "updlog-"));
    dirs.push(dir);
    const file = path.join(dir, "logs", "updater.log");
    const logger = makeFileLogger(
      file,
      "/Users/tore",
      () => new Date("2026-12-03T14:00:00.000Z"),
    );
    logger.info("Update for version 1.2.1 is downloaded at /Users/tore/x.exe");
    // An Error is logged with its stack, which holds paths too.
    const err = new Error("boom");
    err.stack = "Error: boom\n    at /Users/tore/app/main.js:1:1";
    logger.error(err);
    const text = fs.readFileSync(file, "utf8");
    expect(text).toContain(
      "2026-12-03T14:00:00.000Z info  Update for version 1.2.1 is downloaded at ~/x.exe",
    );
    expect(text).toContain("error Error: boom\n    at ~/app/main.js:1:1");
    expect(text).not.toContain("/Users/tore");
  });

  it("never throws when the file cannot be written", () => {
    const logger = makeFileLogger("/dev/null/nope/updater.log", "/Users/tore");
    expect(() => logger.warn("x")).not.toThrow();
  });
});
