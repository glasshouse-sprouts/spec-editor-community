/** @vitest-environment jsdom */
/**
 * Card 212 - the "update ready" card and toolbar button on Windows.
 *
 * On Windows a downloaded update no longer installs itself at quit, so
 * this card is the ONLY way a user learns there is one. What is pinned
 * down here:
 *
 *   - Windows against macOS: macOS shows none of it;
 *   - ordinary against critical: a critical update has no "skip";
 *   - "Wait" turns the card into the toolbar button, and the button
 *     brings the card back;
 *   - "Skip this version" hides that version only - a newer one shows
 *     again, and a critical one ignores the skip;
 *   - unsaved changes: the main button says "Save first" and is off.
 */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { UpdateState } from "../src/shared/ipc.js";
import { installsOnQuit } from "../src/shared/ipc.js";
import {
  UpdateReadyButton,
  UpdateReadyCard,
  updateNoticeView,
} from "../src/renderer/src/UpdateNotice.js";
import {
  getSkippedVersion,
  setSkippedVersion,
} from "../src/renderer/src/updatePrefs.js";
import en from "../src/renderer/src/i18n/messages.en.json";
import da from "../src/renderer/src/i18n/messages.da.json";

void React;
afterEach(cleanup);

const ready = (version: string, critical = false): UpdateState => ({
  kind: "ready",
  version,
  critical,
});
const WIN = {
  installsOnQuit: false,
  waitedVersion: null,
  skippedVersion: null,
};

describe("installsOnQuit", () => {
  it("is false on Windows only", () => {
    expect(installsOnQuit("win32")).toBe(false);
    expect(installsOnQuit("darwin")).toBe(true);
    expect(installsOnQuit("linux")).toBe(true);
  });
});

describe("updateNoticeView", () => {
  it("shows the card on Windows when an update is ready", () => {
    expect(updateNoticeView(ready("1.2.1"), WIN)).toEqual({
      card: true,
      button: false,
      critical: false,
      version: "1.2.1",
    });
  });

  it("shows nothing on macOS, which installs at quit as before", () => {
    const v = updateNoticeView(ready("1.2.1"), {
      ...WIN,
      installsOnQuit: true,
    });
    expect(v.card).toBe(false);
    expect(v.button).toBe(false);
  });

  it("shows nothing until the download is finished", () => {
    for (const s of [
      { kind: "idle" },
      { kind: "available", version: "1.2.1" },
      { kind: "downloading", version: "1.2.1", percent: 50 },
      { kind: "error", message: "x" },
    ] as UpdateState[]) {
      const v = updateNoticeView(s, WIN);
      expect(v.card || v.button).toBe(false);
    }
  });

  it("'Wait' swaps the card for the toolbar button", () => {
    const v = updateNoticeView(ready("1.2.1"), {
      ...WIN,
      waitedVersion: "1.2.1",
    });
    expect(v.card).toBe(false);
    expect(v.button).toBe(true);
  });

  it("a newer version downloaded after 'Wait' brings the card back", () => {
    const v = updateNoticeView(ready("1.2.2"), {
      ...WIN,
      waitedVersion: "1.2.1",
    });
    expect(v.card).toBe(true);
    expect(v.button).toBe(false);
  });

  it("'Skip this version' hides that version, card and button both", () => {
    const v = updateNoticeView(ready("1.2.1"), {
      ...WIN,
      skippedVersion: "1.2.1",
    });
    expect(v.card || v.button).toBe(false);
  });

  it("a newer version than the skipped one shows again", () => {
    const v = updateNoticeView(ready("1.2.2"), {
      ...WIN,
      skippedVersion: "1.2.1",
    });
    expect(v.card).toBe(true);
  });

  it("a critical update ignores a skip stored for the same version", () => {
    const v = updateNoticeView(ready("1.2.1", true), {
      ...WIN,
      skippedVersion: "1.2.1",
    });
    expect(v.card).toBe(true);
    expect(v.critical).toBe(true);
  });
});

