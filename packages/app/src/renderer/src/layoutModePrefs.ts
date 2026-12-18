/**
 * Persistence for the global "Layout mode" toggle.
 *
 * Layout mode is a user preference (not document state): whatever the
 * user chose last time should be in effect on the next launch. Mirrors
 * compactViewPrefs.ts — same KeyValueStore abstraction so unit tests
 * don't need a real localStorage, and the same defensive try/catch so
 * a sandboxed context where localStorage throws doesn't take the app
 * down.
 *
 *   "print" (default) — editor content is constrained to A4 content
 *             width with a white "page" backdrop and grey gutter, so the
 *             writing experience roughly matches the printed PDF.
 *   "web"   — editor fills the pane fluidly.
 *
 * Default changed from "web" to "print" (owner decision 2026-11-08,
 * card 218). The app used to write the value on every launch, so a
 * stored "web" cannot tell a choice from the old default. The owner
 * chose to move every user to the new default once: the first read
 * after the update sets "print" and records LAYOUT_MODE_DEFAULT_V2_KEY;
 * from then on the stored value is honoured as before.
 */

export const LAYOUT_MODE_KEY = "molio2.layoutMode";

/** Set once the one-time move to the "print" default has run. */
export const LAYOUT_MODE_DEFAULT_V2_KEY = "molio2.layoutMode.defaultV2";

export type LayoutMode = "web" | "print";

/** Minimal subset of the Storage interface we need. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Read the saved layout mode. Missing/invalid values default to
 * `"print"`. The first read after the update moves the user to
 * `"print"` once (see the file comment).
 */
export function readLayoutMode(store: KeyValueStore): LayoutMode {
  try {
    if (store.getItem(LAYOUT_MODE_DEFAULT_V2_KEY) !== "true") {
      store.setItem(LAYOUT_MODE_KEY, "print");
      store.setItem(LAYOUT_MODE_DEFAULT_V2_KEY, "true");
      return "print";
    }
    return store.getItem(LAYOUT_MODE_KEY) === "web" ? "web" : "print";
  } catch {
    return "print";
  }
}

/**
 * Persist the layout mode. Silently swallows storage errors — losing
 * the preference isn't worth crashing over.
 */
export function writeLayoutMode(store: KeyValueStore, mode: LayoutMode): void {
  try {
    store.setItem(LAYOUT_MODE_KEY, mode);
  } catch {
    /* ignore */
  }
}
