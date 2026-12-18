/**
 * State behind the "update ready" card and toolbar button (card 212).
 *
 * The decision itself is `updateNoticeView` in UpdateNotice.tsx; this
 * hook only holds the two things it needs to remember:
 *
 *   - the version the user pressed "Wait" on, in memory, so the card
 *     returns at the next start;
 *   - the version the user skipped, in the preferences file, so it
 *     stays skipped across starts.
 */

import { useCallback, useState } from "react";

import { installsOnQuit } from "../../../shared/ipc.js";
import { prefStore } from "../prefs.js";
import { getSkippedVersion, setSkippedVersion } from "../updatePrefs.js";
import { updateNoticeView, type UpdateNoticeView } from "../UpdateNotice.js";

import type { AppUpdater } from "./useAppUpdater.js";

export interface UpdateNotice {
  view: UpdateNoticeView;
  /** The version the user skipped, for the About panel. */
  skippedVersion: string | null;
  wait: () => void;
  /** The toolbar button: open the card again. */
  reopen: () => void;
  skip: () => void;
}

export function useUpdateNotice(updater: AppUpdater): UpdateNotice {
  const [waitedVersion, setWaitedVersion] = useState<string | null>(null);
  const [skippedVersion, setSkipped] = useState<string | null>(() =>
    getSkippedVersion(prefStore()),
  );

  const view = updateNoticeView(updater.state, {
    installsOnQuit: installsOnQuit(window.molio.platform),
    waitedVersion,
    skippedVersion,
  });

  const { version } = view;
  const wait = useCallback(() => setWaitedVersion(version), [version]);
  const reopen = useCallback(() => setWaitedVersion(null), []);
  const skip = useCallback(() => {
    setSkippedVersion(prefStore(), version);
    setSkipped(version);
  }, [version]);

  return { view, skippedVersion, wait, reopen, skip };
}
