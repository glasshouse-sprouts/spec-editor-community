/** @vitest-environment jsdom */
/**
 * Card 241 — the Export options dialog's new group "Udelad tekst med
 * disse farver", and the way its choice reaches the exports.
 *
 *   1. The dialog: the group, its two rows of real checkboxes, the
 *      count line, "Nulstil", and the texts that now say PDF and Word.
 *   2. The controller keeps the choice for the session (closing and
 *      reopening the export dialog does not reset it) and hands it to
 *      the PDF build and to the Word build.
 *   3. The count behind "Projektet har N afsnit med de valgte farver".
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import React, { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const renderSpecPdf = vi.fn(async (_args: unknown) => new Uint8Array([1]));
vi.mock("../src/renderer/src/pdf/renderPdf.js", async (orig) => ({
  ...(await orig<object>()),
  renderSpecPdf: (args: unknown) => renderSpecPdf(args),
}));

import type {
  FilePayload,
  ReferenceLinks,
  SectionData,
} from "../src/shared/ipc.js";
import type { MarkKind } from "../src/renderer/src/highlights/markKinds.js";
import { setLocale } from "../src/renderer/src/i18n/i18n.js";
import { ExportOptionsModal } from "../src/renderer/src/modals/ExportOptionsModal.js";

const { useExportController, summarizeOmittedSections } =
  await import("../src/renderer/src/useExportController.js");

const blue = (t: string): string => `<span class="tc-blue">${t}</span>`;

const EMPTY_REFS: ReferenceLinks = {
  basisGuid: null,
  basisRevisionGuid: null,
  paradigmGuid: null,
  paradigmRevisionGuid: null,
  referencelistArea: null,
  referencelistAreaDate: null,
};

function sec(
  id: number,
  sectionNo: number,
  heading: string,
  body: string,
): SectionData {
  return { id, sectionNo, heading, body, parentId: null, pfbbSectionId: null };
}

/** One work area (three sections) and one BDB (one section). */
function payload(): FilePayload {
  return {
    path: "/tmp/t241.moliospec",
    dbVersion: "01.00.04",
    mtimeMs: 0,
    project: { name: "Projekt", builder: null },
    contracts: [],
    workSpecs: [
      {
        id: 10,
        workAreaCode: "S100",
        workAreaName: "Lette vægge",
        workAreaType: 0,
        revision: null,
        revisionDate: null,
        contractId: null,
        refs: EMPTY_REFS,
      },
    ],
    bdbs: [
      {
        id: 20,
        name: "Vægge",
        workSpecId: 10,
        isPfbb: false,
        pfbbId: null,
        revision: null,
        revisionDate: null,
        controlPlanIds: [],
        refs: EMPTY_REFS,
      },
    ],
    controlPlans: [],
    attachments: [],
    sectionsByWorkSpec: {
      10: [
        sec(1, 1, "Omfang", `<p>Tekst.</p><p>${blue("Vejledning")}</p>`),
        sec(2, 2, "Vådrum", `<p>${blue("Kun vejledning")}</p>`),
        sec(3, 3, "Materialer", "<p>Gips.</p>"),
      ],
    },
    sectionsByBdb: {
      20: [sec(4, 1, "Generelt", `<p>${blue("Mere vejledning")}</p>`)],
    },
    cpHeadersByPlan: {},
    cpRowsByPlan: {},
  } as unknown as FilePayload;
}

afterEach(() => {
  cleanup();
  setLocale("en");
});

/* ------------------------------------------------------------------ */
/*  1. The dialog                                                     */
/* ------------------------------------------------------------------ */

/** The dialog with real state, as App.tsx wires it. */
function Harness(props: {
  summarize?: (k: ReadonlySet<MarkKind>) => {
    sections: number;
    emptied: number;
  };
  onState?: (hide: ReadonlySet<MarkKind>, omit: ReadonlySet<MarkKind>) => void;
}): JSX.Element {
  const [hide, setHide] = useState<ReadonlySet<MarkKind>>(new Set());
  const [omit, setOmit] = useState<ReadonlySet<MarkKind>>(new Set());
  props.onState?.(hide, omit);
  return (
    <ExportOptionsModal
      hideMarkKinds={hide}
      setHideMarkKinds={setHide}
      omitMarkKinds={omit}
      setOmitMarkKinds={setOmit}
      summarizeOmit={props.summarize}
      onClose={() => {}}
    />
  );
}

