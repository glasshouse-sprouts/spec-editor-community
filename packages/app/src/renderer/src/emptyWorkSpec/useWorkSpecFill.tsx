/**
 * Card 239 — one click fills an empty arbejdsbeskrivelse, and a message
 * says so with a "Fortryd" button.
 *
 * The fill is staged in the edit buffer (`state/workSpecFill.ts`): the
 * file is marked as changed and the user saves it. Fortryd removes the
 * fill and every edit made inside it, so the arbejdsbeskrivelse is empty
 * again.
 *
 * The message (in a `role="status"` region) goes away at the next change to the edit
 * buffer, after FILL_MESSAGE_MS, or when the user presses Fortryd.
 * "Next change" includes Save: the buffer is reset then, and Fortryd
 * would have nothing left to remove.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import type { FillLinks, FillSection } from "../../../shared/ipc.js";
import type { EditMap } from "../edits.js";
import { useT } from "../i18n/i18n.js";
import {
  getWorkSpecFill,
  stageWorkSpecFill,
  undoWorkSpecFill,
} from "../state/workSpecFill.js";

/** How long the message stays when nothing else changes. */
export const FILL_MESSAGE_MS = 15_000;

export type FillWorkSpec = (input: {
  workSpecId: number;
  sourceLabel: string;
  sections: FillSection[];
  links: FillLinks;
}) => void;

interface Message {
  workSpecId: number;
  count: number;
  sourceLabel: string;
}

export function useWorkSpecFill({
  edits,
  setEdits,
}: {
  edits: EditMap;
  setEdits: React.Dispatch<React.SetStateAction<EditMap>>;
}): { fill: FillWorkSpec; message: JSX.Element } {
  const t = useT();
  const [message, setMessage] = useState<Message | null>(null);
  // The buffer right after the fill landed. Any other buffer after that
  // is "the next change".
  const staged = useRef<EditMap | null>(null);

  const fill = useCallback<FillWorkSpec>(
    ({ workSpecId, sourceLabel, sections, links }) => {
      if (sections.length === 0) return;
      staged.current = null;
      setEdits((m) =>
        stageWorkSpecFill(m, { workSpecId, sourceLabel, sections, links }),
      );
      setMessage({ workSpecId, count: sections.length, sourceLabel });
    },
    [setEdits],
  );

  useEffect(() => {
    if (!message) return;
    if (staged.current === null) {
      if (getWorkSpecFill(edits, message.workSpecId)) staged.current = edits;
      return;
    }
    if (edits !== staged.current) setMessage(null);
  }, [edits, message]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), FILL_MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [message]);

  const undo = (): void => {
    if (!message) return;
    const { workSpecId } = message;
    setEdits((m) => undoWorkSpecFill(m, workSpecId));
    setMessage(null);
  };

  // The live region is always there, so a screen reader announces the
  // text when it appears.
  return {
    fill,
    message: (
      <div className="fill-message-region" role="status">
        {message && (
          <div className="fill-message">
            <span>
              {t("emptyWorkSpec.filled", {
                count: message.count,
                source: message.sourceLabel,
              })}
            </span>
            <button type="button" className="fill-message__undo" onClick={undo}>
              {t("emptyWorkSpec.undo")}
            </button>
          </div>
        )}
      </div>
    ),
  };
}
