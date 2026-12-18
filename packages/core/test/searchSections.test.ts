/**
 * Card 219 - the shared search (`searchSections`). The MCP tool's answer
 * is pinned by mcp-server/test/searchSectionsParity.test.ts; this file
 * covers the options the app's search field uses.
 */
import { describe, expect, it } from "vitest";

import {
  searchSections,
  sectionHtmlToText,
  type SearchSectionInput,
} from "../src/searchSections.js";

function sec(
  over: Partial<SearchSectionInput> & { sectionId: number },
): SearchSectionInput {
  return {
    specKind: "workSpec",
    specId: 1,
    specName: "Betonelementer",
    sectionNo: 1,
    heading: "Udførelse",
    body: "<p>tekst</p>",
    ...over,
  };
}

describe("sectionHtmlToText", () => {
  it("default: the six entities the MCP tool always decoded, nothing more", () => {
    expect(
      sectionHtmlToText(
        "<p>a&nbsp;b &amp; &lt;x&gt; &quot;c&quot; &#39;d&#39; f&aelig;</p>",
      ),
    ).toBe(`a b & <x> "c" 'd' f&aelig;`);
  });

  it("decodeAllEntities: named Danish letters and numeric entities too", () => {
    expect(
      sectionHtmlToText(
        "<p>G&aelig;ldende &Oslash;st &aring; &#230; &#xE6; &plusmn;</p>",
        true,
      ),
    ).toBe("Gældende Øst å æ æ ±");
  });

  it("decodeAllEntities: an escaped entity stays text (&amp;aelig; -> &aelig;)", () => {
    expect(sectionHtmlToText("<p>&amp;aelig; &amp; x</p>", true)).toBe(
      "&aelig; & x",
    );
  });

  it("decodeAllEntities: an unknown entity is left as it is", () => {
    expect(sectionHtmlToText("<p>&foo; &#0;</p>", true)).toBe("&foo; &#0;");
  });
});

describe("searchSections", () => {
  it("is case-insensitive and gives one hit per section, at the first match", () => {
    const hits = searchSections(
      [sec({ sectionId: 1, body: "<p>Fuge og FUGE</p>" })],
      "fuge",
    );
    expect(hits).toHaveLength(1);
    expect(hits[0]!.snippet).toBe("Fuge og FUGE");
    expect(hits[0]!.matchStart).toBe(0);
    expect(hits[0]!.matchLength).toBe(4);
    expect(hits[0]!.inHeading).toBe(false);
  });

  it("cuts the snippet 60 characters either side, with … and the right matchStart", () => {
    const body = `<p>${"a".repeat(100)}MATCH${"b".repeat(100)}</p>`;
    const [hit] = searchSections([sec({ sectionId: 1, body })], "match");
    expect(hit!.snippet).toBe(`…${"a".repeat(60)}MATCH${"b".repeat(60)}…`);
    expect(hit!.snippet.substr(hit!.matchStart, hit!.matchLength)).toBe(
      "MATCH",
    );
  });

  it("headings: off by default, on finds a heading-only match", () => {
    const s = [
      sec({ sectionId: 1, heading: "Fuger og samlinger", body: "<p>x</p>" }),
    ];
    expect(searchSections(s, "fuger")).toHaveLength(0);
    const [hit] = searchSections(s, "fuger", { headings: true });
    expect(hit!.inHeading).toBe(true);
    expect(hit!.snippet).toBe("Fuger og samlinger");
    expect(hit!.matchStart).toBe(0);
  });

  it("headings: a body match wins over the heading", () => {
    const s = [
      sec({ sectionId: 1, heading: "Fuger", body: "<p>om fuger her</p>" }),
    ];
    const [hit] = searchSections(s, "fuger", { headings: true });
    expect(hit!.inHeading).toBe(false);
    expect(hit!.snippet).toBe("om fuger her");
  });

  it("decodeAllEntities makes &aelig; findable as æ", () => {
    const s = [sec({ sectionId: 1, body: "<p>G&aelig;ldende dato</p>" })];
    expect(searchSections(s, "gældende")).toHaveLength(0);
    expect(
      searchSections(s, "gældende", { decodeAllEntities: true }),
    ).toHaveLength(1);
  });

  it("keeps the input order and stops at the limit", () => {
    const s = [1, 2, 3, 4].map((id) =>
      sec({ sectionId: id, body: "<p>ord</p>" }),
    );
    expect(searchSections(s, "ord").map((h) => h.sectionId)).toEqual([
      1, 2, 3, 4,
    ]);
    expect(
      searchSections(s, "ord", { limit: 2 }).map((h) => h.sectionId),
    ).toEqual([1, 2]);
    expect(searchSections(s, "ord", { limit: 0 })).toEqual([]);
  });

  it("a blank query gives no hits", () => {
    const s = [sec({ sectionId: 1, body: "<p>a b</p>" })];
    expect(searchSections(s, "")).toEqual([]);
    expect(searchSections(s, "   ", { headings: true })).toEqual([]);
  });

  it("does not match across tags as if they were not there", () => {
    const s = [sec({ sectionId: 1, body: "<p>be<b>ton</b></p>" })];
    expect(searchSections(s, "beton")).toHaveLength(0);
    expect(searchSections(s, "be ton")).toHaveLength(1);
  });
});
