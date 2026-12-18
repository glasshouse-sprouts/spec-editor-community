/**
 * Filling an empty work area with the sections of a standard (card 239).
 *
 * Two halves, so the editor can stage the fill as an ordinary unsaved
 * change and write it with the next Save:
 *
 *   - `readWorkSpecSections` reads the sections of one work area in a
 *     source file (a Molio standard or the user's own .moliospec).
 *     Read-only.
 *   - `applyWorkSpecFills` inserts staged sections into an empty work
 *     area of the open file. `applyEdits` calls it for the
 *     `fillWorkSpec` edit, inside the save's own transaction.
 *
 * Sections staged in the editor carry temporary NEGATIVE ids, so the
 * user can edit, rename or delete them before saving. Once the rows are
 * inserted, `remapFillTempIds` points those later edits at the real ids.
 *
 * The rule from the old dialog stays: the target must be empty
 * (`FILL_TARGET_NOT_EMPTY`), so a fill can never overwrite content.
 *
 * The work area also takes over the source's Molio links (basis,
 * paradigm, reference list, Molio revision): it becomes the standard,
 * so the reference panel lines its sections up with Molio's text. Its
 * own code, name, type, contract and people/date fields stay (owner
 * decision 2026-12-13). Unlike `importFromMoliospec`, the basis GUIDs
 * are copied, not cleared: they are the link the owner asked for.
 */

import type { Database } from "better-sqlite3";

import { CoreError, SectionBodyTooLongError } from "./errors.js";
import { sanitizeSectionBody } from "./sanitizeSectionBody.js";
import { SECTION_BODY_MAX_LENGTH } from "./sectionBodyAllowlist.js";
import type { MoliospecHandle } from "./io.js";
import type { WorkSpec } from "./types.js";

/** One section as it travels from the source into the target. */
export interface WorkSpecSectionCopy {
  /** Id in the source file, or a temporary negative id once staged. */
  id: number;
  /** Parent's id in the same numbering as `id`; `null` at root level. */
  parentId: number | null;
  sectionNo: number;
  heading: string;
  body: string;
  molioSectionGuid: string | null;
}

/**
 * A work area's Molio links, as a fill carries them from the source to
 * the target. Names follow the editor's reference panel.
 */
export interface WorkSpecMolioLinks {
  /** `molio_spec_guid` / `molio_spec_revision_guid`: the basis. */
  basisGuid: string | null;
  basisRevisionGuid: string | null;
  paradigmGuid: string | null;
  paradigmRevisionGuid: string | null;
  referencelistArea: string | null;
  referencelistAreaDate: string | null;
  molioSpecRevisionNo: string | null;
  molioSpecRevisionDate: string | null;
}

/** The `fillWorkSpec` edit: staged sections for one empty work area. */
export interface FillWorkSpecEdit {
  target: "fillWorkSpec";
  workSpecId: number;
  /** Every `id` and non-null `parentId` is a temporary negative id. */
  sections: WorkSpecSectionCopy[];
  /** The source's Molio links; they replace the target's. */
  links: WorkSpecMolioLinks;
}

/** The Molio links of a work area row. */
export function workSpecMolioLinks(ws: WorkSpec): WorkSpecMolioLinks {
  return {
    basisGuid: ws.molio_spec_guid,
    basisRevisionGuid: ws.molio_spec_revision_guid,
    paradigmGuid: ws.molio_work_spec_paradigm_guid,
    paradigmRevisionGuid: ws.molio_work_spec_paradigm_revision_guid,
    referencelistArea: ws.molio_referencelist_area,
    referencelistAreaDate: ws.molio_referencelist_area_date,
    molioSpecRevisionNo: ws.molio_spec_revision_no,
    molioSpecRevisionDate: ws.molio_spec_revision_date,
  };
}

const LINK_KEYS: ReadonlyArray<keyof WorkSpecMolioLinks> = [
  "basisGuid",
  "basisRevisionGuid",
  "paradigmGuid",
  "paradigmRevisionGuid",
  "referencelistArea",
  "referencelistAreaDate",
  "molioSpecRevisionNo",
  "molioSpecRevisionDate",
];

