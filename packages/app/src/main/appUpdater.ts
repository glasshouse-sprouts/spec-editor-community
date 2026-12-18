/**
 * Automatic updates.
 *
 * The app checks the release feed and downloads a new version in the
 * background. The app edits files, and a restart in the middle of an
 * unsaved change is the worst thing an update could do to someone. So
 * nothing here ever restarts the app on its own.
 *
 * How the new version gets installed differs per platform (card 212):
 *
 *   - macOS: the next time the user quits, as before.
 *   - Windows: only when the user presses "Restart and install now".
 *     The quiet install at quit runs without administrator rights, and
 *     in a per-machine installation (Program Files) it failed with
 *     "The specified path does not exist" - nothing installed, nobody
 *     told. The renderer shows a card when an update is ready, and a
 *     toolbar button until the user installs or skips it.
 *     See `installsOnQuit` in shared/ipc.ts.
 *
 * Restarting into the update is refused while there are unsaved edits,
 * on both platforms.
 *
 * A release can be marked critical in the feed (`critical: true` at
 * the top of latest.yml). A critical update cannot be skipped. See
 * `isCriticalUpdate` below and docs/RELEASE_PROCEDURE.md.
 *
 * What runs when
 * --------------
 * A check on startup, delayed a little so it does not compete with
 * opening a file, and then once every few hours for the sort of
 * session that stays open all week. Downloading is automatic;
 * installing is not.
 *
 * Where the feed comes from
 * -------------------------
 * `app-update.yml`, written into the app at build time from the
 * `publish` block in electron-builder.yml. Nothing here names a URL,
 * which is deliberate: an app should not be able to disagree with the
 * build it came from about where its updates live.
 *
 * A build with no publish block has no `app-update.yml`, and
 * electron-updater throws when it looks for one. That is not a
 * failure - it is a build without an update channel - so it becomes
 * the `unsupported` state and the UI can say so plainly instead of
 * showing an error nobody can act on.
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { app, BrowserWindow, ipcMain } from "electron";
// electron-updater ships CommonJS. A named import fails at runtime in
// an ESM main process ("does not provide an export named"), so take
// the default export and destructure it here.
import electronUpdater from "electron-updater";

import {
  Channels,
  installsOnQuit,
  type InstallUpdateResult,
  type UpdateState,
} from "../shared/ipc.js";

import { getDirty } from "./handlers/dirtyState.js";

const { autoUpdater } = electronUpdater;

/** Wait this long after startup before the first check. Long enough
 *  that opening a file, restoring a session and starting the local
 *  listener are all done first. */
const FIRST_CHECK_DELAY_MS = 20_000;

/** And then this often, for sessions that stay open for days. */
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** Name of the log file, in the app's log folder (card 212, 2D). */
const LOG_FILE_NAME = "updater.log";

/** Past this size the log is moved to `updater.old.log` and started
 *  over, so it can never grow without bound. Updates are rare; a
 *  megabyte holds months of them. */
const LOG_MAX_BYTES = 1024 * 1024;

let state: UpdateState = { kind: "idle" };

/**
 * The last update that finished downloading, kept apart from `state`.
 *
 * On Windows the downloaded update waits for the user, and the card
 * and toolbar button that offer it live as long as the state says
 * "ready". A later check that fails - the laptop went offline - must
 * not wipe that out: the installer is still on disk and still
 * installable. So a failed check falls back to this.
 */
let downloaded: Extract<UpdateState, { kind: "ready" }> | null = null;

/** Where the updater writes, once `initAppUpdater` has set it up. */
type UpdaterLogger = {
  info(message?: unknown): void;
  warn(message?: unknown): void;
  error(message?: unknown): void;
  debug(message: string): void;
};
let log: UpdaterLogger | null = null;

/** Tell every open window where we are. Cheap, and it means a panel
 *  opened halfway through a download shows the truth. */
function setState(next: UpdateState): void {
  state = next;
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(Channels.updateStateChanged, next);
  }
}

export function getUpdateState(): UpdateState {
  return state;
}

/**
 * Turn whatever electron-updater threw into something a person can
 * read, and recognise the one "error" that is not an error.
 *
 * Exported for tests.
 */
export function describeUpdateError(err: unknown): UpdateState {
  const message = err instanceof Error ? err.message : String(err);
  // No app-update.yml: this build has no update channel. Not a fault,
  // and not something the user can fix.
  if (/app-update\.yml|ENOENT.*app-update/i.test(message)) {
    return { kind: "unsupported", reason: "noChannel" };
  }
  // Offline, DNS down, the bucket unreachable. Expected on a laptop in
  // a train; says nothing about the app being broken.
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|net::/i.test(message)) {
    return {
      kind: "error",
      message: "Could not reach the update server. Check your connection.",
    };
  }
  return { kind: "error", message };
}

