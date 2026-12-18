/**
 * Slice "Highlights & formatting" — Export options modal.
 *
 * Settings panel for the next PDF and Word export. Three groups:
 *   - hide highlights (4 background colours): the colour goes, the
 *     text stays;
 *   - hide font colours (4 text colours): same, text turns black;
 *   - "Udelad tekst med disse farver" (card 241): text in the chosen
 *     highlight and text colours is left out of the export, text and
 *     all. A section left empty is hidden by Compact like any other
 *     empty section. The file is never changed.
 *
 * Stateless wrt. settings: the dialog reads / writes the
 * `hideMarkKinds` and `omitMarkKinds` sets owned by
 * `useExportController`. The parent controls open/close.
 *
 * UX rules
 * --------
 * - Each color is an independent toggle. Default = nothing hidden or
 *   left out.
 * - "Alle" comes first in all four rows (card 241, round 2): the two
 *   hide groups and the omit group's two rows. One click sets or clears
 *   the row's four colours; it reads ticked only when all four are. In
 *   the omit rows its accessible name says which row ("Alle
 *   markeringsfarver", "Alle skriftfarver").
 * - State persists for the rest of the session. Closing the modal
 *   does NOT reset the toggles — that's the whole point. "Nulstil"
 *   clears all three groups.
 * - Settings only take effect on the *next* export; they don't
 *   trigger anything by themselves.
 */

import {
  BG_MARK_KINDS,
  TC_MARK_KINDS,
  type MarkKind,
} from "../highlights/markKinds.js";
import { useMemo } from "react";

import { useT } from "../i18n/i18n.js";
import { useEscToClose } from "./useEscToClose.js";

/** How many sections the omit choice touches, for the line under the group. */
export interface OmitSummary {
  /** Sections with text in one of the chosen colours. */
  sections: number;
  /** Of those, the sections left with no text at all. */
  emptied: number;
}

interface ExportOptionsModalProps {
  /** Currently-hidden mark kinds. Owned by `useExportController`. */
  hideMarkKinds: ReadonlySet<MarkKind>;
  /** Replace the whole set. Used by per-section "All" toggles. */
  setHideMarkKinds: (next: ReadonlySet<MarkKind>) => void;
  /** Card 241 — mark kinds whose text is left out of the export. */
  omitMarkKinds: ReadonlySet<MarkKind>;
  setOmitMarkKinds: (next: ReadonlySet<MarkKind>) => void;
  /**
   * Counts for "Projektet har N afsnit med de valgte farver …". Omitted
   * → the line is not shown.
   */
  summarizeOmit?: (kinds: ReadonlySet<MarkKind>) => OmitSummary;
  onClose: () => void;
}

