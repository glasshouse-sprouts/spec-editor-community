/**
 * Leave text in chosen colours out of an export (card 241).
 *
 * The user picks highlight backgrounds and / or text colours under
 * "Udelad tekst med disse farver" in the Export options dialog. Every
 * run carrying one of those marks is removed from the exported PDF or
 * Word document, text and all; the file itself is never touched. The
 * typical use is a company's own guidance notes, written in a colour,
 * that must stay in the file for the next project but not be printed.
 *
 * Pure: HTML in, HTML out, no I/O. Needs `DOMParser` (renderer / jsdom),
 * like `stripHighlights`.
 *
 * Removal rules
 * -------------
 * - A matching `<mark class="bg-…">` / `<span class="tc-…">` goes with
 *   everything inside it (nested bold, links, other colours).
 * - Elements that become empty BECAUSE of a removal go too, walking
 *   upwards: inline wrappers (`<strong>` around the removed run),
 *   paragraphs, list items, lists, headings, quotes. Content that was
 *   already empty is left alone, so a deliberate blank paragraph stays.
 * - Tables keep their grid: a cell that becomes empty stays as an empty
 *   cell. A row goes only when every cell in it is empty, and the
 *   table goes when it has no rows left.
 * - A colour run that was a line of its own (`…<br>run<br>…`) takes one
 *   of its line breaks with it, so no blank line is left behind. Inside
 *   a line, the double space left by the removal is collapsed.
 *
 * A section whose text is all in an omitted colour ends up with an
 * empty body. Callers apply this BEFORE the Compact filter, so Compact
 * then hides it like any other empty section (owner decision
 * 2026-12-15); without Compact the heading stays with no text.
 */

import type { SectionData } from "../../../shared/ipc.js";
import type { MarkKind } from "./markKinds.js";
import { stripHighlights } from "./stripHighlights.js";

/** Inline wrappers: removed together with a run that was all they held. */
const INLINE = new Set([
  "a",
  "b",
  "code",
  "em",
  "i",
  "mark",
  "s",
  "span",
  "strong",
  "sub",
  "sup",
  "u",
]);

/** Elements removed when a removal leaves them empty. */
const PRUNABLE = new Set([
  ...INLINE,
  "blockquote",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "li",
  "ol",
  "p",
  "ul",
]);

/** Kept even when empty: these are table structure, handled apart. */
const TABLE_PARTS = new Set(["td", "th", "tr", "tbody", "thead", "tfoot"]);

/**
 * Return `html` without the runs carrying one of `kindsToOmit`, and
 * without the elements those removals left empty (see module comment).
 * Empty / nullish input gives `""`; no kinds, or no marks in the body,
 * gives the input unchanged.
 */
export function omitMarkedText(
  html: string | null | undefined,
  kindsToOmit: ReadonlySet<MarkKind>,
): string {
  if (!html) return "";
  if (kindsToOmit.size === 0) return html;
  // Most bodies carry no marks at all.
  if (!html.includes("bg-") && !html.includes("tc-")) return html;

  const doc = new DOMParser().parseFromString(
    `<div>${html}</div>`,
    "text/html",
  );
  const root = doc.body.firstElementChild;
  if (!root) return html;

  const selectors: string[] = [];
  for (const k of kindsToOmit) {
    selectors.push(`${k.startsWith("bg-") ? "mark" : "span"}.${k}`);
  }
  const matches = Array.from(
    root.querySelectorAll<HTMLElement>(selectors.join(",")),
  );
  if (matches.length === 0) return html;

  for (const el of matches) {
    // A match nested inside an earlier match is already gone.
    if (!root.contains(el)) continue;
    removeRun(el, root);
  }
  return root.innerHTML;
}

/**
 * Bind `omitMarkedText` to a set of kinds, or return undefined when the
 * set is empty / missing, so callers can skip the pass entirely.
 */
export function omitBodyFor(
  kinds: ReadonlySet<MarkKind> | undefined,
): ((html: string) => string) | undefined {
  if (!kinds || kinds.size === 0) return undefined;
  return (html: string) => omitMarkedText(html, kinds);
}

/** The colour options of the Export options dialog, as the builders take them. */
export interface ExportMarkOptions {
  /** "Skjul markeringer" / "Skjul skriftfarver": the colour goes, the text stays. */
  hideMarkKinds?: ReadonlySet<MarkKind>;
  /** "Udelad tekst med disse farver": the text goes. Wins over hide. */
  omitMarkKinds?: ReadonlySet<MarkKind>;
}

/**
 * Apply both colour options to every section body: omit first, then
 * hide. Omitting first is what makes "Udelad" win when the same colour
 * is chosen under both (owner decision 5, 2026-12-15). Returns the
 * input array itself when neither option is set; otherwise new section
 * objects (the caller's data is never mutated).
 *
 * Use this on the section list BEFORE the Compact filter sees it.
 */
export function applyExportMarkOptions(
  sections: SectionData[],
  opts: ExportMarkOptions,
): SectionData[] {
  const omit = omitBodyFor(opts.omitMarkKinds);
  const hide =
    opts.hideMarkKinds && opts.hideMarkKinds.size > 0
      ? opts.hideMarkKinds
      : undefined;
  if (!omit && !hide) return sections;
  return sections.map((s) => {
    if (!s.body) return s;
    let body = omit ? omit(s.body) : s.body;
    if (hide) body = stripHighlights(body, hide);
    return body === s.body ? s : { ...s, body };
  });
}

