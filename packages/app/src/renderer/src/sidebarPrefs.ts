/**
 * Persistence for the project-sidebar collapsed/expanded state.
 *
 * Kept in a tiny module so the behaviour is easy to unit test without
 * spinning up React or jsdom for the whole App. The storage layer is
 * injectable (see the functions below) — tests can pass a Map-backed
 * stand-in; the default uses `window.localStorage`.
 *
 * Default changed from expanded to collapsed (owner decision
 * 2026-11-08, card 218). The app used to write the flag on every
 * launch, so a stored "false" cannot tell a choice from the old
 * default. The owner chose to move every user to the new default once:
 * the first read after the update sets "true" and records
 * SIDEBAR_DEFAULT_V2_KEY; from then on the stored flag is honoured.
 */

export const SIDEBAR_COLLAPSED_KEY = "molio2.sidebar.collapsed";

/** Set once the one-time move to the collapsed default has run. */
export const SIDEBAR_DEFAULT_V2_KEY = "molio2.sidebar.defaultV2";

/** Minimal subset of the Storage interface we need. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Read the saved collapsed flag. Missing/invalid values default to
 * `true` (collapsed). The first read after the update moves the user to
 * collapsed once (see the file comment).
 */
export function readSidebarCollapsed(store: KeyValueStore): boolean {
  try {
    if (store.getItem(SIDEBAR_DEFAULT_V2_KEY) !== "true") {
      store.setItem(SIDEBAR_COLLAPSED_KEY, "true");
      store.setItem(SIDEBAR_DEFAULT_V2_KEY, "true");
      return true;
    }
    return store.getItem(SIDEBAR_COLLAPSED_KEY) !== "false";
  } catch {
    // localStorage can throw in some sandboxed contexts — fall back to
    // the collapsed default rather than crashing the whole app.
    return true;
  }
}

/**
 * Persist the collapsed flag. Silently swallows storage errors — not
 * being able to remember the preference shouldn't break the UI.
 */
export function writeSidebarCollapsed(
  store: KeyValueStore,
  collapsed: boolean,
): void {
  try {
    store.setItem(SIDEBAR_COLLAPSED_KEY, String(collapsed));
  } catch {
    /* ignore */
  }
}
