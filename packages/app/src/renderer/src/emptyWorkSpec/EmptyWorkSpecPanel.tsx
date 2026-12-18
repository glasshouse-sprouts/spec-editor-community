/**
 * Card 239 — what an empty arbejdsbeskrivelse shows instead of the old
 * "Indlæs fra standardbeskrivelse" dialog.
 *
 * bskriver: Molio's standards first (S020.01 / S020.02, one recommended
 * from the code), then "or use your own" with a drop zone and "Vælg fil…".
 * Community: the own-file part only; the Molio part comes through
 * `molioStandardSeam.ts`, and Community mounts no provider for it.
 *
 * One click (or one drop) reads the sections and stages them in the edit
 * buffer through `onFill`. Nothing is written to disk until the user
 * saves. A file with more than one arbejdsbeskrivelse asks which one first.
 */

import { useEffect, useState } from "react";

import type {
  ImportSourceWorkArea,
  ReadFillSectionsResult,
} from "../../../shared/ipc.js";
import { useT } from "../i18n/i18n.js";
import { useMolioStandardChoices } from "./molioStandardSeam.js";
import type { FillWorkSpec } from "./useWorkSpecFill.js";

/** The help page path below the edition's help base URL. */
export const FILL_HELP_PATH = "import/indlaes-fra-standard";

export interface EmptyWorkSpecTarget {
  workSpecId: number;
  workAreaCode: string | null;
  onFill: FillWorkSpec;
}

type OwnFileState =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "pick"; path: string; workAreas: ImportSourceWorkArea[] }
  | { kind: "error"; message: string };

function sourceLabelOf(source: { code: string | null; name: string }): string {
  return source.code ? `${source.code} ${source.name}` : source.name;
}

