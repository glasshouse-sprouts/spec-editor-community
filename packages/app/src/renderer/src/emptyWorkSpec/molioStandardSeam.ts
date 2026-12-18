/**
 * Card 239 — seam for the Molio standards in the empty arbejdsbeskrivelse.
 *
 * The empty view (`EmptyWorkSpecPanel`) is shared: it offers the user's
 * own .moliospec file in both editions. bskriver adds two buttons on top,
 * for Molio's standards S020.01 and S020.02. That part lives in
 * `molio/MolioStandardChoices.tsx`, which the Community strip removes
 * with the rest of `molio/`, and reaches the panel through this context.
 *
 * In Community no provider is mounted, so the value is null and the panel
 * shows only "own file". This file imports nothing from `molio/`.
 */

import { createContext, useContext, type ComponentType } from "react";

import type { FillLinks, FillSection } from "../../../shared/ipc.js";

/** What the Molio part hands back after a successful fetch. */
export interface StandardSections {
  /** Shown in the message after the fill, e.g. "S020.01". */
  sourceLabel: string;
  sections: FillSection[];
  links: FillLinks;
}

export interface MolioStandardChoicesProps {
  /** The empty arbejdsbeskrivelse's code; decides the recommendation. */
  workAreaCode: string | null;
  /** True while the panel is busy with the user's own file. */
  disabled: boolean;
  /** Called with the sections once a standard has been fetched and read. */
  onSections: (result: StandardSections) => void;
  /** Lets the panel disable its own file choice while a fetch runs. */
  onBusyChange: (busy: boolean) => void;
}

export const MolioStandardChoicesContext =
  createContext<ComponentType<MolioStandardChoicesProps> | null>(null);

/** The Molio part, or null in Community. */
export function useMolioStandardChoices(): ComponentType<MolioStandardChoicesProps> | null {
  return useContext(MolioStandardChoicesContext);
}