/**
 * Is this update marked critical in the feed?
 *
 * electron-updater hands over the WHOLE parsed latest.yml, not just
 * the fields it knows: `parseUpdateInfo` (providers/Provider.js) is a
 * plain `js-yaml` load, the result is the `info` passed to
 * `update-available`, and `update-downloaded` gets `{...updateInfo,
 * downloadedFile}` (AppUpdater.js, `executeDownload`). Both feeds go
 * through it: GenericProvider for bskriver's bucket, GitHubProvider
 * for Community's GitHub Release.
 *
 * Only the literal boolean `true` counts. Missing means not critical,
 * and so does anything else - `"yes"`, `"true"` in quotes, `1` - so a
 * typo in the feed can never take the "skip this version" choice away
 * from users by accident.
 *
 * Exported for tests.
 */
export function isCriticalUpdate(info: unknown): boolean {
  return (
    typeof info === "object" &&
    info !== null &&
    (info as { critical?: unknown }).critical === true
  );
}

/**
 * Replace the user's home folder with `~` in a log line.
 *
 * The log is something a user may send us. electron-updater writes
 * full paths (the cache folder, the installer), and on both platforms
 * those start with the home folder, which carries the user's name.
 * Matched without regard to case and slash direction, because Windows
 * paths come in both.
 *
 * Exported for tests.
 */
export function redactHome(line: string, home: string): string {
  if (!home) return line;
  const variants = new Set([home, home.replace(/\\/g, "/")]);
  let out = line;
  for (const v of variants) {
    const escaped = v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Only a whole folder name: "/Users/tor" must not eat the start
    // of "/Users/tore".
    out = out.replace(new RegExp(`${escaped}(?=$|[\\\\/\\s"'])`, "gi"), "~");
  }
  return out;
}

/**
 * A logger for electron-updater that appends to a file.
 *
 * Until card 212 the updater logged to the console only, which in a
 * packaged app goes nowhere. The Windows test then had nothing to read
 * when the install at quit failed. Now every line lands in
 * `updater.log` in the app's log folder.
 *
 * Never throws: a log that cannot be written must not take updating
 * down with it.
 *
 * Exported for tests.
 */
export function makeFileLogger(
  file: string,
  home: string,
  now: () => Date = () => new Date(),
): UpdaterLogger {
  const write = (level: string, message: unknown): void => {
    try {
      const text =
        message instanceof Error
          ? (message.stack ?? message.message)
          : String(message);
      const line = `${now().toISOString()} ${level} ${redactHome(text, home)}\n`;
      mkdirSync(dirname(file), { recursive: true });
      try {
        if (statSync(file).size > LOG_MAX_BYTES) {
          renameSync(file, file.replace(/\.log$/, ".old.log"));
        }
      } catch {
        // No file yet: nothing to rotate.
      }
      appendFileSync(file, line, "utf8");
    } catch {
      // Ignored on purpose, see above.
    }
  };
  return {
    info: (m) => write("info ", m),
    warn: (m) => write("warn ", m),
    error: (m) => write("error", m),
    debug: (m) => write("debug", m),
  };
}

/** Run a check, mapping every outcome onto the state machine. */
async function check(): Promise<UpdateState> {
  if (state.kind === "checking" || state.kind === "downloading") return state;
  // Nothing to install onto: in dev the app is not packaged, and
  // electron-updater refuses anyway. Reported as its own reason, not
  // as "this edition does not update itself" - that would be a plain
  // untruth about the released app, told to the one audience that
  // knows better.
  if (!app.isPackaged) {
    setState({ kind: "unsupported", reason: "dev" });
    return state;
  }
  setState({ kind: "checking" });
  try {
    const result = await autoUpdater.checkForUpdates();
    // `updateInfo` always comes back; whether it is NEWER is what
    // `downloadPromise` tells us - electron-updater only starts a
    // download when there is something to download.
    if (!result || !result.downloadPromise) {
      setState({ kind: "upToDate", checkedAt: Date.now() });
    }
    // The `update-available` / `download-progress` / `update-downloaded`
    // events below carry it from here.
  } catch (err) {
    log?.warn(`check failed: ${String(err)}`);
    setState(downloaded ?? describeUpdateError(err));
  }
  return state;
}

/**
 * The check that runs on a timer. Skipped while an update is waiting:
 * a check can only take the "ready" state away for a moment (it passes
 * through "checking"), and on Windows that state is what keeps the
 * card and the toolbar button on screen. The user can still check by
 * hand in the About panel.
 */
function scheduledCheck(): void {
  if (state.kind === "ready") return;
  void check();
}

/**
 * Restart into the downloaded version, if that is safe.
 *
 * Refused while the editor holds unsaved edits. The update stays on
 * disk either way: on macOS it installs on the next ordinary quit, on
 * Windows the card and the toolbar button keep offering it. Refusing
 * costs the user nothing and protects the one thing that cannot be
 * undone.
 */