describe("UpdateReadyCard", () => {
  const props = {
    version: "1.2.1",
    critical: false,
    dirty: false,
    onRestart: () => {},
    onWait: () => {},
    onSkip: () => {},
  };

  it("offers all three choices for an ordinary update", () => {
    const onRestart = vi.fn();
    const onWait = vi.fn();
    const onSkip = vi.fn();
    render(<UpdateReadyCard {...props} {...{ onRestart, onWait, onSkip }} />);
    expect(screen.getByText(/Version 1.2.1 has been downloaded/)).toBeTruthy();
    fireEvent.click(screen.getByText(en["about.update.restart"]));
    fireEvent.click(screen.getByText(en["update.notice.wait"]));
    fireEvent.click(screen.getByText(en["update.notice.skip"]));
    expect(onRestart).toHaveBeenCalledOnce();
    expect(onWait).toHaveBeenCalledOnce();
    expect(onSkip).toHaveBeenCalledOnce();
  });

  it("has no 'skip' for a critical update", () => {
    render(<UpdateReadyCard {...props} critical />);
    expect(screen.getByText(en["update.notice.titleCritical"])).toBeTruthy();
    expect(screen.queryByText(en["update.notice.skip"])).toBeNull();
    expect(screen.getByText(en["about.update.restart"])).toBeTruthy();
    expect(screen.getByText(en["update.notice.wait"])).toBeTruthy();
  });

  it("says 'Save first', disabled, while there are unsaved changes", () => {
    const onRestart = vi.fn();
    render(<UpdateReadyCard {...props} dirty onRestart={onRestart} />);
    const b = screen.getByText(en["update.notice.saveFirst"]);
    expect((b as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(b);
    expect(onRestart).not.toHaveBeenCalled();
    expect(screen.getByText(en["update.notice.unsaved"])).toBeTruthy();
    expect(screen.queryByText(en["about.update.restart"])).toBeNull();
  });

  it("never mentions installing at quit", () => {
    const { container } = render(<UpdateReadyCard {...props} />);
    expect(container.textContent?.toLowerCase()).not.toContain("close the app");
  });
});

describe("UpdateReadyButton", () => {
  it("reopens the card when pressed", () => {
    const onOpen = vi.fn();
    render(
      <UpdateReadyButton version="1.2.1" critical={false} onOpen={onOpen} />,
    );
    fireEvent.click(screen.getByText(en["update.button.ready"]));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("says 'Important update' for a critical one", () => {
    render(<UpdateReadyButton version="1.2.1" critical onOpen={() => {}} />);
    expect(screen.getByText(en["update.button.critical"])).toBeTruthy();
  });
});

describe("the skipped version in preferences", () => {
  function mapStore() {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
    };
  }

  it("remembers one version and replaces it with the next", () => {
    const s = mapStore();
    expect(getSkippedVersion(s)).toBeNull();
    setSkippedVersion(s, "1.2.1");
    expect(getSkippedVersion(s)).toBe("1.2.1");
    setSkippedVersion(s, "1.2.2");
    expect(getSkippedVersion(s)).toBe("1.2.2");
  });

  it("does not throw when the store does", () => {
    const broken = {
      getItem: () => {
        throw new Error("x");
      },
      setItem: () => {
        throw new Error("x");
      },
    };
    expect(getSkippedVersion(broken)).toBeNull();
    expect(() => setSkippedVersion(broken, "1.2.1")).not.toThrow();
  });
});

describe("translations", () => {
  const keys = Object.keys(en).filter(
    (k) =>
      k.startsWith("update.") ||
      [
        "about.update.howManual",
        "about.update.readyManual",
        "about.update.readySkipped",
        "about.update.unsavedManual",
      ].includes(k),
  );

  it("has the Danish texts the owner approved", () => {
    const d = da as Record<string, string>;
    expect(d["update.notice.wait"]).toBe("Vent");
    expect(d["update.notice.skip"]).toBe("Ignorer denne version");
    expect(d["update.notice.saveFirst"]).toBe("Gem først");
    expect(d["update.button.ready"]).toBe("Opdatering klar");
    expect(d["about.update.restart"]).toBe("Genstart og installer nu");
  });

  // Windows test round 2 (2026-12-09): "Restart and install now" shows
  // the whole installer again (`--updated --force-run`, not `/S`). The
  // user picks the installation type again, and with "Run …" unticked
  // the app does not open. So the Windows texts must not promise that
  // it opens again, and must say the installer opens and which type to
  // choose.
  const WINDOWS_ONLY = [
    "update.notice.detail",
    "update.notice.detailCritical",
    "update.notice.unsaved",
    "about.update.howManual",
    "about.update.readyManual",
    "about.update.readySkipped",
    "about.update.unsavedManual",
  ];
  const langs = {
    da: {
      texts: da as Record<string, string>,
      reopen: /åbner igen|genstarte/i,
      installer: /installationsguiden/i,
      sameType: /samme installationstype som før/i,
    },
    en: {
      texts: en as Record<string, string>,
      reopen: /opens? again|reopen|restart/i,
      installer: /the installer opens/i,
      sameType: /same installation type as before/i,
    },
  };

  for (const [lang, l] of Object.entries(langs)) {
    it(`${lang}: no Windows text promises that the app opens again`, () => {
      for (const k of WINDOWS_ONLY) {
        expect(l.texts[k], k).not.toMatch(l.reopen);
      }
    });

    it(`${lang}: the card and the About panel say the installer opens and which type to pick`, () => {
      for (const k of [
        "update.notice.detail",
        "update.notice.detailCritical",
        "about.update.readyManual",
        "about.update.readySkipped",
      ]) {
        expect(l.texts[k], k).toMatch(l.installer);
        expect(l.texts[k], k).toMatch(l.sameType);
      }
    });
  }

  it("the rendered card says so too, ordinary and critical", () => {
    for (const critical of [false, true]) {
      const { container, unmount } = render(
        <UpdateReadyCard
          version="1.2.1"
          critical={critical}
          dirty={false}
          onRestart={() => {}}
          onWait={() => {}}
          onSkip={() => {}}
        />,
      );
      const text = container.textContent ?? "";
      expect(text).not.toMatch(/opens? again/i);
      expect(text).toMatch(/the installer opens/i);
      expect(text).toMatch(/same installation type as before/i);
      unmount();
    }
  });

  it("keeps the same placeholders in both languages", () => {
    expect(keys.length).toBeGreaterThan(10);
    for (const k of keys) {
      const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
      expect(ph((da as Record<string, string>)[k] ?? "")).toEqual(
        ph((en as Record<string, string>)[k]),
      );
    }
  });
});
