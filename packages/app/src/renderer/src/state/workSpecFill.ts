/**
 * Card 239 — fill an empty work area with a standard's sections as an
 * ordinary unsaved change.
 *
 * One click stages a `workSpecFill` patch in the edit buffer. Nothing
 * is written to disk: the file counts as changed, the sections show at
 * once with temporary NEGATIVE ids, and the user can edit them like any
 * other section. Save sends a `fillWorkSpec` edit; core inserts the
 * rows and points the other edits at the new ids.
 *
 * The work area also takes over the source's Molio links (basis,
 * paradigm, reference list, Molio revision), shown at once and written
 * at Save, so it becomes the standard and not just its text.
 *
 * Fortryd (`undoWorkSpecFill`) removes the fill AND every pending edit
 * in that work area, so it is empty again, as it was before the click
 * (the target had to be empty, so there is nothing else to keep).
 */

import type {
  EditRequest,
  FilePayload,
  FillLinks,
  FillSection,
  SectionData,
  WorkSpecInfo,
} from "../../../shared/ipc.js";
import type { EditMap, EditPatch } from "../edits.js";

export type WorkSpecFillPatch = Extract<EditPatch, { kind: "workSpecFill" }>;

/** `workSpecFill:<workSpecId>` — at most one pending fill per work area. */
export function workSpecFillKey(workSpecId: number): string {
  return `workSpecFill:${workSpecId}`;
}

/**
 * Temporary ids for staged sections. Negative, so they never meet a
 * disk id, and never reused in a session, so a fill, Fortryd and a new
 * fill cannot mix up pending edits. Starts far below the small negative
 * keys `sectionCreate` uses, though those are only map keys.
 */
let nextTempId = -1_000_000;

/** The source's sections, renumbered to fresh temporary ids. */
export function toStagedSections(
  sections: readonly FillSection[],
): FillSection[] {
  const tmp = new Map<number, number>();
  for (const s of sections) tmp.set(s.id, nextTempId--);
  return sections.map((s) => ({
    ...s,
    id: tmp.get(s.id)!,
    parentId: s.parentId == null ? null : (tmp.get(s.parentId) ?? null),
  }));
}

/** The pending fill for a work area, if any. */
export function getWorkSpecFill(
  map: EditMap,
  workSpecId: number,
): WorkSpecFillPatch | null {
  const p = map[workSpecFillKey(workSpecId)];
  return p && p.kind === "workSpecFill" ? p : null;
}

/**
 * Stage a fill. Refuses (returns the map unchanged) when the work area
 * already has a pending fill; the caller checks that it has no
 * sections on disk, and core checks again at save
 * (`FILL_TARGET_NOT_EMPTY`).
 */
export function stageWorkSpecFill(
  map: EditMap,
  input: {
    workSpecId: number;
    sourceLabel: string;
    sections: readonly FillSection[];
    links: FillLinks;
  },
): EditMap {
  if (input.sections.length === 0) return map;
  if (getWorkSpecFill(map, input.workSpecId)) return map;
  const patch: WorkSpecFillPatch = {
    kind: "workSpecFill",
    workSpecId: input.workSpecId,
    sourceLabel: input.sourceLabel,
    sections: toStagedSections(input.sections),
    links: { ...input.links },
  };
  return { ...map, [workSpecFillKey(input.workSpecId)]: patch };
}

/** True when a patch is a pending edit inside the given filled area. */
function belongsToFill(
  patch: EditPatch,
  key: string,
  workSpecId: number,
  ids: ReadonlySet<number>,
): boolean {
  switch (patch.kind) {
    case "body": {
      const [kind, id] = key.split(":");
      return kind === "workSpec" && ids.has(Number(id));
    }
    case "sectionRename":
    case "sectionDelete":
      return patch.specKind === "workSpec" && ids.has(patch.sectionId);
    case "sectionCreate":
      // The area was empty before the fill, so every pending create in
      // it was made on top of the fill (or would land next to it).
      return patch.specKind === "workSpec" && patch.specId === workSpecId;
    default:
      return false;
  }
}

/** Fortryd: drop the fill and every pending edit inside that work area. */
export function undoWorkSpecFill(map: EditMap, workSpecId: number): EditMap {
  const fill = getWorkSpecFill(map, workSpecId);
  if (!fill) return map;
  const ids = new Set(fill.sections.map((s) => s.id));
  const next: Record<string, EditPatch> = {};
  for (const [key, patch] of Object.entries(map)) {
    if (key === workSpecFillKey(workSpecId)) continue;
    if (belongsToFill(patch, key, workSpecId, ids)) continue;
    next[key] = patch;
  }
  return next;
}

/** The staged sections, shaped like sections read from the file. */
function toSectionData(s: FillSection): SectionData {
  return {
    id: s.id,
    sectionNo: s.sectionNo,
    heading: s.heading,
    body: s.body,
    parentId: s.parentId,
    pfbbSectionId: null,
  };
}

/** The work area with the fill's Molio links in place of its own. */
function withLinks(ws: WorkSpecInfo, links: FillLinks): WorkSpecInfo {
  const { molioSpecRevisionNo, molioSpecRevisionDate, ...refs } = links;
  return {
    ...ws,
    refs,
    locked: { ...ws.locked, molioSpecRevisionNo, molioSpecRevisionDate },
  };
}

/**
 * Show pending fills: every filled work area that is still empty in
 * `data` gets the staged sections and the source's Molio links. Runs
 * before the other overlays, so body edits and renames on the staged
 * sections show too.
 */
export function overlayWorkSpecFills(
  data: FilePayload,
  map: EditMap,
): FilePayload {
  const fills = new Map<number, WorkSpecFillPatch>();
  for (const patch of Object.values(map)) {
    if (patch.kind !== "workSpecFill") continue;
    const onDisk = data.sectionsByWorkSpec[patch.workSpecId] ?? [];
    if (onDisk.length === 0) fills.set(patch.workSpecId, patch);
  }
  if (fills.size === 0) return data;
  const sectionsByWorkSpec = { ...data.sectionsByWorkSpec };
  for (const [id, patch] of fills) {
    sectionsByWorkSpec[id] = patch.sections.map(toSectionData);
  }
  const workSpecs = data.workSpecs.map((ws) => {
    const patch = fills.get(ws.id);
    return patch ? withLinks(ws, patch.links) : ws;
  });
  return { ...data, sectionsByWorkSpec, workSpecs };
}

/** The save-time edit for a pending fill. */
export function toFillEditRequest(patch: WorkSpecFillPatch): EditRequest {
  return {
    target: "fillWorkSpec",
    workSpecId: patch.workSpecId,
    sections: patch.sections,
    links: patch.links,
  };
}