/** The help URL: the edition's help link plus the page's path. */
function useHelpUrl(): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    // A plain link, like the About panel's: main opens it in the browser.
    Promise.resolve()
      .then(() => window.molio.getAppInfo())
      .then((info) => {
        const base = info.links.find(
          (l) => l.labelKey === "about.link.help",
        )?.url;
        if (alive && base) {
          setUrl(`${base.endsWith("/") ? base : `${base}/`}${FILL_HELP_PATH}`);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return url;
}

export function EmptyWorkSpecPanel({
  target,
}: {
  target: EmptyWorkSpecTarget;
}): JSX.Element {
  const t = useT();
  const MolioChoices = useMolioStandardChoices();
  const helpUrl = useHelpUrl();
  const [own, setOwn] = useState<OwnFileState>({ kind: "idle" });
  const [molioBusy, setMolioBusy] = useState(false);
  const [dragHover, setDragHover] = useState(false);
  const busy = own.kind === "busy" || molioBusy;

  const handleResult = (path: string, r: ReadFillSectionsResult): void => {
    switch (r.kind) {
      case "ok":
        setOwn({ kind: "idle" });
        target.onFill({
          workSpecId: target.workSpecId,
          sourceLabel: sourceLabelOf(r.source),
          sections: r.sections,
          links: r.links,
        });
        return;
      case "pick":
        setOwn({ kind: "pick", path, workAreas: r.workAreas });
        return;
      case "empty":
        setOwn({ kind: "error", message: t("emptyWorkSpec.error.empty") });
        return;
      case "missing":
        setOwn({ kind: "error", message: t("emptyWorkSpec.error.missing") });
        return;
    }
  };

  const readFile = async (
    path: string,
    sourceWorkSpecId?: number,
  ): Promise<void> => {
    if (!path.toLowerCase().endsWith(".moliospec")) {
      setOwn({ kind: "error", message: t("emptyWorkSpec.error.notMoliospec") });
      return;
    }
    setOwn({ kind: "busy" });
    try {
      const r = await window.molio.readFillSections({
        sourcePath: path,
        ...(sourceWorkSpecId !== undefined ? { sourceWorkSpecId } : {}),
      });
      handleResult(path, r);
    } catch {
      setOwn({ kind: "error", message: t("emptyWorkSpec.error.generic") });
    }
  };

  const chooseFile = async (): Promise<void> => {
    const path = await window.molio.openFileDialog();
    if (path) await readFile(path);
  };

  const handleDrop = (e: React.DragEvent): void => {
    // Mark the drop as handled so the app does not open the file as a
    // project; no stopPropagation, so the app's drop overlay still clears
    // (same as ImportSourceModal).
    e.preventDefault();
    setDragHover(false);
    if (busy) return;
    const file = e.dataTransfer.files[0];
    if (!file) return;
    const path = window.molio.getPathForFile(file);
    if (!path) {
      setOwn({ kind: "error", message: t("emptyWorkSpec.error.dropNoPath") });
      return;
    }
    void readFile(path);
  };

  return (
    <section
      className="empty-ws"
      aria-labelledby={`empty-ws-title-${target.workSpecId}`}
    >
      <div className="empty-ws__intro">
        <h3 id={`empty-ws-title-${target.workSpecId}`}>
          {t("emptyWorkSpec.title")}
        </h3>
        {!MolioChoices && <p>{t("emptyWorkSpec.introOwnFile")}</p>}
      </div>

      {MolioChoices && (
        <>
          <MolioChoices
            workAreaCode={target.workAreaCode}
            disabled={own.kind === "busy"}
            onBusyChange={setMolioBusy}
            onSections={(r) =>
              target.onFill({
                workSpecId: target.workSpecId,
                sourceLabel: r.sourceLabel,
                sections: r.sections,
                links: r.links,
              })
            }
          />
          <div className="empty-ws__divider">
            <span>{t("emptyWorkSpec.orOwn")}</span>
          </div>
        </>
      )}

      <div
        className={`empty-ws__drop${dragHover ? " empty-ws__drop--hover" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!busy) setDragHover(true);
        }}
        onDragLeave={() => setDragHover(false)}
        onDrop={handleDrop}
        data-testid="empty-ws-drop"
      >
        <svg
          className="empty-ws__drop-icon"
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5" />
          <path d="M12 17v-6" />
          <path d="M9.5 13.5 12 11l2.5 2.5" />
        </svg>
        <div className="empty-ws__drop-text">
          <span className="empty-ws__drop-title">
            {own.kind === "busy"
              ? t("emptyWorkSpec.reading")
              : t("emptyWorkSpec.dropTitle")}
          </span>
          <span className="empty-ws__muted">{t("emptyWorkSpec.dropHint")}</span>
        </div>
        <button
          type="button"
          className="empty-ws__button"
          disabled={busy}
          onClick={() => void chooseFile()}
        >
          {t("emptyWorkSpec.chooseFile")}
        </button>
      </div>

      {own.kind === "pick" && (
        <div className="empty-ws__pick">
          <p id={`empty-ws-pick-${target.workSpecId}`}>
            {t("emptyWorkSpec.pickLabel")}
          </p>
          <ul aria-labelledby={`empty-ws-pick-${target.workSpecId}`}>
            {own.workAreas.map((wa) => (
              <li key={wa.id}>
                <button
                  type="button"
                  className="empty-ws__button"
                  onClick={() => void readFile(own.path, wa.id)}
                >
                  {wa.workAreaCode
                    ? `${wa.workAreaCode} ${wa.workAreaName}`
                    : wa.workAreaName}
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="empty-ws__link"
            onClick={() => setOwn({ kind: "idle" })}
          >
            {t("emptyWorkSpec.pickCancel")}
          </button>
        </div>
      )}

      {own.kind === "error" && (
        <p className="empty-ws__error" role="alert">
          {own.message}
        </p>
      )}

      {helpUrl && (
        <a className="empty-ws__help" href={helpUrl}>
          {t("emptyWorkSpec.help")}
        </a>
      )}
    </section>
  );
}