function installNow(): InstallUpdateResult {
  if (state.kind !== "ready") return { kind: "notReady" };
  if (getDirty()) {
    log?.info("install now refused: unsaved changes");
    return { kind: "unsaved" };
  }
  log?.info(`install now: restarting into ${state.version}`);
  // `isSilent: false` on Windows shows the installer's progress rather
  // than a frozen desktop; `isForceRunAfter: true` brings the app back
  // up, which is what "restart" promises.
  setImmediate(() => autoUpdater.quitAndInstall(false, true));
  return { kind: "restarting" };
}

/**
 * Does this build have an update feed at all?
 *
 * electron-builder writes `app-update.yml` next to the app when a
 * `publish` block is configured, and electron-updater reads it at
 * runtime. No file, no channel - and that is knowable the instant the
 * app starts, without touching the network.
 *
 * Exported for tests.
 */
export function hasUpdateChannel(): boolean {
  const dir = process.resourcesPath;
  // Undefined outside a packaged app. Answering "no channel" is the
  // safe direction: it never claims an update path that is not there.
  if (!dir) return false;
  return existsSync(join(dir, "app-update.yml"));
}

/**
 * Wire up automatic updates. Call once, after `app.whenReady()`.
 */
export function initAppUpdater(): void {
  // Download without asking - it is background traffic and costs the
  // user nothing but bandwidth. INSTALLING without asking is what we
  // refuse to do.
  autoUpdater.autoDownload = true;
  // macOS: the new version is put in place when the app closes, so an
  // update never interrupts anything. Windows: never at quit, only when
  // the user asks (card 212) - see `installsOnQuit`.
  autoUpdater.autoInstallOnAppQuit = installsOnQuit(process.platform);

  // The event payloads are annotated with just the fields we read
  // rather than electron-updater's own types. Narrower, and it keeps
  // this file compiling across their type churn - we care about a
  // version string and a percentage, and nothing else.
  autoUpdater.on("update-available", (info: { version: string }) => {
    setState({ kind: "available", version: info.version });
  });
  autoUpdater.on("update-not-available", () => {
    setState({ kind: "upToDate", checkedAt: Date.now() });
  });
  autoUpdater.on("download-progress", (p: { percent: number }) => {
    const version =
      state.kind === "available" || state.kind === "downloading"
        ? state.version
        : "";
    setState({
      kind: "downloading",
      version,
      percent: Math.round(p.percent),
    });
  });
  autoUpdater.on("update-downloaded", (info: { version: string }) => {
    downloaded = {
      kind: "ready",
      version: info.version,
      critical: isCriticalUpdate(info),
    };
    const how = autoUpdater.autoInstallOnAppQuit
      ? "will install on quit"
      : "waiting for the user";
    console.log(`[main] update downloaded, ${how}:`, info.version);
    log?.info(
      `update ${info.version} ready (critical: ${downloaded.critical}), ${how}`,
    );
    setState(downloaded);
  });
  autoUpdater.on("error", (err: unknown) => {
    setState(downloaded ?? describeUpdateError(err));
  });

  ipcMain.handle(Channels.getUpdateState, () => getUpdateState());
  ipcMain.handle(Channels.checkForUpdates, () => check());
  ipcMain.handle(Channels.installUpdateNow, () => installNow());

  // Say what this build IS before the first check, not 20 seconds
  // into the session (Task 128). Both unsupported reasons are known at
  // startup without any network: a development run is not packaged,
  // and a build with no channel has no app-update.yml beside it.
  //
  // Leaving the state on "idle" until a check failed meant the About
  // panel spent FIRST_CHECK_DELAY_MS explaining automatic updating to
  // a build that has none - and the About panel is the one place that
  // exists to tell the truth about updating.
  //
  // This adds a starting point; it does not change how the state
  // machine moves. check() keeps its own guards for the same two
  // cases, so a manual check still answers correctly on its own.
  if (!app.isPackaged) {
    setState({ kind: "unsupported", reason: "dev" });
    return;
  }
  if (!hasUpdateChannel()) {
    setState({ kind: "unsupported", reason: "noChannel" });
    return;
  }

  // Only a build that actually updates gets a log file - a development
  // run would otherwise write one next to the installed app's.
  try {
    log = makeFileLogger(join(app.getPath("logs"), LOG_FILE_NAME), homedir());
    autoUpdater.logger = log;
    log.info(
      `updater started: version ${app.getVersion()}, ${process.platform}, ` +
        `install on quit: ${autoUpdater.autoInstallOnAppQuit}`,
    );
  } catch (err) {
    console.warn("[main] updater log not available:", err);
  }

  setTimeout(() => void check(), FIRST_CHECK_DELAY_MS);
  setInterval(scheduledCheck, CHECK_INTERVAL_MS);
}
