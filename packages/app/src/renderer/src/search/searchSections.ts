/**
 * Search in section headings and bodies (card 219).
 *
 * THIS FILE EXISTS TWICE, BYTE FOR BYTE:
 *   packages/core/src/searchSections.ts
 *   packages/app/src/renderer/src/search/searchSections.ts
 * The renderer cannot import core (rendererCoreImportBan.test.ts), so
 * the owner chose two copies kept equal by a test (2026-11-08, as for
 * card 188). `packages/core/test/searchSectionsParity.test.ts` fails if
 * the two files differ. Change both, or neither.
 *
 * Users: the MCP tool `search_sections` (bodies only, a limit, the same
 * answer as before card 219) and the search field in the app and the
 * online reader (headings too, all entities decoded, no limit).
 *
 * Pure: no imports, no DOM, no I/O. Case-insensitive substring match.
 */

/** One section to search, with the description it belongs to. */
export interface SearchSectionInput {
  specKind: "workSpec" | "bdb";
  specId: number;
  specName: string;
  sectionId: number;
  sectionNo: number;
  heading: string;
  /** HTML body as stored in the file. */
  body: string;
}

export interface SearchSectionsOptions {
  /** Stop after this many hits. Default: no limit. */
  limit?: number;
  /** Also match the heading when the body does not match. Default false. */
  headings?: boolean;
  /**
   * Decode every HTML entity (&aelig; &#230; ...), not only the six the
   * MCP tool has always decoded. Default false, so the MCP tool answers
   * as before.
   */
  decodeAllEntities?: boolean;
}

export interface SearchSectionHit {
  specKind: "workSpec" | "bdb";
  specId: number;
  specName: string;
  sectionId: number;
  sectionNo: number;
  heading: string;
  /** Up to 60 characters either side of the first match, with "…". */
  snippet: string;
  /** True when only the heading matched (the snippet is the heading). */
  inHeading: boolean;
  /** Where the match starts in `snippet`, and its length. */
  matchStart: number;
  matchLength: number;
}

const SNIPPET_CONTEXT = 60;

const NAMED_ENTITIES: Record<string, string> = {
  aelig: "æ",
  AElig: "Æ",
  oslash: "ø",
  Oslash: "Ø",
  aring: "å",
  Aring: "Å",
  auml: "ä",
  Auml: "Ä",
  ouml: "ö",
  Ouml: "Ö",
  uuml: "ü",
  Uuml: "Ü",
  eacute: "é",
  Eacute: "É",
  egrave: "è",
  szlig: "ß",
  deg: "°",
  micro: "µ",
  plusmn: "±",
  sup2: "²",
  sup3: "³",
  times: "×",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  laquo: "«",
  raquo: "»",
  bdquo: "„",
  ldquo: "“",
  rdquo: "”",
  lsquo: "‘",
  rsquo: "’",
  shy: "",
};

function decodeRest(text: string): string {
  return text.replace(
    /&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]*);/g,
    (whole, ent: string) => {
      if (ent[0] === "#") {
        const code =
          ent[1] === "x" || ent[1] === "X"
            ? parseInt(ent.slice(2), 16)
            : parseInt(ent.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : whole;
      }
      return NAMED_ENTITIES[ent] ?? whole;
    },
  );
}

/**
 * HTML to plain text. With `decodeAllEntities` false this is exactly the
 * MCP server's `htmlToText` from before card 219.
 */
export function sectionHtmlToText(
  html: string,
  decodeAllEntities = false,
): string {
  const text = html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<\/?[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, decodeAllEntities ? "&amp;amp;" : "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
  const decoded = decodeAllEntities
    ? decodeRest(text).replace(/&amp;amp;/g, "&")
    : text;
  return decoded.replace(/\s+/g, " ").trim();
}

function snippetAround(
  text: string,
  idx: number,
  needleLength: number,
): { snippet: string; matchStart: number } {
  const start = Math.max(0, idx - SNIPPET_CONTEXT);
  const end = Math.min(text.length, idx + needleLength + SNIPPET_CONTEXT);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < text.length ? "…" : "";
  return {
    snippet: `${prefix}${text.slice(start, end)}${suffix}`,
    matchStart: prefix.length + (idx - start),
  };
}

/**
 * Search the sections in the order given. One hit per section, at the
 * first match in the body (or in the heading, see `headings`). An empty
 * or blank query gives no hits.
 */
export function searchSections(
  sections: readonly SearchSectionInput[],
  query: string,
  options: SearchSectionsOptions = {},
): SearchSectionHit[] {
  const hits: SearchSectionHit[] = [];
  if (query.trim().length === 0) return hits;
  const needle = query.toLowerCase();
  const limit = options.limit ?? Infinity;
  if (limit <= 0) return hits;
  for (const s of sections) {
    const text = sectionHtmlToText(s.body, options.decodeAllEntities);
    const idx = text.toLowerCase().indexOf(needle);
    let found: { snippet: string; matchStart: number } | null = null;
    let inHeading = false;
    if (idx >= 0) {
      found = snippetAround(text, idx, needle.length);
    } else if (options.headings) {
      const hIdx = s.heading.toLowerCase().indexOf(needle);
      if (hIdx >= 0) {
        found = { snippet: s.heading, matchStart: hIdx };
        inHeading = true;
      }
    }
    if (found === null) continue;
    hits.push({
      specKind: s.specKind,
      specId: s.specId,
      specName: s.specName,
      sectionId: s.sectionId,
      sectionNo: s.sectionNo,
      heading: s.heading,
      snippet: found.snippet,
      inHeading,
      matchStart: found.matchStart,
      matchLength: needle.length,
    });
    if (hits.length >= limit) break;
  }
  return hits;
}
