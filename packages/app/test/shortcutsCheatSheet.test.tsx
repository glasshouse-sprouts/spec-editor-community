/** @vitest-environment jsdom */
/**
 * The keyboard shortcuts sheet (Ctrl+/ or Cmd+/) lists the search
 * field's Ctrl+F / Cmd+F (card 219), worded as the search button is
 * (card 221): the button's label is the sheet's row label followed by
 * the shortcut in brackets, on Mac and on Windows, in both languages.
 */
import { cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { setLocale, t, type Locale } from "../src/renderer/src/i18n/i18n.js";
import { ShortcutsCheatSheet } from "../src/renderer/src/modals/ShortcutsCheatSheet.js";

void React;

afterEach(() => {
  cleanup();
  setLocale("en");
  delete (window as unknown as { molio?: unknown }).molio;
});

const CASES: ReadonlyArray<{ platform: string; combo: string }> = [
  { platform: "darwin", combo: "⌘F" },
  { platform: "win32", combo: "Ctrl+F" },
  { platform: "linux", combo: "Ctrl+F" },
];

describe("shortcuts sheet: search (card 221)", () => {
  for (const locale of ["da", "en"] as Locale[]) {
    for (const { platform, combo } of CASES) {
      it(`${locale}, ${platform}: lists search as ${combo}`, () => {
        setLocale(locale);
        (window as unknown as { molio: unknown }).molio = { platform };
        render(<ShortcutsCheatSheet onClose={() => undefined} />);

        const label = t("shortcuts.search");
        const row = screen.getByText(label).closest("tr");
        expect(row?.textContent).toBe(`${label}${combo}`);
        // Same wording as the search button's label and tooltip.
        expect(t("search.open", { shortcut: combo })).toBe(
          `${label} (${combo})`,
        );
      });
    }
  }
});