/** Write `links` over the target's Molio links. Caller owns the transaction. */
function setMolioLinks(
  db: Database,
  workSpecId: number,
  links: WorkSpecMolioLinks,
): void {
  db.prepare(
    `update work_spec set
      molio_spec_guid = ?, molio_spec_revision_guid = ?,
      molio_work_spec_paradigm_guid = ?, molio_work_spec_paradigm_revision_guid = ?,
      molio_referencelist_area = ?, molio_referencelist_area_date = ?,
      molio_spec_revision_no = ?, molio_spec_revision_date = ?
    where id = ?`,
  ).run(...LINK_KEYS.map((k) => links[k]), workSpecId);
}

/**
 * Read the sections of one work area, in id order, with their source
 * ids. Throws `WORKSPEC_NOT_FOUND` when the work area is missing.
 */
export function readWorkSpecSections(
  handle: MoliospecHandle,
  workSpecId: number,
): WorkSpecSectionCopy[] {
  const db = handle.db;
  const ws = db
    .prepare("select id from work_spec where id = ? limit 1")
    .get(workSpecId);
  if (!ws) {
    throw new CoreError(
      "WORKSPEC_NOT_FOUND",
      { side: "source", workSpecId },
      `readWorkSpecSections: work_spec id=${workSpecId} not found.`,
    );
  }
  const rows = db
    .prepare(
      "select id, section_no, heading, body, molio_section_guid, parent_id " +
        "from work_spec_section where work_spec_id = ? order by id",
    )
    .all(workSpecId) as Array<{
    id: number;
    section_no: number;
    heading: string;
    body: string | null;
    molio_section_guid: string | null;
    parent_id: number | null;
  }>;
  return rows.map((r) => ({
    id: r.id,
    parentId: r.parent_id,
    sectionNo: r.section_no,
    heading: r.heading,
    body: r.body ?? "",
    molioSectionGuid: r.molio_section_guid,
  }));
}

/** Throw `WORKSPEC_NOT_FOUND` / `FILL_TARGET_NOT_EMPTY` as the case is. */
export function assertEmptyTarget(db: Database, workSpecId: number): void {
  const ws = db
    .prepare("select id from work_spec where id = ? limit 1")
    .get(workSpecId);
  if (!ws) {
    throw new CoreError(
      "WORKSPEC_NOT_FOUND",
      { side: "target", workSpecId },
      `fill: target work_spec id=${workSpecId} not found.`,
    );
  }
  const { n } = db
    .prepare(
      "select count(*) as n from work_spec_section where work_spec_id = ?",
    )
    .get(workSpecId) as { n: number };
  if (n > 0) {
    throw new CoreError(
      "FILL_TARGET_NOT_EMPTY",
      { workSpecId, existingSectionCount: n },
      `fill: target work_spec id=${workSpecId} already has ${n} sections; refusing to fill.`,
    );
  }
}

/**
 * Insert `sections` into the (empty, already checked) target work area
 * and return a map from each section's `id` to its new row id. The
 * caller owns the transaction. Parent links are set in a second pass,
 * so the order of `sections` does not matter.
 */
export function insertSections(
  db: Database,
  workSpecId: number,
  sections: readonly WorkSpecSectionCopy[],
): Map<number, number> {
  const insert = db.prepare(
    "insert into work_spec_section (" +
      "work_spec_id, section_no, heading, body, molio_section_guid, parent_id" +
      ") values (?, ?, ?, ?, ?, null)",
  );
  const setParent = db.prepare(
    "update work_spec_section set parent_id = ? where id = ?",
  );
  const idMap = new Map<number, number>();
  for (const s of sections) {
    const r = insert.run(
      workSpecId,
      s.sectionNo,
      s.heading,
      s.body,
      s.molioSectionGuid,
    );
    idMap.set(s.id, Number(r.lastInsertRowid));
  }
  for (const s of sections) {
    if (s.parentId == null) continue;
    const parent = idMap.get(s.parentId);
    const child = idMap.get(s.id);
    // An orphan parent in the source stays a root section, as before.
    if (parent == null || child == null) continue;
    setParent.run(parent, child);
  }
  return idMap;
}

