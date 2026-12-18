/** @vitest-environment jsdom */
/**
 * The desktop's Reader mode (Settings, card 214) locks every place that
 * can change the file. Both directions are tested on the full <App />,
 * with a real file payload (core's openMoliospec + the shared
 * buildFilePayload):
 *
 *   Reader mode on  -> no active edit control, nothing marks the file
 *                      "changed", no Save prompt input (setDirty);
 *   Reader mode off -> the same clicks reach the edit paths as before.
 *
 * The second direction proves the first one is not passing by accident
 * (a click that never reaches the edit path would pass both).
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
import { renderHook } from "@testing-library/react";
import React from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { AlignedSpecView } from "../src/renderer/src/AlignedSpecView.js";
import { App } from "../src/renderer/src/App.js";
import en from "../src/renderer/src/i18n/messages.en.json";
import { GlobalAttachmentsModal } from "../src/renderer/src/modals/attachmentModals.js";
import { PfbbMigrationBanner } from "../src/renderer/src/PfbbMigrationBanner.js";
import { READER_MODE_KEY } from "../src/renderer/src/readerMode/readerMode.js";
import { ReaderModeProvider } from "../src/renderer/src/readerMode/ReaderModeContext.js";
import { type EditMap, setSectionBody } from "../src/renderer/src/edits.js";
import {
  SIDEBAR_COLLAPSED_KEY,
  SIDEBAR_DEFAULT_V2_KEY,
} from "../src/renderer/src/sidebarPrefs.js";
import { useFileState } from "../src/renderer/src/state/useFileState.js";
import type { FilePayload, SectionData } from "../src/shared/ipc.js";
import { buildFilePayload } from "../src/shared/buildFilePayload.js";

void React;

const SHOWOFF = resolve(
  __dirname,
  "../../../0900 Examples/synthetic-showoff-project.moliospec",
);
const PATH = "local:1/synthetic-showoff-project.moliospec";

let payload: FilePayload;

const READER_MODE_TOGGLE = en["settings.readerMode.label"]!;

/** One real section-body edit, as a click-then-type would stage it. */
function addSectionBodyEdit(map: EditMap): EditMap {
  return setSectionBody(map, "workSpec", 1, "<p>changed</p>", "<p>a</p>");
}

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

/** A bridge with the calls the app makes on its own. Every other call
 *  is a spy: subscriptions return a disposer, everything else stays
 *  pending (as a slow call would). */
function installBridge(): {
  setDirty: ReturnType<typeof vi.fn>;
} {
  const setDirty = vi.fn();
  const known: Record<string, unknown> = {
    platform: "darwin",
    setDirty,
    openFileDialog: vi.fn(async () => PATH),
    openFile: vi.fn(async () => structuredClone(payload)),
  };
  const bridge = new Proxy(known, {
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
  (window as unknown as { molio: unknown }).molio = bridge;
  return { setDirty };
}

async function openShowoff(): Promise<void> {
  render(<App />);
  await act(async () => {
    fireEvent.click(screen.getAllByRole("button", { name: /open/i })[0]!);
  });
  await screen.findAllByText("Syntetisk testprojekt");
}

async function openWorkArea(): Promise<HTMLElement> {
  // Double-click in the left rail opens the work area in its own tab.
  const node = screen.getAllByText(/Arbejdsbeskrivelse A$/)[0]!;
  await act(async () => {
    fireEvent.click(node);
    fireEvent.doubleClick(node);
  });
  const bodies = document.querySelectorAll<HTMLElement>(".section__body");
  expect(bodies.length).toBeGreaterThan(0);
  return bodies[0]!;
}

describe("installed app: unchanged", () => {
  it("Save and Import keep their own state and tooltips", async () => {
    installBridge();
    await openShowoff();
    const imp = screen.getByRole("button", { name: /import/i });
    expect((imp as HTMLButtonElement).disabled).toBe(false);
    expect(imp.title).toBe(en["header.import.tooltip"]);
    expect(screen.getByRole("button", { name: "Save" }).title).toBe(
      en["header.save.clean"],
    );
  });

  it("a click in a section reaches the editor, as before", async () => {
    installBridge();
    await openShowoff();
    const body = await openWorkArea();
    expect(body.classList.contains("section__body--editable")).toBe(true);
  });

  it("a right-click in the outline still opens the section menu", async () => {
    installBridge();
    await openShowoff();
    await openWorkArea();
    fireEvent.contextMenu(document.querySelector<HTMLElement>(".toc__row")!);
    expect(screen.queryAllByRole("menuitem").length).toBeGreaterThan(0);
  });

  it("the left rail still offers its edit menu", async () => {
    installBridge();
    await openShowoff();
    fireEvent.contextMenu(screen.getAllByText("Bygningsdel A")[0]!);
    expect(screen.queryAllByRole("menuitem").length).toBeGreaterThan(0);
  });

  it("an edit in the buffer marks the file changed and tells main", () => {
    const { setDirty } = installBridge();
    const { result } = renderHook(() =>
      useFileState({ onFileLoaded: () => {} }),
    );
    act(() => result.current.setEdits((prev) => addSectionBodyEdit(prev)));
    expect(result.current.dirty).toBe(true);
    expect(setDirty).toHaveBeenLastCalledWith(true);
  });

  it("Welcome screen and Settings keep their desktop entries", async () => {
    installBridge();
    render(<App />);
    expect(screen.getByText(/start from scratch/i)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /settings/i }));
    });
    // Card 250: the defaults files have their own tab.
    fireEvent.click(screen.getByRole("tab", { name: "Defaults" }));
    expect(screen.getByText(/contracts\.csv/)).toBeTruthy();
  });
});

