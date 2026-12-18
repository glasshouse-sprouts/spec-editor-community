/**
 * The "update ready" card and toolbar button (card 212).
 *
 * On Windows a downloaded update no longer installs itself when the
 * app quits (see `installsOnQuit` in shared/ipc.ts), so the user has to
 * be offered it. Approved design (variant B, 2026-12-03): a card in the
 * bottom-right corner that does not block anything, with three choices:
 *
 *   - "Restart and install now";
 *   - "Wait": the card closes and a toolbar button "Update ready" stays
 *     until the user installs or skips. Pressing it opens the card
 *     again. At the next start the card shows again;
 *   - "Skip this version": remembered per version (updatePrefs.ts).
 *     A newer version shows again. The About panel can still install
 *     the skipped one.
 *
 * A CRITICAL update (marked in the feed) has no "skip", and a skip
 * stored earlier for the same version does not hide it.
 *
 * With unsaved changes the main button reads "Save first" and is
 * disabled: main refuses to restart over unsaved edits anyway.
 *
 * macOS shows none of this - it installs at quit, as before.
 */

import { Download, TriangleAlert } from "lucide-react";
import type { JSX } from "react";

import type { UpdateState } from "../../shared/ipc.js";
import { useT } from "./i18n/i18n.js";

/** What to show right now. */
export interface UpdateNoticeView {
  /** The card in the corner. */
  card: boolean;
  /** The toolbar button. */
  button: boolean;
  critical: boolean;
  version: string;
}

const NOTHING: UpdateNoticeView = {
  card: false,
  button: false,
  critical: false,
  version: "",
};

/**
 * The whole decision, as a pure function so it can be tested without
 * rendering anything.
 *
 * @param waitedVersion the version the user pressed "Wait" on in this
 *   session. Kept in memory only, so the card comes back at every start
 *   until the user has acted. A newer version downloaded during the
 *   session differs from it and brings the card back at once.
 * @param skippedVersion the version stored by "Skip this version".
 */
export function updateNoticeView(
  state: UpdateState,
  opts: {
    installsOnQuit: boolean;
    waitedVersion: string | null;
    skippedVersion: string | null;
  },
): UpdateNoticeView {
  if (opts.installsOnQuit || state.kind !== "ready") return NOTHING;
  const { version, critical } = state;
  if (!critical && opts.skippedVersion === version) return NOTHING;
  const waited = opts.waitedVersion === version;
  return { card: !waited, button: waited, critical, version };
}

/** The card in the bottom-right corner. Not a dialog: it takes no
 *  focus and blocks nothing behind it. */
export function UpdateReadyCard({
  version,
  critical,
  dirty,
  onRestart,
  onWait,
  onSkip,
}: {
  version: string;
  critical: boolean;
  dirty: boolean;
  onRestart: () => void;
  onWait: () => void;
  onSkip: () => void;
}): JSX.Element {
  const t = useT();
  const Icon = critical ? TriangleAlert : Download;
  const title = critical
    ? t("update.notice.titleCritical")
    : t("update.notice.title");
  return (
    <section
      className={`update-card${critical ? " update-card--critical" : ""}`}
      aria-label={title}
      data-testid="update-card"
    >
      <div className="update-card__head">
        <Icon size={18} aria-hidden="true" className="update-card__icon" />
        <h3 className="update-card__title">{title}</h3>
      </div>
      <p className="update-card__text">
        {critical
          ? t("update.notice.bodyCritical", { version })
          : t("update.notice.body", { version })}{" "}
        <span className="update-card__detail">
          {dirty
            ? t("update.notice.unsaved")
            : critical
              ? t("update.notice.detailCritical")
              : t("update.notice.detail")}
        </span>
      </p>
      <button
        type="button"
        className="update-card__primary"
        disabled={dirty}
        title={dirty ? t("about.update.unsavedManual") : undefined}
        onClick={onRestart}
      >
        {dirty ? t("update.notice.saveFirst") : t("about.update.restart")}
      </button>
      <div className="update-card__row">
        <button type="button" className="update-card__wait" onClick={onWait}>
          {t("update.notice.wait")}
        </button>
        {!critical && (
          <button type="button" className="update-card__skip" onClick={onSkip}>
            {t("update.notice.skip")}
          </button>
        )}
      </div>
    </section>
  );
}

/** The toolbar button after "Wait". Pressing it opens the card again. */
export function UpdateReadyButton({
  version,
  critical,
  onOpen,
}: {
  version: string;
  critical: boolean;
  onOpen: () => void;
}): JSX.Element {
  const t = useT();
  const Icon = critical ? TriangleAlert : Download;
  return (
    <button
      type="button"
      className={`update-pill${critical ? " update-pill--critical" : ""}`}
      title={t("update.button.title", { version })}
      onClick={onOpen}
    >
      <Icon size={14} aria-hidden="true" />
      {critical ? t("update.button.critical") : t("update.button.ready")}
    </button>
  );
}