export function ExportOptionsModal({
  hideMarkKinds,
  setHideMarkKinds,
  omitMarkKinds,
  setOmitMarkKinds,
  summarizeOmit,
  onClose,
}: ExportOptionsModalProps): JSX.Element {
  const t = useT();
  useEscToClose(onClose);

  // Counted only while the dialog is open, and again only when the
  // choice changes.
  const summary = useMemo(
    () =>
      summarizeOmit && omitMarkKinds.size > 0
        ? summarizeOmit(omitMarkKinds)
        : null,
    [summarizeOmit, omitMarkKinds],
  );

  function toggleOmit(k: MarkKind, on: boolean): void {
    const next = new Set(omitMarkKinds);
    if (on) next.add(k);
    else next.delete(k);
    setOmitMarkKinds(next);
  }

  function toggleOmitRow(kinds: ReadonlyArray<MarkKind>, on: boolean): void {
    const next = new Set(omitMarkKinds);
    for (const k of kinds) {
      if (on) next.add(k);
      else next.delete(k);
    }
    setOmitMarkKinds(next);
  }

  function toggleKind(k: MarkKind, on: boolean): void {
    const next = new Set(hideMarkKinds);
    if (on) next.add(k);
    else next.delete(k);
    setHideMarkKinds(next);
  }

  function toggleSection(kinds: ReadonlyArray<MarkKind>, on: boolean): void {
    const next = new Set(hideMarkKinds);
    for (const k of kinds) {
      if (on) next.add(k);
      else next.delete(k);
    }
    setHideMarkKinds(next);
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-options-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal modal--wide export-options-modal">
        <h2 id="export-options-title" className="modal__title">
          {t("exportOptions.title")}
        </h2>
        <div className="modal__body">
          <p style={{ opacity: 0.7, fontSize: "0.875rem", marginTop: 0 }}>
            {t("exportOptions.intro")}
          </p>

          <ToggleSection
            heading={t("exportOptions.hideHighlights.title")}
            description={t("exportOptions.hideHighlights.description")}
            kinds={BG_MARK_KINDS}
            hideMarkKinds={hideMarkKinds}
            onToggleKind={toggleKind}
            onToggleSection={toggleSection}
            t={t}
          />

          <ToggleSection
            heading={t("exportOptions.hideFontColors.title")}
            description={t("exportOptions.hideFontColors.description")}
            kinds={TC_MARK_KINDS}
            hideMarkKinds={hideMarkKinds}
            onToggleKind={toggleKind}
            onToggleSection={toggleSection}
            t={t}
          />

          <fieldset style={FIELDSET_STYLE}>
            <legend style={LEGEND_STYLE}>
              {t("exportOptions.omit.title")}
            </legend>
            <p style={DESCRIPTION_STYLE}>
              {t("exportOptions.omit.description")}
            </p>
            <OmitRow
              label={t("exportOptions.omit.highlightRow")}
              allLabel={t("exportOptions.omit.allHighlights")}
              kinds={BG_MARK_KINDS}
              omitMarkKinds={omitMarkKinds}
              onToggle={toggleOmit}
              onToggleRow={toggleOmitRow}
              t={t}
            />
            <OmitRow
              label={t("exportOptions.omit.fontColorRow")}
              allLabel={t("exportOptions.omit.allFontColors")}
              kinds={TC_MARK_KINDS}
              omitMarkKinds={omitMarkKinds}
              onToggle={toggleOmit}
              onToggleRow={toggleOmitRow}
              t={t}
            />
            {summary && (
              <p
                style={{ ...DESCRIPTION_STYLE, margin: "0.625rem 0 0" }}
                aria-live="polite"
              >
                {t("exportOptions.omit.summary", {
                  sections: summary.sections,
                  emptied: summary.emptied,
                })}
              </p>
            )}
          </fieldset>
        </div>
        <div className="modal__actions">
          <button
            type="button"
            className="modal__button"
            disabled={hideMarkKinds.size === 0 && omitMarkKinds.size === 0}
            onClick={() => {
              setHideMarkKinds(new Set());
              setOmitMarkKinds(new Set());
            }}
          >
            {t("exportOptions.reset")}
          </button>
          <button
            type="button"
            className="modal__button modal__button--primary"
            onClick={onClose}
          >
            {t("common.close")}
          </button>
        </div>
      </div>
    </div>
  );
}

const FIELDSET_STYLE = {
  border: "1px solid rgba(0,0,0,0.1)",
  borderRadius: 6,
  padding: "0.75rem 1rem 1rem",
  marginBottom: "1rem",
} as const;

const LEGEND_STYLE = {
  padding: "0 0.5rem",
  fontSize: "0.875rem",
  fontWeight: 600,
} as const;

const DESCRIPTION_STYLE = {
  margin: "0 0 0.625rem",
  opacity: 0.7,
  fontSize: "0.8125rem",
} as const;

