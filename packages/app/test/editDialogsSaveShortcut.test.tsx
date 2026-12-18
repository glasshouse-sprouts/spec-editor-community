/** @vitest-environment jsdom */
/**
 * Card 210, points 1 and 3 (found in the UI test on Windows 2026-11-04):
 *
 *  1. "Edit project", "Edit work area" and "Edit building element
 *     specification" said "Use ⌘S" on Windows too, and so did "Move work
 *     area". They now write the save shortcut by the shortcuts sheet's
 *     rule: "⌘S" on a Mac, "Ctrl+S" on Windows and Linux. A rule test
 *     keeps a hard-coded <kbd>⌘…</kbd> out of the renderer.
 *  3. The reference panel's type menu had the English tooltip "Change
 *     reference type" in the Danish app. It is now translated.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import { cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { setLocale, t, type Locale } from "../src/renderer/src/i18n/i18n.js";
import {
  EditBdbModal,
  EditProjectModal,
  EditWorkSpecModal,
} from "../src/renderer/src/modals/metadataModals.js";
import { MoveWorkSpecModal } from "../src/renderer/src/modals/structuralModals.js";
import { RefTypeDropdown } from "../src/renderer/src/RefTypeDropdown.js";

void React;

const noop = (): void => {};

afterEach(() => {
  cleanup();
  setLocale("en");
  delete (window as unknown as { molio?: unknown }).molio;
});

function setPlatform(platform: string): void {
  (window as unknown as { molio: unknown }).molio = { platform };
}

const PEOPLE = {
  revision: "",
  revisionDate: "",
  issueDate: "",
  createdBy: "",
  createdByOrganization: "",
  reviewedBy: "",
  approvedBy: "",
};

const LOCKED_COMMON = {
  molioSpecRevisionNo: null,
  molioSpecRevisionDate: null,
  molioSpecGuid: null,
  molioSpecRevisionGuid: null,
  referencelistArea: null,
};

const DATES = {
  referencelistAreaDate: "",
  originalReferencelistAreaDate: null,
  inheritedReferencelistDate: null,
};

function renderEditProject(): void {
  render(
    <EditProjectModal
      dialog={{
        projectGuid: "p",
        name: "Projekt",
        projectNumber: "1",
        builder: "",
        molioReferencelistDate: "",
        originalMolioReferencelistDate: null,
      }}
      onCancel={noop}
      onConfirm={noop}
      onChangeName={noop}
      onChangeProjectNumber={noop}
      onChangeBuilder={noop}
      onChangeMolioReferencelistDate={noop}
    />,
  );
}

function renderEditWorkSpec(): void {
  render(
    <EditWorkSpecModal
      dialog={{
        id: 1,
        workAreaCode: "",
        workAreaName: "Arbejdsbeskrivelse",
        workAreaType: 0,
        ...PEOPLE,
        locked: {
          ...LOCKED_COMMON,
          paradigmGuid: null,
          paradigmRevisionGuid: null,
        },
        ...DATES,
      }}
      onCancel={noop}
      onConfirm={noop}
      onChangeField={noop}
    />,
  );
}

function renderEditBdb(): void {
  render(
    <EditBdbModal
      dialog={{
        id: 1,
        name: "Bygningsdelsbeskrivelse",
        isPfbb: false,
        originalIsPfbb: 0,
        currentWorkSpecIsVirtual: false,
        isPfbbChild: false,
        ...PEOPLE,
        locked: {
          ...LOCKED_COMMON,
          controlplanDesignId: null,
          controlplanProductionId: null,
          commonControlplanDesignGuid: null,
          commonControlplanProductionGuid: null,
          molioConstructionElementSpecGuid: null,
          molioConstructionElementSpecRevisionGuid: null,
          molioConstructionElementSpecRevisionNo: null,
          molioConstructionElementSpecRevisionDate: null,
        },
        ...DATES,
      }}
      onCancel={noop}
      onConfirm={noop}
      onChangeField={noop}
      onToggleIsPfbb={noop}
    />,
  );
}

function renderMoveWorkSpec(): void {
  render(
    <MoveWorkSpecModal
      dialog={{
        workSpecId: 1,
        workSpecLabel: "Arbejdsbeskrivelse",
        originalContractId: null,
        filter: "",
        targetContractId: null,
      }}
      allContracts={[]}
      onCancel={noop}
      onConfirm={noop}
      onChangeFilter={noop}
      onChangeTarget={noop}
    />,
  );
}

const DIALOGS: ReadonlyArray<{ name: string; show: () => void }> = [
  { name: "Edit project", show: renderEditProject },
  { name: "Edit work area", show: renderEditWorkSpec },
  { name: "Edit building element specification", show: renderEditBdb },
  { name: "Move work area", show: renderMoveWorkSpec },
];

const PLATFORMS: ReadonlyArray<{ platform: string; shortcut: string }> = [
  { platform: "darwin", shortcut: "⌘S" },
  { platform: "win32", shortcut: "Ctrl+S" },
  { platform: "linux", shortcut: "Ctrl+S" },
];

describe("edit dialogs name the save shortcut for the platform (card 210, point 1)", () => {
  for (const { name, show } of DIALOGS) {
    for (const { platform, shortcut } of PLATFORMS) {
      it(`${name}, ${platform}: ${shortcut}`, () => {
        setPlatform(platform);
        show();
        const kbd = document.querySelector(".modal__body kbd");
        expect(kbd?.textContent).toBe(shortcut);
      });
    }
  }
});

/** Every .ts/.tsx file under the renderer's source folder. */
function rendererSources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...rendererSources(p));
    else if (/\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

describe("no dialog hard-codes a Mac shortcut (card 210, point 1)", () => {
  it("no <kbd> in the renderer starts with a literal ⌘, ⇧ or ⌥", () => {
    const root = resolve(__dirname, "../src/renderer/src");
    const hits = rendererSources(root).flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .map((line, i) => ({ file, line: i + 1, text: line }))
        .filter((l) => /<kbd>\s*[⌘⇧⌥]/.test(l.text))
        .map((l) => `${l.file.slice(root.length + 1)}:${l.line}`),
    );
    expect(hits).toEqual([]);
  });
});

describe("reference panel type menu tooltip is translated (card 210, point 3)", () => {
  const expected: Record<Locale, string> = {
    da: "Skift referencetype",
    en: "Change reference type",
  };
  for (const locale of ["da", "en"] as Locale[]) {
    it(`${locale}: "${expected[locale]}"`, () => {
      setLocale(locale);
      render(
        <RefTypeDropdown
          label="Basis"
          targetKind="bdb"
          hasAlignment={false}
          activeSubTab="basis"
          onSubTabChange={noop}
        />,
      );
      const trigger = screen.getByRole("button", { name: /Basis/ });
      expect(trigger.getAttribute("title")).toBe(expected[locale]);
      expect(trigger.getAttribute("title")).toBe(t("refType.change"));
    });
  }
});
