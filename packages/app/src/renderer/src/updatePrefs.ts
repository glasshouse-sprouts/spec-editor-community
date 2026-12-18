/**
 * "Skip this version" for app updates (card 212).
 *
 * On Windows a downloaded update waits for the user, and the card that
 * offers it has a third choice besides installing and waiting: skip
 * this version. That choice is remembered here, in the app's
 * preferences file, as the one version string the user skipped.
 *
 * Only ONE version is remembered, on purpose. Skipping 1.2.1 says
 * nothing about 1.2.2: when a newer version arrives its string differs,
 * and the card shows again. A list would only grow.
 *
 * A skipped version can still be installed from the About panel. And
 * a CRITICAL update ignores the skip altogether - see
 * `updateNoticeView` in UpdateNotice.tsx.
 *
 * Like the other pref modules, the store is injectable so tests can
 * pass a Map-backed stand-in.
 */

const KEY = "molio2.update.skippedVersion";

/** Minimal subset of the Storage interface we need. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The version the user chose to skip, or null. Never throws. */
export function getSkippedVersion(store: KeyValueStore): string | null {
  try {
    const v = store.getItem(KEY);
    return v ? v : null;
  } catch {
    return null;
  }
}

/** Remember that the user skipped this version. Never throws: not
 *  remembering it means the card shows again at the next start, which
 *  is an annoyance, not a fault. */
export function setSkippedVersion(store: KeyValueStore, version: string): void {
  try {
    store.setItem(KEY, version);
  } catch {
    // See above.
  }
}