interface OmitRowProps {
  label: string;
  /** Accessible name of the row's "Alle" ("Alle markeringsfarver"). */
  allLabel: string;
  kinds: ReadonlyArray<MarkKind>;
  omitMarkKinds: ReadonlySet<MarkKind>;
  onToggle: (k: MarkKind, on: boolean) => void;
  onToggleRow: (kinds: ReadonlyArray<MarkKind>, on: boolean) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/**
 * One row of the omit group: "Markering:" or "Skriftfarve:", then
 * "Alle" and the four colours with their short names. Each checkbox keeps the full
 * name ("Blå skrift") as its accessible name, so a screen reader can
 * tell the two rows apart.
 */
function OmitRow({
  label,
  allLabel,
  kinds,
  omitMarkKinds,
  onToggle,
  onToggleRow,
  t,
}: OmitRowProps): JSX.Element {
  return (
    <div
      role="group"
      aria-label={label}
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "0.5rem 1.25rem",
        marginTop: "0.375rem",
      }}
    >
      <span style={{ fontSize: "0.875rem", minWidth: "6.5rem", opacity: 0.8 }}>
        {label}
      </span>
      <AllToggle
        checked={kinds.every((k) => omitMarkKinds.has(k))}
        onChange={(on) => onToggleRow(kinds, on)}
        label={t("exportOptions.all")}
        ariaLabel={allLabel}
      />
      {kinds.map((k) => (
        <ColorToggle
          key={k}
          kind={k}
          checked={omitMarkKinds.has(k)}
          onChange={(on) => onToggle(k, on)}
          label={t(`exportOptions.color.${k.slice(3)}`)}
          ariaLabel={t(`highlights.kind.${k}`)}
        />
      ))}
    </div>
  );
}

interface ToggleSectionProps {
  heading: string;
  description: string;
  kinds: ReadonlyArray<MarkKind>;
  hideMarkKinds: ReadonlySet<MarkKind>;
  onToggleKind: (k: MarkKind, on: boolean) => void;
  onToggleSection: (kinds: ReadonlyArray<MarkKind>, on: boolean) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

function ToggleSection({
  heading,
  description,
  kinds,
  hideMarkKinds,
  onToggleKind,
  onToggleSection,
  t,
}: ToggleSectionProps): JSX.Element {
  const allOn = kinds.every((k) => hideMarkKinds.has(k));
  return (
    <fieldset style={FIELDSET_STYLE}>
      <legend style={LEGEND_STYLE}>{heading}</legend>
      <p style={DESCRIPTION_STYLE}>{description}</p>
      <div
        style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem 1.25rem" }}
      >
        <AllToggle
          checked={allOn}
          onChange={(on) => onToggleSection(kinds, on)}
          label={t("exportOptions.all")}
        />
        {kinds.map((k) => (
          <ColorToggle
            key={k}
            kind={k}
            checked={hideMarkKinds.has(k)}
            onChange={(on) => onToggleKind(k, on)}
            label={t(`highlights.kind.${k}`)}
          />
        ))}
      </div>
    </fieldset>
  );
}

interface AllToggleProps {
  checked: boolean;
  onChange: (on: boolean) => void;
  label: string;
  /** Accessible name when "Alle" alone would not say which row. */
  ariaLabel?: string;
}

/** The "Alle" box that comes first in each of the four rows. */
function AllToggle({
  checked,
  onChange,
  label,
  ariaLabel,
}: AllToggleProps): JSX.Element {
  return (
    <label
      style={{
        display: "flex",
        alignItems: "center",
        gap: "0.375rem",
        cursor: "pointer",
      }}
    >
      <input
        type="checkbox"
        checked={checked}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span style={{ fontSize: "0.875rem", fontWeight: 500 }}>{label}</span>
    </label>
  );
}

interface ColorToggleProps {
  kind: MarkKind;
  checked: boolean;
  onChange: (on: boolean) => void;
  label: string;
  /** Accessible name when the visible label is short ("Blå"). */
  ariaLabel?: string;
}

function ColorToggle({
  kind,
  checked,
  onChange,
  label,
  ariaLabel,
}: ColorToggleProps): JSX.Element {
  const isBg = kind.startsWith("bg-");
  const tone = kind.slice(3);
  const hex =
    tone === "yellow"
      ? "#fff26b"
      : tone === "blue"
        ? "#9ed6ff"
        : tone === "red"
          ? "#ff8b8b"
          : "#b7f0a3";
  return (
    <label
      style={{
        display: "flex",
        alignItems: "center",
        gap: "0.375rem",
        cursor: "pointer",
      }}
    >
      <input
        type="checkbox"
        checked={checked}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span
        aria-hidden="true"
        style={{
          display: "inline-block",
          width: 14,
          height: 14,
          borderRadius: 3,
          background: isBg ? hex : "transparent",
          border: isBg ? "1px solid rgba(0,0,0,0.15)" : `2px solid ${hex}`,
          boxSizing: "border-box",
        }}
      />
      <span style={{ fontSize: "0.875rem" }}>{label}</span>
    </label>
  );
}
