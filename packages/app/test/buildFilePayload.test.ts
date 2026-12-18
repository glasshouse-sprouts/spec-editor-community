/**
 * The shared FilePayload mapping (card 202): main's openFile handler and
 * the online reader both use `shared/buildFilePayload.ts`. These tests
 * pin the rules the mapping carries over from main. That the two open
 * paths give the same payload is proven by the parity test in
 * `packages/web/test/filePayloadParity.test.ts`.
 */
import { resolve } from "node:path";

import { openMoliospec, readMoliospec } from "@molio2-editor/core";
import { describe, expect, it } from "vitest";

import {
  buildFilePayload,
  type MoliospecFile,
} from "../src/shared/buildFilePayload.js";

const EXAMPLES = resolve(__dirname, "../../../0900 Examples");
const SHOWOFF = resolve(EXAMPLES, "synthetic-showoff-project.moliospec");
const LEGACY = resolve(
  EXAMPLES,
  "Legacy schemas/synthetic-legacy-01-00-00.moliospec",
);

async function read(
  path: string,
): Promise<{ file: MoliospecFile; migration: unknown }> {
  const h = await openMoliospec(path, { migrate: true });
  try {
    return { file: readMoliospec(h), migration: h.migration };
  } finally {
    await h.close();
  }
}

const SOURCE = { path: "/x/y.moliospec", mtimeMs: 42, migration: null };

describe("buildFilePayload", () => {
  it("maps a real file and passes path and mtime through", async () => {
    const { file } = await read(SHOWOFF);
    const p = buildFilePayload(file, SOURCE);
    expect(p.path).toBe("/x/y.moliospec");
    expect(p.mtimeMs).toBe(42);
    expect(p.project?.name).toBe("Syntetisk testprojekt");
    expect(p.workSpecs).toHaveLength(3);
    expect(p.bdbs).toHaveLength(4);
    expect(p.controlPlans).toHaveLength(2);
    expect(p.attachments).toHaveLength(1);
    expect(p.attachments[0]!.sha1Hex).toMatch(/^[0-9a-f]*$/);
    expect(p.schemaUpgrade).toBeNull();
  });

  it("sorts sections by section_no within each spec", async () => {
    const { file } = await read(SHOWOFF);
    file.workSpecSections.reverse();
    const p = buildFilePayload(file, SOURCE);
    for (const sections of Object.values(p.sectionsByWorkSpec)) {
      const nos = sections.map((s) => s.sectionNo);
      expect(nos).toEqual([...nos].sort((a, b) => a - b));
      expect(sections.every((s) => s.pfbbSectionId === null)).toBe(true);
    }
  });

  it("sorts control-plan headers naturally and blank rows last", async () => {
    const { file } = await read(SHOWOFF);
    const planId = file.controlPlanSectionHeaders[0]!.control_plan_id;
    file.controlPlanSectionHeaders[0]!.header_no = "1.10";
    file.controlPlanSectionHeaders.push({
      ...file.controlPlanSectionHeaders[0]!,
      id: 9001,
      header_no: "1.9",
    });
    const rows = file.controlPlanSections.filter(
      (r) => r.control_plan_id === planId,
    );
    rows[0]!.section_no = "";

    const p = buildFilePayload(file, SOURCE);
    const headerNos = p.cpHeadersByPlan[planId]!.map((h) => h.headerNo);
    expect(headerNos.indexOf("1.9")).toBeLessThan(headerNos.indexOf("1.10"));
    expect(p.cpRowsByPlan[planId]!.at(-1)!.sectionNo).toBe("");
  });

  it("links a BDB to a control plan only by a known numeric id", async () => {
    const { file } = await read(SHOWOFF);
    const cpId = file.controlPlans[0]!.id;
    file.constructionElementSpecs[0]!.controlplan_design_id = String(cpId);
    file.constructionElementSpecs[0]!.controlplan_production_id = "not-an-id";
    const p = buildFilePayload(file, SOURCE);
    expect(p.bdbs[0]!.controlPlanIds).toEqual([cpId]);
  });

  it("reports a schema upgrade only when the open converted the file", async () => {
    const { file, migration } = await read(LEGACY);
    const upgraded = buildFilePayload(file, {
      ...SOURCE,
      migration: migration as typeof SOURCE.migration,
    });
    expect(upgraded.schemaUpgrade?.fromVersion).toBe("01.00.00");
    expect(upgraded.schemaUpgrade?.toVersion).toBe(upgraded.dbVersion);
  });
});