/** Shape checks on a staged fill, before anything is written. */
function validateFill(fill: FillWorkSpecEdit, seen: Set<number>): void {
  if (fill.sections.length === 0) {
    throw new CoreError(
      "FILL_SOURCE_EMPTY",
      { workSpecId: fill.workSpecId },
      `fillWorkSpec: no sections to insert into work_spec id=${fill.workSpecId}.`,
    );
  }
  const links = fill.links as unknown as Record<string, unknown> | null;
  if (
    links == null ||
    LINK_KEYS.some((k) => links[k] !== null && typeof links[k] !== "string")
  ) {
    throw new CoreError(
      "INTERNAL",
      {},
      `fillWorkSpec: links for work_spec id=${fill.workSpecId} must be strings or null.`,
    );
  }
  const own = new Set(fill.sections.map((s) => s.id));
  for (const s of fill.sections) {
    if (!Number.isInteger(s.id) || s.id >= 0 || seen.has(s.id)) {
      throw new CoreError(
        "INTERNAL",
        {},
        `fillWorkSpec: section id ${s.id} must be a unique negative integer.`,
      );
    }
    seen.add(s.id);
    if (s.parentId != null && !own.has(s.parentId)) {
      throw new CoreError(
        "INTERNAL",
        {},
        `fillWorkSpec: parent ${s.parentId} of section ${s.id} is not in the fill.`,
      );
    }
    if (s.body.length > SECTION_BODY_MAX_LENGTH) {
      throw new SectionBodyTooLongError(
        s.body.length,
        SECTION_BODY_MAX_LENGTH,
        `fillWorkSpec: body of section ${s.id} is ${s.body.length} characters`,
      );
    }
  }
}

/**
 * Insert every staged fill and set its Molio links. Bodies go through
 * `sanitizeSectionBody` like every other body `applyEdits` writes
 * (Task 105). Returns the
 * temporary-id → row-id map for `remapFillTempIds` and the number of
 * rows inserted. The caller owns the transaction.
 */
export function applyWorkSpecFills(
  db: Database,
  fills: readonly FillWorkSpecEdit[],
): { idMap: Map<number, number>; inserted: number } {
  const seen = new Set<number>();
  const targets = new Set<number>();
  for (const fill of fills) {
    validateFill(fill, seen);
    if (targets.has(fill.workSpecId)) {
      throw new CoreError(
        "INTERNAL",
        {},
        `fillWorkSpec: work_spec id=${fill.workSpecId} is filled twice.`,
      );
    }
    targets.add(fill.workSpecId);
    assertEmptyTarget(db, fill.workSpecId);
  }
  const idMap = new Map<number, number>();
  let inserted = 0;
  for (const fill of fills) {
    const clean = fill.sections.map((s) => ({
      ...s,
      body: sanitizeSectionBody(s.body),
    }));
    for (const [tmp, real] of insertSections(db, fill.workSpecId, clean)) {
      idMap.set(tmp, real);
    }
    setMolioLinks(db, fill.workSpecId, fill.links);
    inserted += clean.length;
  }
  return { idMap, inserted };
}

/** The edits that can point at a work-area section by id. */
type SectionRefEdit =
  | { target: "workSpec"; sectionId: number; body: string }
  | {
      target: "sectionCreate";
      specKind: "workSpec" | "bdb";
      parentId: number | null;
    }
  | { target: "sectionRename"; specKind: "workSpec" | "bdb"; sectionId: number }
  | {
      target: "sectionDelete";
      specKind: "workSpec" | "bdb";
      sectionId: number;
    };

function realId(idMap: ReadonlyMap<number, number>, id: number): number {
  if (id >= 0) return id;
  const real = idMap.get(id);
  if (real == null) {
    throw new CoreError(
      "INTERNAL",
      {},
      `applyEdits: unknown temporary section id ${id}.`,
    );
  }
  return real;
}

/**
 * Point edits made to staged sections at their new row ids. Only
 * work-area section references can be temporary; everything else
 * passes through untouched.
 */
export function remapFillTempIds<E extends { target: string }>(
  edits: readonly E[],
  idMap: ReadonlyMap<number, number>,
): E[] {
  return edits.map((e) => {
    const r = e as unknown as SectionRefEdit;
    switch (r.target) {
      case "workSpec":
        return { ...e, sectionId: realId(idMap, r.sectionId) };
      case "sectionCreate":
        if (r.specKind !== "workSpec" || r.parentId == null) return e;
        return { ...e, parentId: realId(idMap, r.parentId) };
      case "sectionRename":
      case "sectionDelete":
        if (r.specKind !== "workSpec") return e;
        return { ...e, sectionId: realId(idMap, r.sectionId) };
      default:
        return e;
    }
  });
}
