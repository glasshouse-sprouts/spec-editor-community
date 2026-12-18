/** @vitest-environment jsdom */
/**
 * Card 239 — the empty arbejdsbeskrivelse's view, the part both editions
 * share: the user's own .moliospec file (drop or "Choose file…"), the
 * pick between several arbejdsbeskrivelser, and the message after a fill
 * with its Undo ("Fortryd").
 *
 * No Molio provider is mounted here, which is exactly the Community
 * build: the view must then offer the own file only, with no word about
 * Molio's standards or bskriver. The Molio buttons have their own test
 * (molioStandardChoices.test.tsx, stripped from Community).
 */
import React, { useState } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  FillLinks,
  FillSection,
  ReadFillSectionsResult,
} from "../src/shared/ipc.js";
import { EMPTY_EDITS, type EditMap } from "../src/renderer/src/edits.js";
import {
  EmptyWorkSpecPanel,
  FILL_HELP_PATH,
} from "../src/renderer/src/emptyWorkSpec/EmptyWorkSpecPanel.js";
import {
  FILL_MESSAGE_MS,
  useWorkSpecFill,
} from "../src/renderer/src/emptyWorkSpec/useWorkSpecFill.js";
import { setLocale } from "../src/renderer/src/i18n/i18n.js";
import { ReaderModeProvider } from "../src/renderer/src/readerMode/ReaderModeContext.js";
import { SpecView } from "../src/renderer/src/SpecView.js";
import { getWorkSpecFill } from "../src/renderer/src/state/workSpecFill.js";

void React;

const SECTIONS: FillSection[] = [
  {
    id: 1,
    parentId: null,
    sectionNo: 1,
    heading: "Orientering",
    body: "<p>a</p>",
    molioSectionGuid: null,
  },
  {
    id: 2,
    parentId: 1,
    sectionNo: 1,
    heading: "Omfang",
    body: "<p>b</p>",
    molioSectionGuid: null,
  },
  {
    id: 3,
    parentId: null,
    sectionNo: 2,
    heading: "Materialer",
    body: "",
    molioSectionGuid: null,
  },
];

const LINKS: FillLinks = {
  basisGuid: "b",
  basisRevisionGuid: "br",
  paradigmGuid: "p",
  paradigmRevisionGuid: "pr",
  referencelistArea: null,
  referencelistAreaDate: null,
  molioSpecRevisionNo: "00.00",
  molioSpecRevisionDate: "2021-11-01",
};

const OK: ReadFillSectionsResult = {
  kind: "ok",
  sections: SECTIONS,
  links: LINKS,
  source: { code: "S020.01", name: "Standard" },
};

let readFillSections: ReturnType<typeof vi.fn>;
let openFileDialog: ReturnType<typeof vi.fn>;

