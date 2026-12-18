/**
 * Card 219 - what the app's search field searches (buildSearchResults):
 * the open file as the user sees it now, headings and bodies, grouped
 * per description in tree order.
 */
import { resolve } from "node:path";

import { openMoliospec, readMoliospec } from "@molio2-editor/core";
import { beforeAll, describe, expect, it } from "vitest";

import {
  EMPTY_EDITS,
  markDelete,
  setSectionBody,
} from "../src/renderer/src/edits.js";
import { buildSearchResults } from "../src/renderer/src/search/buildSearchResults.js";
import type { FilePayload } from "../src/shared/ipc.js";
import { buildFilePayload } from "../src/shared/buildFilePayload.js";

const SHOWOFF = resolve(
  __dirname,
  "../../../0900 Examples/synthetic-showoff-project.moliospec",
);

let data: FilePayload;

beforeAll(async () => {
  const h = await openMoliospec(SHOWOFF, { migrate: true });
  try {
    data = buildFilePayload(readMoliospec(h), {
      path: "local:1/x.moliospec",
      mtimeMs: 1,
      migration: h.migration,
    });
  } finally {
    await h.close();
  }
});

describe("buildSearchResults", () => {
  it("groups body hits per description, with code, name and dotted number", () => {
    const r = buildSearchResults(data, EMPTY_EDITS, "afsnitstekst 2");
    expect(r.hitCount).toBe(3);
    expect(r.groups.map((g) => `${g.specKind} ${g.code} ${g.name}`)).toEqual([
      "workSpec WA-01 Arbejdsbeskrivelse A",
      "workSpec WA-02 Arbejdsbeskrivelse B",
      "workSpec WA-03 Paradigme",
    ]);
    const hit = r.groups[0]!.hits[0]!;
    expect(hit.path).toBe("1.2");
    expect(hit.heading).toBe("Afsnit 2");
    expect(hit.snippet).toBe("Syntetisk afsnitstekst 2.");
    expect(hit.snippet.substr(hit.matchStart, hit.matchLength)).toBe(
      "afsnitstekst 2",
    );
  });

  it("searches BDBs and headings (a heading-only hit is marked)", () => {
    const r = buildSearchResults(data, EMPTY_EDITS, "bdb-afsnit 3");
    expect(r.hitCount).toBe(4);
    expect(r.groups.every((g) => g.specKind === "bdb")).toBe(true);
    expect(r.groups[0]!.hits[0]!.inHeading).toBe(true);
    expect(r.groups[0]!.code).toBeNull();
  });

  it("searches an unsaved body edit, not the body on disk", () => {
    const edits = setSectionBody(
      EMPTY_EDITS,
      "workSpec",
      3,
      "<p>Ny tekst om fugeb&aring;nd</p>",
      "<p>Syntetisk afsnitstekst 3.</p>",
    );
    expect(buildSearchResults(data, EMPTY_EDITS, "fugebånd").hitCount).toBe(0);
    const r = buildSearchResults(data, edits, "fugebånd");
    expect(r.hitCount).toBe(1);
    expect(r.groups[0]!.hits[0]!.sectionId).toBe(3);
    expect(buildSearchResults(data, edits, "afsnitstekst 3").hitCount).toBe(2);
  });

  it("leaves out descriptions waiting to be deleted", () => {
    const edits = markDelete(markDelete(EMPTY_EDITS, "workSpec", 1), "bdb", 2);
    expect(buildSearchResults(data, edits, "afsnitstekst 2").hitCount).toBe(2);
    expect(buildSearchResults(data, edits, "bdb-tekst 1").hitCount).toBe(3);
  });

  it("gives nothing under two characters, and for no match", () => {
    expect(buildSearchResults(data, EMPTY_EDITS, "a").groups).toEqual([]);
    expect(buildSearchResults(data, EMPTY_EDITS, "  ").groups).toEqual([]);
    expect(buildSearchResults(data, EMPTY_EDITS, "findes-ikke").hitCount).toBe(
      0,
    );
  });
});