/* ------------------------------------------------------------------ */
/*  Internals                                                         */
/* ------------------------------------------------------------------ */

function removeRun(run: Element, root: Element): void {
  // Take inline wrappers that held nothing but this run with it, so the
  // line-break and space tidying below sees the run's real neighbours
  // (`A <strong><span class="tc-blue">B</span></strong> C` → `A C`).
  let el: Element = run;
  for (;;) {
    const up: Element | null = el.parentElement;
    if (!up || up === root || !INLINE.has(up.tagName.toLowerCase())) break;
    if (!holdsOnly(up, el)) break;
    el = up;
  }
  const parent = el.parentNode;
  if (!parent) return;
  const prev = el.previousSibling;
  const next = el.nextSibling;
  parent.removeChild(el);
  dropOneLineBreak(prev, next);
  tidySpaces(prev, next);
  if (parent instanceof Element) pruneUpwards(parent, root);
}

/** True when `child` is the only thing in `parent` apart from blank text. */
function holdsOnly(parent: Element, child: Element): boolean {
  for (const n of Array.from(parent.childNodes)) {
    if (n === child) continue;
    if (n.nodeType === 3 && (n.textContent ?? "").trim() === "") continue;
    return false;
  }
  return true;
}

/** Skip whitespace-only text nodes. */
function meaningfulSibling(
  node: ChildNode | null,
  dir: "prev" | "next",
): ChildNode | null {
  let n = node;
  while (n && n.nodeType === 3 && (n.textContent ?? "").trim() === "") {
    n = dir === "prev" ? n.previousSibling : n.nextSibling;
  }
  return n;
}

function isBr(n: ChildNode | null): n is Element {
  return n != null && n.nodeType === 1 && (n as Element).tagName === "BR";
}

/**
 * The removed run sat on a line of its own: drop the line break after
 * it, or, at the end of the block, the one before it.
 */
function dropOneLineBreak(
  prev: ChildNode | null,
  next: ChildNode | null,
): void {
  const after = meaningfulSibling(next, "next");
  const before = meaningfulSibling(prev, "prev");
  if (isBr(after) && (before == null || isBr(before))) {
    after.remove();
    return;
  }
  if (after == null && isBr(before)) before.remove();
}

/** Collapse the double space a removal inside a line leaves behind. */
function tidySpaces(prev: ChildNode | null, next: ChildNode | null): void {
  const prevText = prev && prev.nodeType === 3 ? prev : null;
  const nextText = next && next.nodeType === 3 ? next : null;
  if (prevText && nextText) {
    const a = prevText.textContent ?? "";
    const b = nextText.textContent ?? "";
    if (/\s$/.test(a) && /^\s/.test(b)) {
      nextText.textContent = b.replace(/^\s+/, "");
    }
  } else if (!prev && nextText) {
    // Run was first in its element: no leading space on what follows.
    nextText.textContent = (nextText.textContent ?? "").replace(/^\s+/, "");
  } else if (!next && prevText) {
    prevText.textContent = (prevText.textContent ?? "").replace(/\s+$/, "");
  }
}

/** No visible text and nothing visual (image, table, rule). */
function isVisiblyEmpty(el: Element): boolean {
  if (el.querySelector("img, table, hr")) return false;
  const text = (el.textContent ?? "").replace(/\u00a0/g, " ").trim();
  return text.length === 0;
}

/**
 * Walk up from the element a run was removed from, removing what the
 * removal left empty. Table cells stay (the grid must not break); a row
 * goes when all its cells are empty, the table when no rows are left.
 */
function pruneUpwards(start: Element, root: Element): void {
  let el: Element | null = start;
  while (el && el !== root) {
    const tag = el.tagName.toLowerCase();
    const parent: Element | null = el.parentElement;
    if (PRUNABLE.has(tag)) {
      if (!isVisiblyEmpty(el)) return;
      el.remove();
      el = parent;
      continue;
    }
    if (tag === "td" || tag === "th") {
      // Clear leftover blank lines so the cell is truly empty, then ask
      // the row whether it is empty as a whole.
      if (isVisiblyEmpty(el)) el.innerHTML = "";
      el = parent;
      continue;
    }
    if (tag === "tr") {
      const cells = Array.from(el.children).filter((c) =>
        TABLE_PARTS.has(c.tagName.toLowerCase()),
      );
      if (cells.length > 0 && !cells.every(isVisiblyEmpty)) return;
      el.remove();
      el = parent;
      continue;
    }
    if (tag === "tbody" || tag === "thead" || tag === "tfoot") {
      if (el.querySelector("tr")) return;
      el.remove();
      el = parent;
      continue;
    }
    if (tag === "table") {
      if (el.querySelector("tr")) return;
      // A wrapper TipTap may put around the table goes with it below.
      el.remove();
      el = parent;
      continue;
    }
    if (tag === "div") {
      // Only a wrapper left without children (e.g. a table wrapper).
      if (el.childNodes.length > 0 && !isVisiblyEmpty(el)) return;
      if (el.querySelector("td, th")) return;
      el.remove();
      el = parent;
      continue;
    }
    // Anything else (figure, details, …): stop, leave it as it is.
    return;
  }
}