describe("Export options dialog — 'Udelad tekst med disse farver'", () => {
  it("shows the group with two rows of real checkboxes, and true texts", () => {
    setLocale("da");
    render(<Harness />);
    expect(screen.getByText("Udelad tekst med disse farver")).toBeTruthy();
    expect(
      screen.getByText(
        /Disse indstillinger gælder for den næste eksport til PDF og Word/,
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(/skjules det, når "Kompakt" er slået til/),
    ).toBeTruthy();
    const highlightRow = screen.getByRole("group", { name: "Markering:" });
    const fontRow = screen.getByRole("group", { name: "Skriftfarve:" });
    for (const row of [highlightRow, fontRow]) {
      const boxes = row.querySelectorAll('input[type="checkbox"]');
      // "Alle" and the four colours.
      expect(boxes).toHaveLength(5);
    }
    // Each checkbox carries the full colour name, so the rows differ.
    expect(
      screen.getAllByRole("checkbox", { name: "Blå skrift" }),
    ).toHaveLength(2);
    expect(
      screen.getAllByRole("checkbox", { name: "Blå markering" }),
    ).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Nulstil" })).toBeTruthy();
  });

  it("ticking a colour in the group fills the omit set only; 'Nulstil' clears all", () => {
    setLocale("da");
    let hide: ReadonlySet<MarkKind> = new Set();
    let omit: ReadonlySet<MarkKind> = new Set();
    render(
      <Harness
        onState={(h, o) => {
          hide = h;
          omit = o;
        }}
      />,
    );
    const fontRow = screen.getByRole("group", { name: "Skriftfarve:" });
    fireEvent.click(fontRow.querySelector('input[aria-label="Blå skrift"]')!);
    expect([...omit]).toEqual(["tc-blue"]);
    expect(hide.size).toBe(0);
    // The same colour under "Skjul skriftfarver" goes into the other set.
    const hideBoxes = screen.getAllByRole("checkbox", { name: "Blå skrift" });
    fireEvent.click(hideBoxes[0]!);
    expect([...hide]).toEqual(["tc-blue"]);
    fireEvent.click(screen.getByRole("button", { name: "Nulstil" }));
    expect(hide.size).toBe(0);
    expect(omit.size).toBe(0);
  });

  it("shows the count line once a colour is chosen", () => {
    setLocale("da");
    const summarize = vi.fn(() => ({ sections: 3, emptied: 2 }));
    render(<Harness summarize={summarize} />);
    expect(screen.queryByText(/afsnit med de valgte farver/)).toBeNull();
    const fontRow = screen.getByRole("group", { name: "Skriftfarve:" });
    fireEvent.click(fontRow.querySelector('input[aria-label="Blå skrift"]')!);
    expect(
      screen.getByText(
        "Projektet har 3 afsnit med de valgte farver. 2 af dem bliver tomme.",
      ),
    ).toBeTruthy();
  });

  it("'Alle' is the first checkbox in all four rows", () => {
    setLocale("da");
    render(<Harness />);
    const rows = [
      screen.getByRole("group", { name: "Skjul markeringer" }),
      screen.getByRole("group", { name: "Skjul skriftfarver" }),
      screen.getByRole("group", { name: "Markering:" }),
      screen.getByRole("group", { name: "Skriftfarve:" }),
    ];
    for (const row of rows) {
      const first = row.querySelector('input[type="checkbox"]')!;
      expect(first.closest("label")!.textContent).toBe("Alle");
    }
    // The omit rows' "Alle" say which row they belong to.
    expect(
      screen.getByRole("checkbox", { name: "Alle markeringsfarver" }),
    ).toBe(rows[2]!.querySelector('input[type="checkbox"]'));
    expect(screen.getByRole("checkbox", { name: "Alle skriftfarver" })).toBe(
      rows[3]!.querySelector('input[type="checkbox"]'),
    );
  });

  it.each([
    ["Alle markeringsfarver", ["bg-yellow", "bg-blue", "bg-red", "bg-green"]],
    ["Alle skriftfarver", ["tc-yellow", "tc-blue", "tc-red", "tc-green"]],
  ])(
    "'%s' sets and clears the row's four colours, as 'Alle' in the other groups",
    (name, kinds) => {
      setLocale("da");
      let hide: ReadonlySet<MarkKind> = new Set();
      let omit: ReadonlySet<MarkKind> = new Set();
      render(
        <Harness
          onState={(h, o) => {
            hide = h;
            omit = o;
          }}
        />,
      );
      const all = screen.getByRole("checkbox", {
        name: name,
      }) as HTMLInputElement;
      expect(all.checked).toBe(false);
      fireEvent.click(all);
      expect([...omit].sort()).toEqual([...kinds].sort());
      expect(hide.size).toBe(0);
      expect(all.checked).toBe(true);
      // Clearing one colour clears "Alle", as in the hide groups.
      const row = all.closest('[role="group"]')!;
      const colour = row.querySelectorAll('input[type="checkbox"]')[2]!;
      fireEvent.click(colour);
      expect(all.checked).toBe(false);
      expect(omit.size).toBe(3);
      // Ticking the last one by hand ticks "Alle" again.
      fireEvent.click(colour);
      expect(all.checked).toBe(true);
      // "Alle" again clears the row.
      fireEvent.click(all);
      expect(omit.size).toBe(0);
    },
  );

  it("'Alle' in the omit rows works with the count line and 'Nulstil'", () => {
    setLocale("da");
    let omit: ReadonlySet<MarkKind> = new Set();
    const summarize = vi.fn((k: ReadonlySet<MarkKind>) => ({
      sections: k.size,
      emptied: 1,
    }));
    render(
      <Harness
        summarize={summarize}
        onState={(_h, o) => {
          omit = o;
        }}
      />,
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Alle skriftfarver" }),
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Alle markeringsfarver" }),
    );
    expect(omit.size).toBe(8);
    expect(
      screen.getByText(
        "Projektet har 8 afsnit med de valgte farver. 1 af dem bliver tomme.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Nulstil" }));
    expect(omit.size).toBe(0);
    for (const name of ["Alle skriftfarver", "Alle markeringsfarver"]) {
      expect(
        (screen.getByRole("checkbox", { name }) as HTMLInputElement).checked,
      ).toBe(false);
    }
    expect(screen.queryByText(/afsnit med de valgte farver/)).toBeNull();
  });

  it("has the English texts too", () => {
    setLocale("en");
    render(<Harness />);
    expect(screen.getByText("Leave out text in these colors")).toBeTruthy();
    expect(
      screen.getByRole("checkbox", { name: "All highlight colors" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("checkbox", { name: "All font colors" }),
    ).toBeTruthy();
    expect(screen.getByText(/next export to PDF and Word/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reset" })).toBeTruthy();
  });
});

/* ------------------------------------------------------------------ */
/*  2. The choice reaches the exports                                 */
/* ------------------------------------------------------------------ */

type ModalProps = {
  onSelectionChange: (s: unknown) => void;
  onExport: () => void;
  onExportDocx?: (
    refs: ReadonlyArray<{ kind: string; id: number }>,
    opts: { compact: boolean; includeToc: boolean },
  ) => void;
};

describe("the controller keeps the choice and hands it to PDF and Word", () => {
  beforeEach(() => {
    renderSpecPdf.mockClear();
    (window as unknown as { molio: unknown }).molio = {
      savePdf: vi.fn(async () => ({ kind: "saved", path: "/tmp/x.pdf" })),
      savePdfBatch: vi.fn(),
    };
  });
  afterEach(() => {
    delete (window as unknown as { molio?: unknown }).molio;
  });

  it("survives closing and reopening, and reaches the PDF build", async () => {
    const data = payload();
    const hook = renderHook(() => useExportController(data));
    act(() => hook.result.current.setOmitMarkKinds(new Set(["tc-blue"])));
    act(() => hook.result.current.setHideMarkKinds(new Set(["tc-red"])));
    // Open, close, open: the choice is still there.
    act(() => hook.result.current.open());
    act(() => hook.result.current.close());
    act(() => hook.result.current.open());
    expect([...hook.result.current.omitMarkKinds]).toEqual(["tc-blue"]);

    const props = () => hook.result.current.modalElement?.props as ModalProps;
    act(() =>
      props().onSelectionChange({
        workAreas: new Set([10]),
        bdbs: new Set<number>(),
        cps: new Set<number>(),
      }),
    );
    await act(async () => {
      props().onExport();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(renderSpecPdf).toHaveBeenCalledTimes(1);
    const args = renderSpecPdf.mock.calls[0]![0] as {
      omitBody?: (h: string) => string;
      stripBody?: (h: string) => string;
    };
    expect(args.omitBody).toBeTypeOf("function");
    expect(args.omitBody!(`<p>A ${blue("B")}</p>`)).toBe("<p>A</p>");
    // The hide choice still travels as before.
    expect(args.stripBody!('<p><span class="tc-red">r</span></p>')).toBe(
      "<p>r</p>",
    );
  });

  it("with nothing chosen the PDF build gets no omit pass", async () => {
    const data = payload();
    const hook = renderHook(() => useExportController(data));
    act(() => hook.result.current.open());
    const props = () => hook.result.current.modalElement?.props as ModalProps;
    act(() =>
      props().onSelectionChange({
        workAreas: new Set([10]),
        bdbs: new Set<number>(),
        cps: new Set<number>(),
      }),
    );
    await act(async () => {
      props().onExport();
      await new Promise((r) => setTimeout(r, 0));
    });
    const args = renderSpecPdf.mock.calls[0]![0] as { omitBody?: unknown };
    expect(args.omitBody).toBeUndefined();
  });

  it("adds both colour choices to the Word export's options", () => {
    const data = payload();
    const onDocx = vi.fn();
    const hook = renderHook(() =>
      useExportController(data, null, null, onDocx),
    );
    act(() => hook.result.current.setOmitMarkKinds(new Set(["tc-blue"])));
    act(() => hook.result.current.setHideMarkKinds(new Set(["bg-yellow"])));
    act(() => hook.result.current.open());
    const props = hook.result.current.modalElement?.props as ModalProps;
    props.onExportDocx!([{ kind: "workSpec", id: 10 }], {
      compact: true,
      includeToc: false,
    });
    expect(onDocx).toHaveBeenCalledTimes(1);
    const [refs, opts] = onDocx.mock.calls[0]!;
    expect(refs).toEqual([{ kind: "workSpec", id: 10 }]);
    expect(opts.compact).toBe(true);
    expect(opts.includeToc).toBe(false);
    expect([...opts.omitMarkKinds]).toEqual(["tc-blue"]);
    expect([...opts.hideMarkKinds]).toEqual(["bg-yellow"]);
  });
});

/* ------------------------------------------------------------------ */
/*  3. The count                                                      */
/* ------------------------------------------------------------------ */

describe("summarizeOmittedSections", () => {
  it("counts sections with the colour in work areas and BDBs, and those left empty", () => {
    const data = payload();
    expect(summarizeOmittedSections(data, new Set(["tc-blue"]))).toEqual({
      sections: 3,
      emptied: 2,
    });
    expect(summarizeOmittedSections(data, new Set(["tc-red"]))).toEqual({
      sections: 0,
      emptied: 0,
    });
    expect(summarizeOmittedSections(data, new Set())).toEqual({
      sections: 0,
      emptied: 0,
    });
  });

  it("the controller's summarizeOmit uses the loaded file", () => {
    const data = payload();
    const hook = renderHook(() => useExportController(data));
    expect(hook.result.current.summarizeOmit(new Set(["tc-blue"]))).toEqual({
      sections: 3,
      emptied: 2,
    });
  });
});
