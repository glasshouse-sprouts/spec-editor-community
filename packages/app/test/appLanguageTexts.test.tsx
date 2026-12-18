/** @vitest-environment jsdom */
/**
 * Card 229 — texts that stayed English in the Danish app.
 *
 *   - Points 2 and 9: the recent-projects list on the Welcome screen
 *     showed "16 min ago" / "9 Oct 2026". It now follows the app's
 *     language; the exact Danish time stays in the hover tooltip
 *     (card 144).
 *   - Point 10: the export dialog showed "[No contract]". It now shows
 *     the app's language.
 *   - Point 8 is main's native dialog; see unsavedChangesDialog.test.ts.
 *     The agreement test for the language key it reads is here, because
 *     it needs the renderer's own store.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it } from "vitest";

import {
  BatchExportModal,
  type BatchExportModalProps,
} from "../src/renderer/src/BatchExportModal.js";
import { formatInstant } from "../src/renderer/src/dateHelpers.js";
import {
  emptySelection,
  type ExportTree,
} from "../src/renderer/src/exportTree.js";
import { setLocale, type Locale } from "../src/renderer/src/i18n/i18n.js";
import { formatTimeAgo } from "../src/renderer/src/timeAgo.js";
import { WelcomeScreen } from "../src/renderer/src/WelcomeScreen.js";
import { localeFromPrefs } from "../src/main/unsavedChangesDialog.js";

void React;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Noon UTC, so the calendar day is the same in every zone from -11 to +11. */
const NOW = Date.UTC(2026, 10, 4, 12, 0, 0);

afterEach(() => {
  cleanup();
  delete (window as unknown as { molio?: unknown }).molio;
  setLocale("en");
});

const noop = (): void => {};

describe("recent projects show their time in the app's language (card 229, points 2 and 9)", () => {
  const cases: Array<[string, number, string, string]> = [
    ["just now", NOW - 30 * 1000, "lige nu", "just now"],
    ["minutes", NOW - 16 * MINUTE, "for 16 min. siden", "16 min ago"],
    ["hours", NOW - 1 * HOUR, "for 1 t. siden", "1 h ago"],
    ["yesterday", NOW - 1 * DAY, "i går", "yesterday"],
    ["days", NOW - 3 * DAY, "for 3 dage siden", "3 days ago"],
    ["older date", Date.UTC(2026, 9, 9, 12), "9. okt. 2026", "9 Oct 2026"],
  ];
  for (const [name, openedAt, da, en] of cases) {
    it(`${name}, da: "${da}"`, () => {
      setLocale("da");
      expect(formatTimeAgo(openedAt, NOW)).toBe(da);
    });
    it(`${name}, en: "${en}"`, () => {
      setLocale("en");
      expect(formatTimeAgo(openedAt, NOW)).toBe(en);
    });
  }

  for (const locale of ["da", "en"] as Locale[]) {
    it(`the Welcome screen row uses it and keeps the exact time on hover, ${locale}`, () => {
      setLocale(locale);
      const openedAt = Date.now() - 16 * MINUTE;
      render(
        <WelcomeScreen
          recentFiles={[
            { path: "/tmp/hus.moliospec", projectName: "Hus", openedAt },
          ]}
          onOpenDialog={noop}
          onOpenPath={noop}
          onRemoveRecent={noop}
          onStartFromScratch={noop}
        />,
      );
      const label = locale === "da" ? "for 16 min. siden" : "16 min ago";
      const cell = screen.getByText(label);
      expect(cell.getAttribute("title")).toBe(formatInstant(openedAt));
    });
  }
});

/** One work area with no contract: the dialog's "[No contract]" group. */
const tree: ExportTree = {
  contractGroups: [
    {
      id: null,
      label: "[No contract]",
      workAreas: [{ id: 1, label: "Tømrer", workAreaType: 0, bdbs: [] }],
    },
  ],
  standaloneBdbs: [],
  controlPlans: [],
};

function renderExport(): void {
  const props = {
    tree,
    selection: emptySelection(),
    onSelectionChange: noop,
    includeCoverPage: true,
    onIncludeCoverPageChange: noop,
    compact: false,
    onCompactChange: noop,
    includeToc: false,
    onIncludeTocChange: noop,
    groupBy: "perSpec",
    onGroupByChange: noop,
    onCancel: noop,
    onExport: noop,
    status: { kind: "idle" },
    moliospecPath: "/tmp/hus.moliospec",
  } as unknown as BatchExportModalProps;
  render(<BatchExportModal {...props} />);
}

describe("the export dialog names the no-contract group in the app's language (card 229, point 10)", () => {
  const where: Array<[string, () => void]> = [["app", () => {}]];
  for (const [place, setup] of where) {
    it(`${place}, da: "[Ingen entreprise]"`, () => {
      setup();
      setLocale("da");
      renderExport();
      expect(screen.getByText("[Ingen entreprise]")).toBeTruthy();
      expect(screen.queryByText("[No contract]")).toBeNull();
    });
    it(`${place}, en: "[No contract]"`, () => {
      setup();
      setLocale("en");
      renderExport();
      expect(screen.getByText("[No contract]")).toBeTruthy();
    });
  }

  it("the filter matches the label the user sees, da", () => {
    setLocale("da");
    renderExport();
    fireEvent.change(screen.getByLabelText("Filtrér eksportelementer"), {
      target: { value: "ingen entreprise" },
    });
    expect(screen.getByText("[Ingen entreprise]")).toBeTruthy();
    expect(screen.getByText("Tømrer")).toBeTruthy();
  });
});

describe("main reads the language under the key the renderer writes (card 229, point 8)", () => {
  function storedPrefs(): Record<string, string> {
    const out: Record<string, string> = {};
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i)!;
      out[key] = window.localStorage.getItem(key)!;
    }
    return out;
  }

  it("da set in the renderer is da in main, and en is en", () => {
    setLocale("da");
    expect(localeFromPrefs(storedPrefs())).toBe("da");
    setLocale("en");
    expect(localeFromPrefs(storedPrefs())).toBe("en");
  });
});
