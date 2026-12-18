/**
 * Card 239 — filling an empty work area as part of a normal save.
 *
 * The editor stages the sections of a standard with temporary negative
 * ids; `applyEdits` inserts them with the `fillWorkSpec` edit and points
 * later edits in the same batch at the new rows. The target must be
 * empty, and a failure anywhere leaves the file as it was. The target
 * takes over the source's Molio links and keeps its own identity.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  applyEdits,
  createWorkSpec,
  fillEmptyWorkSpec,
  openMoliospec,
  readMoliospec,
  readWorkSpecSections,
  workSpecMolioLinks,
  type Edit,
  type MoliospecHandle,
  type WorkSpec,
  type WorkSpecMolioLinks,
  type WorkSpecSectionCopy,
} from "../src/index.js";
import { findAllSamples } from "./samples.js";

const sample = findAllSamples().find((s) =>
  s.label.toLowerCase().includes("showoff"),
);

/** The source's sections renumbered to temporary ids, as the editor does. */
function toTemp(sections: WorkSpecSectionCopy[]): WorkSpecSectionCopy[] {
  const tmp = new Map(sections.map((s, i) => [s.id, -(i + 1)]));
  return sections.map((s) => ({
    ...s,
    id: tmp.get(s.id)!,
    parentId: s.parentId == null ? null : (tmp.get(s.parentId) ?? null),
  }));
}

function sectionsOf(h: MoliospecHandle, workSpecId: number) {
  return readMoliospec(h).workSpecSections.filter(
    (s) => s.work_spec_id === workSpecId,
  );
}

/** The link columns of a row, to lay over another row in a comparison. */
function linkColumnsOf(ws: WorkSpec): Partial<WorkSpec> {
  return {
    molio_spec_guid: ws.molio_spec_guid,
    molio_spec_revision_guid: ws.molio_spec_revision_guid,
    molio_work_spec_paradigm_guid: ws.molio_work_spec_paradigm_guid,
    molio_work_spec_paradigm_revision_guid:
      ws.molio_work_spec_paradigm_revision_guid,
    molio_referencelist_area: ws.molio_referencelist_area,
    molio_referencelist_area_date: ws.molio_referencelist_area_date,
    molio_spec_revision_no: ws.molio_spec_revision_no,
    molio_spec_revision_date: ws.molio_spec_revision_date,
  };
}

