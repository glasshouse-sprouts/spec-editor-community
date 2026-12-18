/** @vitest-environment jsdom */
/**
 * Card 219 - the search field on the full <App /> with a real file, in
 * the installed app. It starts as an icon button; the button or
 * Ctrl/Cmd+F unfolds the field (second approved mockup). Typing lists the
 * hits as in the approved mockup, a click opens the section and folds
 * the field, Esc folds it.
 * The query never reaches the page title or the address.
 *
 * Card 225: opening a hit makes App scroll the section into view on the
 * next animation frame. jsdom has no scrollIntoView, so that frame threw
 * "scrollIntoView is not a function" - but only when it fired before the
 * test had ended and unmounted App, which made the full run fail now and
 * then. The tests stub scrollIntoView and wait for the scroll.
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
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { App } from "../src/renderer/src/App.js";
import en from "../src/renderer/src/i18n/messages.en.json";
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

/** Every element App asked to scroll into view (card 225). */
const scrolledTo: Element[] = [];
const ownScrollIntoView = Object.getOwnPropertyDescriptor(
  Element.prototype,
  "scrollIntoView",
);

beforeAll(() => {
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolledTo.push(this);
  };
});

afterAll(() => {
  if (ownScrollIntoView) {
    Object.defineProperty(
      Element.prototype,
      "scrollIntoView",
      ownScrollIntoView,
    );
  } else {
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  }
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  scrolledTo.length = 0;
});

/** Wait for App to scroll the given section (or a match in it) into
 *  view, which it does on an animation frame after opening a hit. */
async function waitForScrollTo(sectionId: number): Promise<void> {
  await vi.waitFor(() => {
    expect(
      scrolledTo.some((el) => el.closest(`[data-section-id="${sectionId}"]`)),
    ).toBe(true);
  });
}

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

function field(): HTMLInputElement {
  return screen.getByRole("searchbox", { name: en["search.ariaLabel"] });
}

function searchButton(): HTMLElement {
  return screen.getByRole("button", { name: "Search (⌘F)" });
}

/** Unfold the field with the toolbar button. */
async function unfold(): Promise<void> {
  await act(async () => {
    fireEvent.click(searchButton());
  });
}

{
  const where = "installed app";

  describe(`search field, ${where}`, () => {
    it("starts as a button; Cmd+F unfolds and focuses the field; typing lists hits grouped per description", async () => {
      installBridge();
      await openShowoff();
      // Folded: only the icon button, no field.
      expect(searchButton().title).toBe("Search (⌘F)");
      expect(
        screen.queryByRole("searchbox", { name: en["search.ariaLabel"] }),
      ).toBeNull();
      await act(async () => {
        fireEvent.keyDown(window, { key: "f", metaKey: true });
      });
      expect(document.activeElement).toBe(field());
      fireEvent.change(field(), { target: { value: "afsnitstekst 2" } });
      const panel = document.querySelector(".search__panel")!;
      expect(panel.textContent).toContain("3 matches in 3 descriptions");
      const heads = [...panel.querySelectorAll(".search__group-head")].map(
        (e) => e.textContent,
      );
      expect(heads).toEqual([
        "Work area · WA-01 Arbejdsbeskrivelse A · 1 match",
        "Work area · WA-02 Arbejdsbeskrivelse B · 1 match",
        "Work area · WA-03 Paradigme · 1 match",
      ]);
      const first = panel.querySelector(".search__hit")!;
      expect(first.querySelector(".search__hit-title")!.textContent).toBe(
        "1.2 Afsnit 2",
      );
      expect(first.querySelector(".search__mark")!.textContent).toBe(
        "afsnitstekst 2",
      );
      expect(document.title).not.toContain("afsnitstekst");
      expect(window.location.href).not.toContain("afsnitstekst");
    });

    it("the button unfolds the field; a click on a hit opens its section and folds the field", async () => {
      installBridge();
      await openShowoff();
      await unfold();
      expect(document.activeElement).toBe(field());
      fireEvent.change(field(), { target: { value: "afsnitstekst 2" } });
      const hits = document.querySelectorAll<HTMLElement>(".search__hit");
      await act(async () => {
        fireEvent.click(hits[1]!);
      });
      expect(document.querySelector(".search__panel")).toBeNull();
      // Folded again, with a green edge: the query is still there.
      expect(
        screen.queryByRole("searchbox", { name: en["search.ariaLabel"] }),
      ).toBeNull();
      expect(searchButton().classList.contains("has-query")).toBe(true);
      // Work area B's section 5 ("Afsnit 2") is now on screen.
      expect(document.querySelector('[data-section-id="5"]')).not.toBeNull();
      await waitForScrollTo(5);
      expect(
        document.querySelector(
          ".tab-bar__tab.is-active, [aria-selected='true']",
        )?.textContent ?? "",
      ).toContain("Arbejdsbeskrivelse B");
    });

    it("arrows move; Esc folds and keeps the query; Enter opens the active hit", async () => {
      installBridge();
      await openShowoff();
      await unfold();
      // Four hits: section 3 of Bygningsdel A, 6 of B, 9 of C, 12 of D.
      // The first is active; ArrowDown moves to the second (section 6).
      fireEvent.change(field(), { target: { value: "bdb-tekst 3" } });
      fireEvent.keyDown(field(), { key: "ArrowDown" });
      expect(
        document
          .querySelector(".search__hit.is-active")!
          .closest(".search__group")!
          .querySelector(".search__group-head")!.textContent,
      ).toContain("Bygningsdel B");
      expect(
        document.querySelector(".search__hit.is-active .search__hit-title")!
          .textContent,
      ).toBe("3 BDB-afsnit 3");
      fireEvent.keyDown(field(), { key: "Escape" });
      expect(document.querySelector(".search__panel")).toBeNull();
      expect(
        screen.queryByRole("searchbox", { name: en["search.ariaLabel"] }),
      ).toBeNull();
      expect(searchButton().classList.contains("has-query")).toBe(true);
      // Unfolding again keeps the query and its hits.
      await unfold();
      expect(field().value).toBe("bdb-tekst 3");
      fireEvent.keyDown(field(), { key: "Enter" });
      await act(async () => {});
      expect(document.querySelector('[data-section-id="6"]')).not.toBeNull();
      await waitForScrollTo(6);
    });

    it("one letter asks for more; no match says so", async () => {
      installBridge();
      await openShowoff();
      await unfold();
      fireEvent.change(field(), { target: { value: "a" } });
      expect(document.querySelector(".search__summary")!.textContent).toContain(
        "Type at least 2 characters",
      );
      fireEvent.change(field(), { target: { value: "findes-ikke" } });
      expect(document.querySelector(".search__summary")!.textContent).toContain(
        "No matches",
      );
    });

    it("the clear button empties and folds; a click outside folds", async () => {
      installBridge();
      await openShowoff();
      await unfold();
      fireEvent.change(field(), { target: { value: "afsnitstekst" } });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
      });
      expect(
        screen.queryByRole("searchbox", { name: en["search.ariaLabel"] }),
      ).toBeNull();
      expect(searchButton().classList.contains("has-query")).toBe(false);
      await unfold();
      expect(field().value).toBe("");
      await act(async () => {
        fireEvent.mouseDown(document.body);
      });
      expect(
        screen.queryByRole("searchbox", { name: en["search.ariaLabel"] }),
      ).toBeNull();
    });
  });
}
