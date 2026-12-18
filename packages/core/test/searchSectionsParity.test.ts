/**
 * Card 219 - the search exists twice, because the renderer cannot import
 * core (packages/app/test/rendererCoreImportBan.test.ts). The owner chose
 * two copies kept equal by this test (2026-11-08):
 *   packages/core/src/searchSections.ts
 *   packages/app/src/renderer/src/search/searchSections.ts
 * They must be the same file, byte for byte, and answer the same.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import * as app from "../../app/src/renderer/src/search/searchSections.js";
import * as core from "../src/searchSections.js";

const CORE = resolve(__dirname, "../src/searchSections.ts");
const APP = resolve(
  __dirname,
  "../../app/src/renderer/src/search/searchSections.ts",
);

describe("searchSections: the core copy and the app copy", () => {
  it("are the same file, byte for byte", () => {
    expect(readFileSync(APP, "utf8")).toBe(readFileSync(CORE, "utf8"));
  });

  it("answer the same", () => {
    const sections: core.SearchSectionInput[] = [
      {
        specKind: "workSpec",
        specId: 1,
        specName: "A",
        sectionId: 1,
        sectionNo: 1,
        heading: "Fuger",
        body: "<p>G&aelig;ldende fuge</p>",
      },
      {
        specKind: "bdb",
        specId: 2,
        specName: "B",
        sectionId: 2,
        sectionNo: 3,
        heading: "Montage",
        body: `<p>${"x".repeat(90)} fuge</p>`,
      },
    ];
    for (const opts of [
      {},
      { headings: true },
      { decodeAllEntities: true, headings: true },
      { limit: 1 },
    ]) {
      for (const q of ["fuge", "gældende", "fuger", "x"]) {
        expect(app.searchSections(sections, q, opts)).toEqual(
          core.searchSections(sections, q, opts),
        );
      }
    }
  });
});
