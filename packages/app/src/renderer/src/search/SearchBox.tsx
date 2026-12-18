/**
 * Card 219 - the search field in the toolbar, and its result list.
 * Mockup approved by the owner 2026-11-08 ("godkendt"). A second mockup,
 * approved the same evening: the field took too much room, so it is now
 * a search icon button that unfolds into the field. Esc, the clear
 * button, a click outside or opening a hit folds it back; the button
 * gets a green edge while a query is left in it.
 *
 * Ctrl/Cmd+F (or the button) unfolds and focuses the field. Typing lists the hits grouped per
 * description (kind, code and name, number of hits), each with the
 * section's number and title and a snippet with the word highlighted.
 * Click or Enter opens the section; arrows move; Esc closes.
 *
 * Privacy (online reader): the query lives in this component's state
 * only. It is never put in the address, the page title, storage or a
 * request (packages/web/test/browser.test.ts proves it).
 */
import { SearchIcon, XIcon } from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";

import type { FilePayload } from "../../../shared/ipc.js";
import type { EditMap } from "../edits.js";
import { useT } from "../i18n/i18n.js";
import {
  buildSearchResults,
  SEARCH_MIN_CHARS,
  type SearchGroup,
  type SearchResultHit,
} from "./buildSearchResults.js";

void React;

/** Hits shown per description before "Show N more". */
const FIRST_HITS = 3;

export interface SearchBoxProps {
  data: FilePayload;
  edits: EditMap;
  /** "darwin" shows ⌘F, everything else Ctrl+F. */
  platform: string;
  onOpen: (hit: SearchResultHit) => void;
}

function groupKey(g: SearchGroup): string {
  return `${g.specKind}:${g.specId}`;
}

function Snippet({ hit }: { hit: SearchResultHit }): React.JSX.Element {
  const a = hit.snippet.slice(0, hit.matchStart);
  const m = hit.snippet.slice(hit.matchStart, hit.matchStart + hit.matchLength);
  const b = hit.snippet.slice(hit.matchStart + hit.matchLength);
  return (
    <>
      {a}
      <mark className="search__mark">{m}</mark>
      {b}
    </>
  );
}

export function SearchBox({
  data,
  edits,
  platform,
  onOpen,
}: SearchBoxProps): React.JSX.Element {
  const t = useT();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  /** The field is unfolded; otherwise only the icon button shows. */
  const [unfolded, setUnfolded] = useState(false);
  const [active, setActive] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const results = useMemo(
    () => buildSearchResults(data, edits, query),
    [data, edits, query],
  );

  // The hits as shown (collapsed groups cut at FIRST_HITS), in order,
  // for arrow-key navigation.
  const visible = useMemo(() => {
    const out: SearchResultHit[] = [];
    for (const g of results.groups) {
      const all = expanded.has(groupKey(g));
      out.push(...(all ? g.hits : g.hits.slice(0, FIRST_HITS)));
    }
    return out;
  }, [results, expanded]);

  useEffect(() => {
    setActive(0);
    setExpanded(new Set());
  }, [query]);

  // Focus the field as soon as it unfolds.
  useEffect(() => {
    if (unfolded) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [unfolded]);

  function unfold(): void {
    setUnfolded(true);
    setOpen(true);
  }

  function fold(): void {
    setOpen(false);
    setUnfolded(false);
  }

  // Ctrl/Cmd+F unfolds and focuses the field, everywhere in the window.
  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        e.key.toLowerCase() === "f"
      ) {
        e.preventDefault();
        setUnfolded(true);
        setOpen(true);
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // A click outside closes the list and folds the field.
  useEffect(() => {
    if (!unfolded) return;
    function onDown(e: MouseEvent): void {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setUnfolded(false);
      }
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [unfolded]);

  function choose(hit: SearchResultHit): void {
    fold();
    onOpen(hit);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>): void {
    if (e.key === "Escape") {
      e.preventDefault();
      fold();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, Math.max(visible.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      const hit = visible[active];
      if (hit) {
        e.preventDefault();
        choose(hit);
      }
    }
  }

  const tooShort = query.trim().length < SEARCH_MIN_CHARS;
  const shortcut = platform === "darwin" ? "⌘F" : "Ctrl+F";
  const hitsText =
    results.hitCount === 1
      ? t("search.hits.one")
      : t("search.hits.many", { n: results.hitCount });
  const docsText =
    results.groups.length === 1
      ? t("search.docs.one")
      : t("search.docs.many", { n: results.groups.length });
  const activeHit = visible[active];

  if (!unfolded) {
    const label = t("search.open", { shortcut });
    return (
      <div className="search" ref={rootRef}>
        <button
          type="button"
          className={`btn-icon search__button${
            query.trim().length > 0 ? " has-query" : ""
          }`}
          aria-label={label}
          title={label}
          onClick={unfold}
        >
          <SearchIcon size={16} aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div className="search" ref={rootRef}>
      <div className="search__field">
        <SearchIcon size={14} aria-hidden="true" className="search__icon" />
        <input
          ref={inputRef}
          type="search"
          className="search__input"
          value={query}
          placeholder={t("search.placeholder")}
          aria-label={t("search.ariaLabel")}
          aria-expanded={open && !tooShort}
          aria-controls="search-results"
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          className="search__clear"
          aria-label={t("search.clear")}
          title={t("search.clear")}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setQuery("");
            fold();
          }}
        >
          <XIcon size={13} aria-hidden="true" />
        </button>
      </div>
      {open && query.trim().length > 0 && (
        <div className="search__panel" id="search-results" role="listbox">
          <div className="search__summary">
            <span>
              {tooShort
                ? t("search.minChars", { n: SEARCH_MIN_CHARS })
                : results.hitCount === 0
                  ? t("search.none")
                  : t("search.summary", { hits: hitsText, docs: docsText })}
            </span>
            <span>{t("search.escHint")}</span>
          </div>
          {results.groups.map((g) => {
            const key = groupKey(g);
            const all = expanded.has(key);
            const shown = all ? g.hits : g.hits.slice(0, FIRST_HITS);
            const rest = g.hits.length - shown.length;
            return (
              <div className="search__group" key={key}>
                <div className="search__group-head">
                  {t(
                    g.specKind === "workSpec"
                      ? "search.kind.workSpec"
                      : "search.kind.bdb",
                  )}
                  {" · "}
                  {g.code ? `${g.code} ` : ""}
                  {g.name}
                  {" · "}
                  {g.hits.length === 1
                    ? t("search.groupHits.one")
                    : t("search.groupHits.many", { n: g.hits.length })}
                </div>
                {shown.map((h) => (
                  <div
                    key={h.sectionId}
                    role="option"
                    aria-selected={h === activeHit}
                    className={`search__hit${h === activeHit ? " is-active" : ""}`}
                    onMouseEnter={() => setActive(visible.indexOf(h))}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(h)}
                  >
                    <div className="search__hit-title">
                      <span className="search__hit-no">{h.path}</span>{" "}
                      {h.heading}
                      {h.inHeading && (
                        <span className="search__hit-where">
                          {" "}
                          {t("search.inHeading")}
                        </span>
                      )}
                    </div>
                    <div className="search__hit-snippet">
                      <Snippet hit={h} />
                    </div>
                  </div>
                ))}
                {rest > 0 && (
                  <button
                    type="button"
                    className="search__more"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setExpanded((s) => new Set(s).add(key))}
                  >
                    {t("search.showMore", { n: rest })}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
