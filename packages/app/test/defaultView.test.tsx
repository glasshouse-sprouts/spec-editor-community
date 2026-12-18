/** @vitest-environment jsdom */
/**
 * Default view (card 218): Print layout and a collapsed left menu are
 * the default in the installed app. A user with a saved choice after
 * the one-time move keeps it. Tested on the full <App /> with a real
 * file, both ways.
 */
import { resolve } from "node:path";

import { openMoliospec, readMoliospec } from "@molio2-editor/core";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import React from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { App } from "../src/renderer/src/App.js";
import {
  LAYOUT_MODE_DEFAULT_V2_KEY,
  LAYOUT_MODE_KEY,
} from "../src/renderer/src/layoutModePrefs.js";
import {
  SIDEBAR_COLLAPSED_KEY,
  SIDEBAR_DEFAULT_V2_KEY,
} from "../src/renderer/src/sidebarPrefs.js";
import type { FilePayload } from "../src/shared/ipc.js";
import { buildFilePayload } from "../src/shared/buildFilePayload.js";

void React;

const SHOWOFF = resolve(
  __dirname,
  "../../../0900 Examples/synthetic-showoff-project.moliospec",
);
const PATH = "local:1/synthetic-showoff-project.moliospec";

let payload: FilePayload;

beforeAll(async () => {
  const h = await openMoliospec(SHOWOFF, { migrate: true });
  try {
    payload = buildFilePayload(readMoliospec(h), {
      path: PATH,
      mtimeMs: 1,
      migration: h.migration,
    });
  } finally {
    await h.close();
  }
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/** Bridge without `prefs`, so the app uses jsdom's localStorage. */
function installBridge(): void {
  const known: Record<string, unknown> = {
    platform: "darwin",
    setDirty: vi.fn(),
    openFileDialog: vi.fn(async () => PATH),
    openFile: vi.fn(async () => structuredClone(payload)),
  };
  (window as unknown as { molio: unknown }).molio = new Proxy(known, {
    get(target, key: string) {
      if (key in target) return target[key];
      if (key === "prefs") return undefined;
      const fn = key.startsWith("on")
        ? vi.fn(() => () => undefined)
        : vi.fn(() => new Promise(() => {}));
      target[key] = fn;
      return fn;
    },
  });
}

async function openShowoff(): Promise<void> {
  render(<App />);
  await act(async () => {
    fireEvent.click(screen.getAllByRole("button", { name: /open/i })[0]!);
  });
  await screen.findAllByText("Syntetisk testprojekt");
}

function printPressed(): string | null {
  return document
    .querySelector(".btn-print-toggle")!
    .getAttribute("aria-pressed");
}

{
  const where = "installed app";

  describe(`default view, ${where}`, () => {
    it("empty prefs: Print layout and a collapsed left menu", async () => {
      installBridge();
      await openShowoff();
      expect(printPressed()).toBe("true");
      expect(localStorage.getItem(LAYOUT_MODE_KEY)).toBe("print");
      expect(localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBe("true");
    });

    it("old default stored (web, expanded), not yet moved: moved once", async () => {
      localStorage.setItem(LAYOUT_MODE_KEY, "web");
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, "false");
      installBridge();
      await openShowoff();
      expect(printPressed()).toBe("true");
      expect(localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBe("true");
    });

    it("saved choice after the move (web, expanded): the user's own choice", async () => {
      localStorage.setItem(LAYOUT_MODE_DEFAULT_V2_KEY, "true");
      localStorage.setItem(SIDEBAR_DEFAULT_V2_KEY, "true");
      localStorage.setItem(LAYOUT_MODE_KEY, "web");
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, "false");
      installBridge();
      await openShowoff();
      expect(printPressed()).toBe("false");
      // Off the Project tab the menu follows the saved flag: open a work
      // area from the (expanded) menu and the menu is still expanded.
      const node = screen.getAllByText(/Arbejdsbeskrivelse A$/)[0]!;
      await act(async () => {
        fireEvent.click(node);
        fireEvent.doubleClick(node);
      });
      expect(document.querySelector(".sidebar__filter")).not.toBeNull();
      expect(localStorage.getItem(LAYOUT_MODE_KEY)).toBe("web");
      expect(localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBe("false");
    });
  });
}
