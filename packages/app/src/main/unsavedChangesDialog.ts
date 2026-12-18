/**
 * The "Unsaved changes" dialog main shows before the window closes or
 * another file replaces the open one (card 229, point 8).
 *
 * The dialog is a native message box, so main builds it, and main has
 * no i18n of its own. It reads the language the user picked from the
 * preferences the renderer mirrors to main (`preferences.json`), and
 * the texts from the renderer's own catalogues, so there is one place
 * for every translation and the parity test covers these keys too.
 *
 * Save and Cancel reuse `common.save` / `common.cancel`; the rest are
 * the `unsavedChanges.*` keys. Button order is fixed: 0 Save,
 * 1 Discard changes, 2 Cancel. Both call sites act on that index.
 */

import type { MessageBoxOptions } from "electron";

import messagesDa from "../renderer/src/i18n/messages.da.json";
import messagesEn from "../renderer/src/i18n/messages.en.json";

/**
 * The preference key the renderer stores the language under
 * (`STORAGE_KEY` in renderer/src/i18n/i18n.ts). A test checks that
 * the two agree.
 */
export const LOCALE_PREF_KEY = "molio.locale";

/** Why the dialog is shown: it decides the explanatory line. */
export type UnsavedChangesReason = "close" | "openFile";

/**
 * The language to show main's dialogs in. Danish unless the user chose
 * English, the same default as the renderer.
 */
export function localeFromPrefs(prefs: Record<string, string>): "da" | "en" {
  return prefs[LOCALE_PREF_KEY] === "en" ? "en" : "da";
}

/** The message-box options, in the language stored in `prefs`. */
export function unsavedChangesDialogOptions(
  reason: UnsavedChangesReason,
  prefs: Record<string, string>,
): MessageBoxOptions {
  const m: Record<string, string> =
    localeFromPrefs(prefs) === "en" ? messagesEn : messagesDa;
  const text = (key: string): string => m[key] ?? key;
  return {
    type: "warning",
    buttons: [
      text("common.save"),
      text("unsavedChanges.discard"),
      text("common.cancel"),
    ],
    defaultId: 0,
    cancelId: 2,
    title: text("unsavedChanges.title"),
    message: text("unsavedChanges.message"),
    detail: text(
      reason === "close"
        ? "unsavedChanges.detail.close"
        : "unsavedChanges.detail.openFile",
    ),
  };
}