beforeEach(() => {
  readFillSections = vi.fn(() => Promise.resolve(OK));
  openFileDialog = vi.fn(() => Promise.resolve("/x/egen.moliospec"));
  // @ts-expect-error — synthetic fixture: only what the view calls
  globalThis.window.molio = {
    readFillSections,
    openFileDialog,
    getPathForFile: vi.fn(() => "/x/dropped.moliospec"),
    getAppInfo: vi.fn(() =>
      Promise.resolve({
        links: [
          { labelKey: "about.link.help", url: "https://example.test/help/" },
        ],
      }),
    ),
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setLocale("en");
});

/** The view plus the fill hook, as App wires them. */
function Harness({ onEdits }: { onEdits?: (m: EditMap) => void }): JSX.Element {
  const [edits, setEditsRaw] = useState<EditMap>(EMPTY_EDITS);
  const setEdits: typeof setEditsRaw = (next) =>
    setEditsRaw((prev) => {
      const m = typeof next === "function" ? next(prev) : next;
      onEdits?.(m);
      return m;
    });
  const { fill, message } = useWorkSpecFill({ edits, setEdits });
  const filled = getWorkSpecFill(edits, 7) !== null;
  return (
    <>
      {filled ? (
        <p>filled</p>
      ) : (
        <EmptyWorkSpecPanel
          target={{ workSpecId: 7, workAreaCode: "S215.01", onFill: fill }}
        />
      )}
      <button
        type="button"
        onClick={() =>
          setEdits((m) => ({
            ...m,
            "workSpec:999": { kind: "body", body: "<p>x</p>" },
          }))
        }
      >
        other change
      </button>
      {message}
    </>
  );
}

describe("EmptyWorkSpecPanel — own file (both editions)", () => {
  it("Community: only the own file, nothing about Molio or bskriver", async () => {
    render(<Harness />);
    expect(
      screen.getByRole("heading", { name: "This work area is empty" }),
    ).toBeTruthy();
    expect(screen.getByText("Drag a .moliospec file here")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Choose file…" })).toBeTruthy();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/Molio|S020|bskriver/);
    // The help link: the edition's help base plus the page's path.
    const help = await screen.findByRole("link", { name: "How does it work?" });
    expect(help.getAttribute("href")).toBe(
      `https://example.test/help/${FILL_HELP_PATH}`,
    );
  });

  it("Community in Danish: same, and still no Molio text", () => {
    setLocale("da");
    render(<Harness />);
    expect(
      screen.getByRole("heading", { name: "Arbejdsbeskrivelsen er tom" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        /Start fra en standardbeskrivelse i din egen \.moliospec-fil/,
      ),
    ).toBeTruthy();
    expect(document.body.textContent ?? "").not.toMatch(/Molio|S020|bskriver/);
  });

  it("Choose file… stages the sections and says so; nothing is written", async () => {
    let last: EditMap = EMPTY_EDITS;
    render(<Harness onEdits={(m) => (last = m)} />);
    fireEvent.click(screen.getByRole("button", { name: "Choose file…" }));
    await screen.findByText("filled");
    expect(readFillSections).toHaveBeenCalledWith({
      sourcePath: "/x/egen.moliospec",
    });
    const fill = getWorkSpecFill(last, 7);
    expect(fill?.sections).toHaveLength(3);
    expect(fill?.sourceLabel).toBe("S020.01 Standard");
    // The source's Molio links travel with the fill.
    expect(fill?.links).toEqual(LINKS);
    expect(screen.getByRole("status").textContent).toContain(
      "Inserted 3 sections from S020.01 Standard.",
    );
  });

  it("a dropped file goes the same way", async () => {
    render(<Harness />);
    fireEvent.drop(screen.getByTestId("empty-ws-drop"), {
      dataTransfer: { files: [new File(["x"], "dropped.moliospec")] },
    });
    await screen.findByText("filled");
    expect(readFillSections).toHaveBeenCalledWith({
      sourcePath: "/x/dropped.moliospec",
    });
  });

  it("a file with several arbejdsbeskrivelser asks which one", async () => {
    readFillSections.mockImplementationOnce(() =>
      Promise.resolve({
        kind: "pick",
        workAreas: [
          {
            id: 11,
            workAreaCode: "S215.01",
            workAreaName: "Let",
            contractId: null,
          },
          {
            id: 12,
            workAreaCode: "S340.02",
            workAreaName: "VVS",
            contractId: null,
          },
        ],
      }),
    );
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Choose file…" }));
    fireEvent.click(await screen.findByRole("button", { name: "S340.02 VVS" }));
    await screen.findByText("filled");
    expect(readFillSections).toHaveBeenLastCalledWith({
      sourcePath: "/x/egen.moliospec",
      sourceWorkSpecId: 12,
    });
  });

  it("an empty file, a missing file and a wrong file type each say so", async () => {
    readFillSections.mockImplementationOnce(() =>
      Promise.resolve({ kind: "empty" }),
    );
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Choose file…" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The file has no sections to insert.",
    );

    readFillSections.mockImplementationOnce(() =>
      Promise.resolve({ kind: "missing" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Choose file…" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "The file no longer exists.",
      ),
    );

    openFileDialog.mockImplementationOnce(() =>
      Promise.resolve("/x/notes.txt"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Choose file…" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "That is not a .moliospec file.",
      ),
    );
    expect(screen.queryByText("filled")).toBeNull();
  });
});

describe("the message after a fill, and Undo (Fortryd)", () => {
  it("Undo removes everything inserted: the arbejdsbeskrivelse is empty again", async () => {
    let last: EditMap = EMPTY_EDITS;
    render(<Harness onEdits={(m) => (last = m)} />);
    fireEvent.click(screen.getByRole("button", { name: "Choose file…" }));
    await screen.findByText("filled");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(last).toEqual(EMPTY_EDITS);
    expect(
      screen.getByRole("heading", { name: "This work area is empty" }),
    ).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("goes away at the next change", async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Choose file…" }));
    await screen.findByText("filled");
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "other change" }));
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    // The fill itself stays: only the message went.
    expect(screen.getByText("filled")).toBeTruthy();
  });

  it(`goes away by itself after ${FILL_MESSAGE_MS / 1000} seconds`, async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Choose file…" }));
    await screen.findByText("filled");
    act(() => {
      vi.advanceTimersByTime(FILL_MESSAGE_MS - 100);
    });
    expect(screen.queryByRole("button", { name: "Undo" })).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(screen.getByText("filled")).toBeTruthy();
  });

  it('in Danish: "Indsat N afsnit fra …" and Fortryd', async () => {
    setLocale("da");
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Vælg fil…" }));
    await screen.findByText("filled");
    expect(screen.getByRole("status").textContent).toContain(
      "Indsat 3 afsnit fra S020.01 Standard.",
    );
    expect(screen.getByRole("button", { name: "Fortryd" })).toBeTruthy();
  });
});

describe("SpecView shows the view only where it may", () => {
  const props = {
    title: "Skeletkonstruktion, let",
    subtitle: "S215.01",
    kind: "Arbejdsbeskrivelse",
    revision: null,
    revisionDate: null,
    sections: [],
  };
  const target = { workSpecId: 7, workAreaCode: "S215.01", onFill: vi.fn() };

  it("an empty arbejdsbeskrivelse gets the view", () => {
    render(<SpecView {...props} emptyWorkSpec={target} />);
    expect(screen.getByText("Drag a .moliospec file here")).toBeTruthy();
  });

  it("without a target (a BDB, the online reader) only the hint", () => {
    render(<SpecView {...props} emptyWorkSpec={null} />);
    expect(screen.getByText("This spec has no sections.")).toBeTruthy();
    expect(screen.queryByText("Drag a .moliospec file here")).toBeNull();
  });

  it("in Reader mode only the hint", () => {
    render(
      <ReaderModeProvider value={true}>
        <SpecView {...props} emptyWorkSpec={target} />
      </ReaderModeProvider>,
    );
    expect(screen.getByText("This spec has no sections.")).toBeTruthy();
    expect(screen.queryByText("Drag a .moliospec file here")).toBeNull();
  });
});