describe("fillWorkSpec edit (card 239)", () => {
  let h: MoliospecHandle | null = null;
  let sourceWsId = 0;
  let source: WorkSpecSectionCopy[] = [];
  /** S020.01's links, so every column is set and visible in a test. */
  const links: WorkSpecMolioLinks = {
    basisGuid: "ec354b7a-76ac-462b-84f6-80e0ceb49ebb",
    basisRevisionGuid: "F594E29E-DDD3-488D-AEA8-EF4AFEB11BD5",
    paradigmGuid: "EC354B7A-76AC-462B-84F6-80E0CEB49EBB",
    paradigmRevisionGuid: "F594E29E-DDD3-488D-AEA8-EF4AFEB11BD5",
    referencelistArea: "2.5",
    referencelistAreaDate: "2021-11-01",
    molioSpecRevisionNo: "00.00",
    molioSpecRevisionDate: "2021-11-01",
  };

  beforeAll(async () => {
    if (!sample) return;
    h = await openMoliospec(sample.path);
    const file = readMoliospec(h);
    // The work area with the most sections, so nesting is exercised.
    const counts = new Map<number, number>();
    for (const s of file.workSpecSections) {
      counts.set(s.work_spec_id, (counts.get(s.work_spec_id) ?? 0) + 1);
    }
    sourceWsId = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
    source = readWorkSpecSections(h, sourceWsId);
  });

  afterAll(async () => {
    if (h) await h.close();
  });

  const newEmptyWs = (name: string): number =>
    createWorkSpec(h!, { workAreaName: name }).workSpecId;

  it("reads a work area's sections with parent links", () => {
    expect(sample, "the showoff sample ships with the repo").toBeDefined();
    if (!h) return;
    expect(source.length).toBeGreaterThan(1);
    expect(source.some((s) => s.parentId != null)).toBe(true);
    expect(() => readWorkSpecSections(h!, 999_999)).toThrow(
      expect.objectContaining({ code: "WORKSPEC_NOT_FOUND" }),
    );
  });

  it("inserts every section, keeps the tree, and takes the source's links", () => {
    if (!h) return;
    const target = newEmptyWs("Fyld 1");
    const before = readMoliospec(h).workSpecs.find((w) => w.id === target)!;
    const res = applyEdits(h, [
      {
        target: "fillWorkSpec",
        workSpecId: target,
        sections: toTemp(source),
        links,
      },
    ]);
    expect(res.updated).toBe(source.length);

    const got = sectionsOf(h, target);
    expect(got.map((s) => s.heading)).toEqual(source.map((s) => s.heading));
    expect(got.map((s) => s.molio_section_guid)).toEqual(
      source.map((s) => s.molioSectionGuid),
    );
    // Same shape of tree: each row's parent has the parent's heading.
    const headingById = new Map(got.map((s) => [s.id, s.heading]));
    const srcHeadingById = new Map(source.map((s) => [s.id, s.heading]));
    got.forEach((s, i) => {
      const src = source[i]!;
      expect(s.parent_id == null ? null : headingById.get(s.parent_id)).toBe(
        src.parentId == null ? null : srcHeadingById.get(src.parentId),
      );
    });
    const after = readMoliospec(h).workSpecs.find((w) => w.id === target)!;
    expect(workSpecMolioLinks(after)).toEqual(links);
    // Everything that is not a Molio link stays the target's own.
    expect({ ...after, ...linkColumnsOf(before) }).toEqual(before);
  });

  it("clears the target's links when the source has none", () => {
    if (!h) return;
    const target = newEmptyWs("Fyld 7");
    // As an imported Molio work area: linked to its own paradigm.
    h.db
      .prepare(
        "update work_spec set molio_work_spec_paradigm_guid = 'CCF980F5', " +
          "molio_spec_revision_no = '02.00' where id = ?",
      )
      .run(target);
    const none = Object.fromEntries(
      Object.keys(links).map((k) => [k, null]),
    ) as unknown as WorkSpecMolioLinks;
    applyEdits(h, [
      {
        target: "fillWorkSpec",
        workSpecId: target,
        sections: toTemp(source),
        links: none,
      },
    ]);
    const after = readMoliospec(h).workSpecs.find((w) => w.id === target)!;
    expect(workSpecMolioLinks(after)).toEqual(none);
  });

  it("refuses links that are not strings or null, and writes nothing", () => {
    if (!h) return;
    const target = newEmptyWs("Fyld 9");
    expect(() =>
      applyEdits(h!, [
        {
          target: "fillWorkSpec",
          workSpecId: target,
          sections: toTemp(source),
          links: { ...links, basisGuid: 5 as unknown as string },
        },
      ]),
    ).toThrow(/must be strings or null/);
    expect(sectionsOf(h, target).length).toBe(0);
  });

  it("points edits made to staged sections at the new rows", () => {
    if (!h) return;
    const target = newEmptyWs("Fyld 2");
    const staged = toTemp(source);
    const root = staged.find((s) => s.parentId == null)!;
    const child = staged.find((s) => s.parentId != null)!;
    const edits: Edit[] = [
      { target: "fillWorkSpec", workSpecId: target, sections: staged, links },
      { target: "workSpec", sectionId: root.id, body: "<p>Ny tekst</p>" },
      {
        target: "sectionRename",
        specKind: "workSpec",
        sectionId: root.id,
        heading: "Nyt navn",
      },
      { target: "sectionDelete", specKind: "workSpec", sectionId: child.id },
      {
        target: "sectionCreate",
        specKind: "workSpec",
        specId: target,
        parentId: root.id,
        insertAfterSectionNo: null,
        heading: "Eget underafsnit",
      },
    ];
    applyEdits(h, edits);
    const got = sectionsOf(h, target);
    const realRoot = got.find((s) => s.heading === "Nyt navn")!;
    expect(realRoot.body).toBe("<p>Ny tekst</p>");
    expect(got.some((s) => s.heading === child.heading)).toBe(false);
    const created = got.find((s) => s.heading === "Eget underafsnit")!;
    expect(created.parent_id).toBe(realRoot.id);
  });

  it("refuses a target that is not empty and writes nothing", () => {
    if (!h) return;
    const before = sectionsOf(h, sourceWsId).length;
    const otherWs = newEmptyWs("Fyld 3");
    expect(() =>
      applyEdits(h!, [
        {
          target: "fillWorkSpec",
          workSpecId: otherWs,
          sections: toTemp(source),
          links,
        },
        {
          target: "fillWorkSpec",
          workSpecId: sourceWsId,
          sections: toTemp(source).map((s) => ({
            ...s,
            id: s.id - 10_000,
            parentId: s.parentId == null ? null : s.parentId - 10_000,
          })),
          links,
        },
      ]),
    ).toThrow(expect.objectContaining({ code: "FILL_TARGET_NOT_EMPTY" }));
    expect(sectionsOf(h, sourceWsId).length).toBe(before);
    expect(sectionsOf(h, otherWs).length).toBe(0);
  });

  it("rolls the fill back when a later edit in the batch fails", () => {
    if (!h) return;
    const target = newEmptyWs("Fyld 4");
    expect(() =>
      applyEdits(h!, [
        {
          target: "fillWorkSpec",
          workSpecId: target,
          sections: toTemp(source),
          links,
        },
        { target: "workSpec", sectionId: -99_999, body: "<p>x</p>" },
      ]),
    ).toThrow(/unknown temporary section id/);
    expect(sectionsOf(h, target).length).toBe(0);
  });

  it("rejects positive or duplicate ids in a fill", () => {
    if (!h) return;
    const target = newEmptyWs("Fyld 5");
    const bad = toTemp(source);
    bad[1] = { ...bad[1]!, id: bad[0]!.id };
    expect(() =>
      applyEdits(h!, [
        { target: "fillWorkSpec", workSpecId: target, sections: bad, links },
      ]),
    ).toThrow(/unique negative integer/);
    expect(sectionsOf(h, target).length).toBe(0);
  });

  it("keeps the old one-step fillEmptyWorkSpec working", () => {
    if (!h) return;
    const target = newEmptyWs("Fyld 6");
    const res = fillEmptyWorkSpec(h, h, target, sourceWsId);
    expect(res.sectionsCopied).toBe(source.length);
    expect(() => fillEmptyWorkSpec(h!, h!, target, sourceWsId)).toThrow(
      expect.objectContaining({ code: "FILL_TARGET_NOT_EMPTY" }),
    );
  });
});