// --- Card 214: the desktop's own Reader mode locks the same places ------

/** The left menu starts collapsed (card 218); the right-click tests need
 *  its rows, so they start from a saved "expanded" choice. */
function expandLeftRail(): void {
  localStorage.setItem(SIDEBAR_DEFAULT_V2_KEY, "true");
  localStorage.setItem(SIDEBAR_COLLAPSED_KEY, "false");
}

/** Menu items a right-click opens, after which the menu is closed again. */
function menuItemsOnRightClick(target: HTMLElement): number {
  fireEvent.contextMenu(target);
  const count = screen.queryAllByRole("menuitem").length;
  fireEvent.keyDown(document, { key: "Escape" });
  fireEvent.keyDown(window, { key: "Escape" });
  return count;
}

const railRow = (): HTMLElement => screen.getAllByText("Bygningsdel A")[0]!;
const outlineRow = (): HTMLElement =>
  document.querySelector<HTMLElement>(".toc__row")!;

/** The project overview's edit buttons: "Edit" on the project, and the
 *  contract card's "+ New contract…", ▾ and ⋮. */
function overviewEditButtons(): number {
  return document.querySelectorAll(
    [
      ".contracts-card__new",
      ".contracts-card__menu-toggle",
      ".contracts-card__kebab",
      `[aria-label="${en["projectOverview.metadata.editAriaLabel"]}"]`,
    ].join(", "),
  ).length;
}

async function toggleReaderModeInSettings(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /settings/i }));
  });
  await act(async () => {
    fireEvent.click(screen.getByLabelText(READER_MODE_TOGGLE));
  });
  await act(async () => {
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.keyDown(window, { key: "Escape" });
  });
}

const LOCKED = [
  {
    mode: "desktop Reader mode (Settings)",
    install: () => {
      localStorage.setItem(READER_MODE_KEY, "true");
      return installBridge();
    },
  },
];

describe.each(LOCKED)("$mode: nothing can change the file", ({ install }) => {
  it("the left rail and the outline open no edit menu on right-click", async () => {
    expandLeftRail();
    install();
    await openShowoff();
    expect(menuItemsOnRightClick(railRow())).toBe(0);
    await openWorkArea();
    expect(menuItemsOnRightClick(outlineRow())).toBe(0);
  });

  it("the project overview shows no project or contract edit buttons", async () => {
    install();
    await openShowoff();
    expect(document.querySelector(".contracts-card")).not.toBeNull();
    expect(overviewEditButtons()).toBe(0);
  });

  it("a click in a section opens no editor and the file stays unchanged", async () => {
    const { setDirty } = install();
    await openShowoff();
    const body = await openWorkArea();
    expect(body.classList.contains("section__body--editable")).toBe(false);
    await act(async () => {
      fireEvent.click(body);
      fireEvent.doubleClick(body);
    });
    expect(document.querySelectorAll('[contenteditable="true"]')).toHaveLength(
      0,
    );
    expect(document.title).not.toContain("●");
    expect(setDirty).not.toHaveBeenCalledWith(true);
  });
});

