/**
 * Card 219 - what the search field searches, and how its hits are
 * grouped. Pure: no React, no DOM.
 *
 * Searched (owner's decision 2026-11-08): section headings and bodies in
 * every work area (arbejdsbeskrivelse) and BDB in the open file, as the
 * user sees them now - unsaved body edits included, descriptions waiting
 * to be deleted left out. Control plans and metadata are not searched.
 * Nothing leaves the renderer.
 */
import type { FilePayload, SectionData } from "../../../shared/ipc.js";
import {
  computeSectionPaths,
  comparePathNumeric,
} from "../compare/sectionPath.js";
import { getEffectiveBody, isPendingDelete, type EditMap } from "../edits.js";
import {
  searchSections,
  type SearchSectionHit,
  type SearchSectionInput,
} from "./searchSections.js";

/** Fewer characters than this give no search (one letter matches everything). */
export const SEARCH_MIN_CHARS = 2;

export interface SearchGroup {
  specKind: "workSpec" | "bdb";
  specId: number;
  /** Work area code ("S211.01"), or null (BDBs and work areas without one). */
  code: string | null;
  name: string;
  hits: SearchResultHit[];
}

export interface SearchResultHit extends SearchSectionHit {
  /** The dotted number shown in the outline, e.g. "2.3". */
  path: string;
}

export interface SearchResults {
  groups: SearchGroup[];
  hitCount: number;
}

function inTreeOrder(sections: SectionData[]): {
  ordered: SectionData[];
  paths: Map<number, string>;
} {
  const paths = computeSectionPaths(sections);
  const ordered = [...sections].sort((a, b) =>
    comparePathNumeric(paths.get(a.id) ?? "", paths.get(b.id) ?? ""),
  );
  return { ordered, paths };
}

/** Search the open file. A query under SEARCH_MIN_CHARS gives nothing. */
export function buildSearchResults(
  data: FilePayload,
  edits: EditMap,
  query: string,
): SearchResults {
  const groups: SearchGroup[] = [];
  let hitCount = 0;
  if (query.trim().length < SEARCH_MIN_CHARS) return { groups, hitCount };

  const docs: {
    specKind: "workSpec" | "bdb";
    specId: number;
    code: string | null;
    name: string;
    sections: SectionData[];
  }[] = [
    ...data.workSpecs
      .filter((w) => !isPendingDelete(edits, "workSpec", w.id))
      .map((w) => ({
        specKind: "workSpec" as const,
        specId: w.id,
        code: w.workAreaCode,
        name: w.workAreaName,
        sections: data.sectionsByWorkSpec[w.id] ?? [],
      })),
    ...data.bdbs
      .filter((b) => !isPendingDelete(edits, "bdb", b.id))
      .map((b) => ({
        specKind: "bdb" as const,
        specId: b.id,
        code: null,
        name: b.name,
        sections: data.sectionsByBdb[b.id] ?? [],
      })),
  ];

  for (const doc of docs) {
    const { ordered, paths } = inTreeOrder(doc.sections);
    const inputs: SearchSectionInput[] = ordered.map((s) => ({
      specKind: doc.specKind,
      specId: doc.specId,
      specName: doc.name,
      sectionId: s.id,
      sectionNo: s.sectionNo,
      heading: s.heading,
      body: getEffectiveBody(edits, doc.specKind, s.id, s.body),
    }));
    const hits = searchSections(inputs, query, {
      headings: true,
      decodeAllEntities: true,
    });
    if (hits.length === 0) continue;
    hitCount += hits.length;
    groups.push({
      specKind: doc.specKind,
      specId: doc.specId,
      code: doc.code,
      name: doc.name,
      hits: hits.map((h) => ({ ...h, path: paths.get(h.sectionId) ?? "" })),
    });
  }
  return { groups, hitCount };
}
