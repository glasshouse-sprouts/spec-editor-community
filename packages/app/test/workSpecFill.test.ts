/**
 * Card 239 — a fill of an empty work area is an ordinary unsaved
 * change: staged in the edit buffer, shown at once, sent with Save as
 * one `fillWorkSpec` edit, and undone by Fortryd so the area is empty
 * again. The work area takes over the source's Molio links and keeps
 * its own code and name. Nothing here touches the disk.
 */
import { describe, expect, it } from "vitest";

import {
  EMPTY_EDITS,
  hasEdits,
  setSectionBody,
  stageSectionCreate,
  stageSectionDelete,
  stageSectionRename,
  toEditRequestList,
  type EditMap,
} from "../src/renderer/src/edits.js";
import { needsFullReloadAfterSave } from "../src/renderer/src/state/needsFullReloadAfterSave.js";
import {
  getWorkSpecFill,
  overlayWorkSpecFills,
  stageWorkSpecFill,
  undoWorkSpecFill,
} from "../src/renderer/src/state/workSpecFill.js";
import type {
  FilePayload,
  FillLinks,
  FillSection,
  WorkSpecInfo,
} from "../src/shared/ipc.js";

const WS = 7;
const OTHER_WS = 8;

/** Source sections with source ids: 1 and its child 2, then 3. */
const SOURCE: FillSection[] = [
  {
    id: 1,
    parentId: null,
    sectionNo: 1,
    heading: "Orientering",
    body: "<p>a</p>",
    molioSectionGuid: "g1",
  },
  {
    id: 2,
    parentId: 1,
    sectionNo: 1,
    heading: "Omfang",
    body: "<p>b</p>",
    molioSectionGuid: "g2",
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

/** S020.01's links, as `readFillSections` returns them. */
const LINKS: FillLinks = {
  basisGuid: "ec354b7a-76ac-462b-84f6-80e0ceb49ebb",
  basisRevisionGuid: "F594E29E-DDD3-488D-AEA8-EF4AFEB11BD5",
  paradigmGuid: "EC354B7A-76AC-462B-84F6-80E0CEB49EBB",
  paradigmRevisionGuid: "F594E29E-DDD3-488D-AEA8-EF4AFEB11BD5",
  referencelistArea: null,
  referencelistAreaDate: null,
  molioSpecRevisionNo: "00.00",
  molioSpecRevisionDate: "2021-11-01",
};

/** A work area as the file has it before the fill. */
function workSpec(id: number, code: string): WorkSpecInfo {
  return {
    id,
    workAreaCode: code,
    workAreaName: `Navn ${code}`,
    contractId: 4,
    refs: {
      basisGuid: null,
      basisRevisionGuid: null,
      paradigmGuid: "CCF980F5",
      paradigmRevisionGuid: "F49A8DFA",
      referencelistArea: "2.5",
      referencelistAreaDate: "2026-01-01",
    },
    locked: {
      molioSpecRevisionNo: "02.00",
      molioSpecRevisionDate: "2026-03-03",
    },
  } as unknown as WorkSpecInfo;
}

function payload(
  sectionsByWorkSpec: FilePayload["sectionsByWorkSpec"],
): FilePayload {
  return {
    sectionsByWorkSpec,
    workSpecs: [workSpec(WS, "S215.01"), workSpec(OTHER_WS, "S216.01")],
  } as unknown as FilePayload;
}

function staged(map: EditMap = EMPTY_EDITS): EditMap {
  return stageWorkSpecFill(map, {
    workSpecId: WS,
    sourceLabel: "S020.01",
    sections: SOURCE,
    links: LINKS,
  });
}

describe("staging a fill (card 239)", () => {
  it("marks the file as changed and renumbers to negative ids", () => {
    const map = staged();
    expect(hasEdits(map)).toBe(true);
    const fill = getWorkSpecFill(map, WS)!;
    expect(fill.sections.map((s) => s.heading)).toEqual(
      SOURCE.map((s) => s.heading),
    );
    expect(fill.sections.every((s) => s.id < 0)).toBe(true);
    // The child still points at its parent, now by temporary id.
    expect(fill.sections[1]!.parentId).toBe(fill.sections[0]!.id);
    expect(fill.sections[0]!.parentId).toBeNull();
  });

  it("never stages a second fill on the same work area", () => {
    const once = staged();
    expect(staged(once)).toBe(once);
  });

  it("stages nothing for an empty source", () => {
    const map = stageWorkSpecFill(EMPTY_EDITS, {
      workSpecId: WS,
      sourceLabel: "x",
      sections: [],
      links: LINKS,
    });
    expect(map).toBe(EMPTY_EDITS);
  });

  it("shows the staged sections in the still-empty work area", () => {
    const map = staged();
    const shown = overlayWorkSpecFills(
      payload({ [WS]: [], [OTHER_WS]: [] }),
      map,
    );
    expect(shown.sectionsByWorkSpec[WS]!.map((s) => s.heading)).toEqual([
      "Orientering",
      "Omfang",
      "Materialer",
    ]);
    expect(shown.sectionsByWorkSpec[OTHER_WS]).toEqual([]);
  });

  it("gives the filled work area the standard's Molio links, nothing else", () => {
    const shown = overlayWorkSpecFills(
      payload({ [WS]: [], [OTHER_WS]: [] }),
      staged(),
    );
    const filled = shown.workSpecs.find((w) => w.id === WS)!;
    expect(filled.refs).toEqual({
      basisGuid: LINKS.basisGuid,
      basisRevisionGuid: LINKS.basisRevisionGuid,
      paradigmGuid: LINKS.paradigmGuid,
      paradigmRevisionGuid: LINKS.paradigmRevisionGuid,
      referencelistArea: null,
      referencelistAreaDate: null,
    });
    expect(filled.locked).toEqual({
      molioSpecRevisionNo: "00.00",
      molioSpecRevisionDate: "2021-11-01",
    });
    // Its own code, name and contract stay.
    expect(filled.workAreaCode).toBe("S215.01");
    expect(filled.workAreaName).toBe("Navn S215.01");
    expect(filled.contractId).toBe(4);
    // Other work areas are untouched.
    expect(shown.workSpecs.find((w) => w.id === OTHER_WS)).toEqual(
      workSpec(OTHER_WS, "S216.01"),
    );
  });

  it("never covers sections that are on disk", () => {
    const onDisk = payload({
      [WS]: [
        {
          id: 5,
          sectionNo: 1,
          heading: "Disk",
          body: "",
          parentId: null,
          pfbbSectionId: null,
        },
      ],
    });
    expect(overlayWorkSpecFills(onDisk, staged())).toBe(onDisk);
  });

  it("is sent first on Save, as one fillWorkSpec edit, and reloads after", () => {
    const fill = () => getWorkSpecFill(map, WS)!;
    let map = staged();
    map = setSectionBody(
      map,
      "workSpec",
      fill().sections[0]!.id,
      "<p>ny</p>",
      "<p>a</p>",
    );
    const out = toEditRequestList(map);
    expect(out[0]).toEqual({
      target: "fillWorkSpec",
      workSpecId: WS,
      sections: fill().sections,
      links: LINKS,
    });
    expect(out[1]).toEqual({
      target: "workSpec",
      sectionId: fill().sections[0]!.id,
      body: "<p>ny</p>",
    });
    expect(needsFullReloadAfterSave(out)).toBe(true);
  });
});

describe("Fortryd (card 239)", () => {
  it("removes the fill and every pending edit inside it", () => {
    let map: EditMap = staged();
    const [a, b] = getWorkSpecFill(map, WS)!.sections;
    map = setSectionBody(map, "workSpec", a!.id, "<p>ny</p>", "<p>a</p>");
    map = stageSectionRename(map, {
      specKind: "workSpec",
      sectionId: a!.id,
      heading: "Nyt",
      originalHeading: "Orientering",
    });
    map = stageSectionDelete(map, { specKind: "workSpec", sectionId: b!.id });
    map = stageSectionCreate(map, {
      specKind: "workSpec",
      specId: WS,
      parentId: a!.id,
      insertAfterSectionNo: null,
      heading: "Eget",
    });
    // Unrelated pending edits elsewhere survive.
    map = setSectionBody(map, "workSpec", 42, "<p>andet</p>", "<p>gl</p>");

    const after = undoWorkSpecFill(map, WS);
    expect(getWorkSpecFill(after, WS)).toBeNull();
    expect(toEditRequestList(after)).toEqual([
      { target: "workSpec", sectionId: 42, body: "<p>andet</p>" },
    ]);
    // The work area shows empty again, with its own links.
    const shown = overlayWorkSpecFills(payload({ [WS]: [] }), after);
    expect(shown.sectionsByWorkSpec[WS]).toEqual([]);
    expect(shown.workSpecs.find((w) => w.id === WS)).toEqual(
      workSpec(WS, "S215.01"),
    );
  });

  it("leaves the file unchanged when the fill was the only edit", () => {
    expect(hasEdits(undoWorkSpecFill(staged(), WS))).toBe(false);
  });

  it("gives a new fill new ids, so old edits cannot attach to it", () => {
    const first = getWorkSpecFill(staged(), WS)!.sections.map((s) => s.id);
    const second = getWorkSpecFill(staged(), WS)!.sections.map((s) => s.id);
    expect(second.some((id) => first.includes(id))).toBe(false);
  });
});