describe("desktop Reader mode: switching it in Settings", () => {
  it("off -> on locks the rail, the outline and the sections", async () => {
    expandLeftRail();
    installBridge();
    await openShowoff();
    expect(overviewEditButtons()).toBeGreaterThan(0);
    await openWorkArea();
    expect(menuItemsOnRightClick(outlineRow())).toBeGreaterThan(0);
    expect(menuItemsOnRightClick(railRow())).toBeGreaterThan(0);

    await toggleReaderModeInSettings();
    expect(localStorage.getItem(READER_MODE_KEY)).toBe("true");
    expect(menuItemsOnRightClick(outlineRow())).toBe(0);
    expect(menuItemsOnRightClick(railRow())).toBe(0);
    const body = document.querySelector(".section__body");
    expect(body?.classList.contains("section__body--editable")).toBe(false);
  });

  it("on -> off gives every edit back, as before", async () => {
    expandLeftRail();
    localStorage.setItem(READER_MODE_KEY, "true");
    installBridge();
    await openShowoff();
    expect(overviewEditButtons()).toBe(0);
    await openWorkArea();
    expect(menuItemsOnRightClick(outlineRow())).toBe(0);

    await toggleReaderModeInSettings();
    expect(localStorage.getItem(READER_MODE_KEY)).toBe("false");
    expect(menuItemsOnRightClick(outlineRow())).toBeGreaterThan(0);
    expect(menuItemsOnRightClick(railRow())).toBeGreaterThan(0);
    const body = document.querySelector(".section__body");
    expect(body?.classList.contains("section__body--editable")).toBe(true);
  });
});

describe("aligned view: the left cell follows Reader mode", () => {
  const left: SectionData[] = [
    {
      id: 1,
      sectionNo: "1",
      heading: "Generelt",
      body: "<p>Venstre.</p>",
      parentId: null,
      molioSectionGuid: null,
      pfbbSectionId: null,
    },
  ];
  const right: SectionData[] = [{ ...left[0]!, id: 2, body: "<p>Højre.</p>" }];

  function renderAligned(readerMode: boolean): HTMLElement {
    render(
      <ReaderModeProvider value={readerMode}>
        <AlignedSpecView
          leftSections={left}
          rightSections={right}
          sectionKind="workSpec"
          editedBodyFor={(id) => left.find((s) => s.id === id)?.body ?? ""}
          onEditBody={vi.fn()}
        />
      </ReaderModeProvider>,
    );
    return screen.getByText("Venstre.").closest<HTMLElement>(".section__body")!;
  }

  it("Reader mode on: the left cell is not editable", () => {
    const cell = renderAligned(true);
    expect(cell.classList.contains("section__body--editable")).toBe(false);
    expect(cell.getAttribute("role")).toBeNull();
  });

  it("Reader mode off: the left cell is editable, as before", () => {
    const cell = renderAligned(false);
    expect(cell.classList.contains("section__body--editable")).toBe(true);
    expect(cell.getAttribute("role")).toBe("button");
  });
});

describe("the other places Reader mode hides (card 214)", () => {
  function renderLocked(readerMode: boolean, ui: React.ReactElement): void {
    render(<ReaderModeProvider value={readerMode}>{ui}</ReaderModeProvider>);
  }

  const banner = (
    <PfbbMigrationBanner
      orphanCount={1}
      sourceWorkAreaNames={["Arbejdsbeskrivelse A"]}
      onMigrate={vi.fn()}
      onDismiss={vi.fn()}
      isMigrating={false}
    />
  );

  // A function: `payload` is only there once beforeAll has run.
  const attachments = (): React.ReactElement => (
    <GlobalAttachmentsModal
      dialog={{ saving: false, savingId: null, error: null }}
      rows={[
        {
          id: 7,
          workSpecId: payload.workSpecs[0]!.id,
          name: "plan.pdf",
          mimeType: "application/pdf",
          attachmentTypeId: 1,
          byteLength: 10,
        },
      ]}
      workSpecs={payload.workSpecs}
      contracts={payload.contracts}
      effectiveContractCodeFor={(_id, orig) => orig}
      effectiveContractNameFor={(_id, orig) => orig}
      effectiveWorkSpecContractFor={(_id, orig) => orig}
      onCancel={vi.fn()}
      onDelete={vi.fn()}
      onGoToWorkSpec={vi.fn()}
      onMove={vi.fn()}
    />
  );
  const MOVE = en["modal.globalAttachments.move"]!;

  it("Reader mode on: no PFBB 'move them now' banner, no move/delete of attachments", () => {
    renderLocked(true, banner);
    expect(document.querySelector(".pfbb-migration-banner")).toBeNull();
    cleanup();
    renderLocked(true, attachments());
    expect(screen.getByText("plan.pdf")).toBeTruthy();
    expect(screen.queryByRole("button", { name: MOVE })).toBeNull();
    expect(screen.queryByRole("button", { name: /delete/i })).toBeNull();
  });

  it("Reader mode off: both are there, as before", () => {
    renderLocked(false, banner);
    expect(document.querySelector(".pfbb-migration-banner")).not.toBeNull();
    cleanup();
    renderLocked(false, attachments());
    expect(screen.getByRole("button", { name: MOVE })).toBeTruthy();
    expect(screen.getByRole("button", { name: /delete/i })).toBeTruthy();
  });
});
