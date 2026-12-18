/**
 * Card 229, point 8 — the "Unsaved changes" dialog was English in the
 * Danish app. Main shows it as a native message box when the window
 * closes or another file is opened over unsaved edits. It now reads
 * the user's language from the preferences and its texts from the
 * renderer's catalogues.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { beforeEach, describe, expect, it, vi } from "vitest";

const electronMock = vi.hoisted(() => ({
  app: {
    on: vi.fn(),
    requestSingleInstanceLock: vi.fn(() => true),
    quit: vi.fn(),
  },
  BrowserWindow: { getAllWindows: vi.fn((): unknown[] => []) },
  dialog: { showMessageBox: vi.fn(async () => ({ response: 2 })) },
  ipcMain: { handle: vi.fn() },
}));
const prefs = vi.hoisted(() => ({ value: {} as Record<string, string> }));

vi.mock("electron", () => electronMock);
vi.mock("../src/main/handlers/dirtyState.js", () => ({
  getDirty: () => true,
}));
vi.mock("../src/main/preferences.js", () => ({
  loadAllPrefs: () => ({ ...prefs.value }),
}));

const { unsavedChangesDialogOptions } =
  await import("../src/main/unsavedChangesDialog.js");
const { initOsFileOpen } = await import("../src/main/osFileOpen.js");

const DA = {
  buttons: ["Gem", "Kassér ændringer", "Annuller"],
  title: "Ugemte ændringer",
  message: "Du har ugemte ændringer.",
};
const EN = {
  buttons: ["Save", "Discard changes", "Cancel"],
  title: "Unsaved changes",
  message: "You have unsaved changes.",
};

describe("the Unsaved changes dialog follows the app's language (card 229, point 8)", () => {
  for (const reason of ["close", "openFile"] as const) {
    it(`${reason}, da: ${DA.buttons.join(" / ")}`, () => {
      const o = unsavedChangesDialogOptions(reason, { "molio.locale": "da" });
      expect(o).toMatchObject({ ...DA, defaultId: 0, cancelId: 2 });
      expect(o.detail).toMatch(/^(Vælg|Åbner)/);
    });
    it(`${reason}, en: ${EN.buttons.join(" / ")}`, () => {
      const o = unsavedChangesDialogOptions(reason, { "molio.locale": "en" });
      expect(o).toMatchObject({ ...EN, defaultId: 0, cancelId: 2 });
      expect(o.detail).toMatch(/^(Choose|Opening)/);
    });
  }

  it("is Danish when no language has been chosen yet", () => {
    expect(unsavedChangesDialogOptions("close", {})).toMatchObject(DA);
  });

  it("keeps the two explanations apart", () => {
    const p = { "molio.locale": "da" };
    expect(unsavedChangesDialogOptions("close", p).detail).toContain(
      "før vinduet lukker",
    );
    expect(unsavedChangesDialogOptions("openFile", p).detail).toContain(
      "Åbner du en anden fil",
    );
  });
});

describe("opening a file over unsaved edits shows the translated dialog (card 229, point 8)", () => {
  let openFile: (event: { preventDefault(): void }, path: string) => void;

  beforeEach(() => {
    vi.clearAllMocks();
    const win = {
      isMinimized: () => false,
      restore: vi.fn(),
      show: vi.fn(),
      focus: vi.fn(),
      webContents: { isLoading: () => false, send: vi.fn() },
    };
    electronMock.BrowserWindow.getAllWindows.mockReturnValue([win]);
    initOsFileOpen();
    const call = electronMock.app.on.mock.calls.find(
      (c: unknown[]) => c[0] === "open-file",
    ) as unknown as [string, typeof openFile];
    openFile = call[1];
  });

  for (const [locale, expected] of [
    ["da", DA],
    ["en", EN],
  ] as const) {
    it(`${locale}: ${expected.title}`, async () => {
      prefs.value = { "molio.locale": locale };
      openFile({ preventDefault: () => {} }, "/tmp/other.moliospec");
      await vi.waitFor(() =>
        expect(electronMock.dialog.showMessageBox).toHaveBeenCalled(),
      );
      const calls = electronMock.dialog.showMessageBox.mock
        .calls as unknown as Array<[unknown, Record<string, unknown>]>;
      expect(calls[0]![1]).toMatchObject(expected);
    });
  }
});

describe("no main-process dialog hard-codes the English texts (card 229, point 8)", () => {
  it("no code line in src/main quotes Unsaved changes or Discard changes", () => {
    const mainDir = fileURLToPath(new URL("../src/main", import.meta.url));
    const hits: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.tsx?$/.test(entry.name)) {
          const lines = readFileSync(full, "utf8").split("\n");
          lines.forEach((line, i) => {
            const code = line.trim();
            if (code.startsWith("*") || code.startsWith("//")) return;
            if (/["'`](Unsaved changes|Discard changes)/.test(code)) {
              hits.push(`${full.slice(mainDir.length + 1)}:${i + 1}`);
            }
          });
        }
      }
    };
    walk(mainDir);
    expect(hits).toEqual([]);
  });
});
