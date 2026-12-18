/**
 * Relative-time label used by the Welcome screen's recent-projects list.
 *
 * Input: a Unix-epoch millisecond timestamp (as stored in
 * `RecentFileEntry.openedAt`) and a "now" timestamp for comparison —
 * always injected so tests are deterministic and callers can reuse a
 * single `Date.now()` across a render pass.
 *
 * Output: a short label in the app's language (card 229). The
 * breakpoints are rolled by hand so they stay exactly the way we want
 * them; the words come from the i18n catalogue (`timeAgo.*`), and the
 * absolute date from `Intl.DateTimeFormat` for the app's language.
 *
 * Rules (Danish / English):
 *   - Future timestamps (openedAt > now) fall back to "just now" — the
 *     list is about things you opened in the past, so a clock skew of a
 *     few seconds shouldn't show "in 3 seconds".
 *   - < 60 seconds  → "lige nu"           / "just now"
 *   - < 60 minutes  → "for N min. siden"  / "N min ago"
 *   - < 24 hours    → "for N t. siden"    / "N h ago"
 *   - < 7 days      → "for N dage siden"  / "N days ago" (1 = "i går" / "yesterday")
 *   - ≥ 7 days      → absolute date, "22. apr. 2026" / "22 Apr 2026"
 *
 * The exact Danish time stays in the row's hover tooltip
 * (`formatInstant`, card 144).
 */

import { getLocale, t, type Locale } from "./i18n/i18n.js";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

/** BCP 47 tag for the absolute date in each app language. */
const DATE_LOCALE: Record<Locale, string> = { da: "da-DK", en: "en-GB" };

export function formatTimeAgo(openedAt: number, now: number): string {
  // Clock-skew guard. Treat anything in the future as "just now" so we
  // never show nonsense like "in 3 seconds".
  const delta = Math.max(0, now - openedAt);

  if (delta < MINUTE) return t("timeAgo.justNow");

  if (delta < HOUR) {
    const minutes = Math.floor(delta / MINUTE);
    return t("timeAgo.minutes", { n: minutes });
  }

  if (delta < DAY) {
    const hours = Math.floor(delta / HOUR);
    return t("timeAgo.hours", { n: hours });
  }

  if (delta < WEEK) {
    const days = Math.floor(delta / DAY);
    if (days === 1) return t("timeAgo.yesterday");
    return t("timeAgo.days", { n: days });
  }

  // Anything older than a week gets an absolute date in the app's
  // language: "22. apr. 2026" in Danish, "22 Apr 2026" in English.
  return new Intl.DateTimeFormat(DATE_LOCALE[getLocale()], {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(openedAt));
}
