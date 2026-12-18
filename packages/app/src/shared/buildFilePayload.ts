/**
 * Build the renderer's `FilePayload` from a file core has read.
 *
 * Shared by main's `openFile` handler and the online reader's
 * `window.molio.openFile` (`packages/web`, card 202), so the two cannot
 * drift apart. Pure: no Electron, no file system, no SQLite; core is
 * imported for types only. Moved here from `main/handlers/file.ts`
 * and `main/handlers/shared.ts`.
 */

import type {
  ControlPlanSection,
  ControlPlanSectionHeader,
  MigrationResult,
  readMoliospec,
} from "@molio2-editor/core";

import { compareCpRows } from "./cpRowSort.js";
import { controlPlanIsEmpty } from "./cpEmpty.js";
import type {
  AttachmentInfo,
  ContractInfo,
  ControlPlanHeaderData,
  ControlPlanRowData,
  CustomDataEntryInfo,
  FilePayload,
  SectionData,
} from "./ipc.js";

/** What `readMoliospec` returns. */
export type MoliospecFile = ReturnType<typeof readMoliospec>;

/** Where the file came from; the caller knows this, core does not. */
export interface PayloadSource {
  /** The path (desktop) or file reference (online) the renderer uses. */
  path: string;
  /** The file's mtime, for the renderer's conflict check. */
  mtimeMs: number;
  /** `handle.migration`: what the schema upgrade did on open. */
  migration: MigrationResult | null;
}

export function buildFilePayload(
  file: MoliospecFile,
  source: PayloadSource,
): FilePayload {
  // Group sections by their parent spec. Sort by section_no so the UI can
  // render them in the file's natural order without re-sorting.
  const sectionsByWorkSpec: Record<number, SectionData[]> = {};
  for (const s of [...file.workSpecSections].sort(
    (a, b) => a.section_no - b.section_no,
  )) {
    (sectionsByWorkSpec[s.work_spec_id] ??= []).push({
      id: s.id,
      sectionNo: s.section_no,
      heading: s.heading,
      body: s.body,
      parentId: s.parent_id,
      // work_spec_section has no pfbb_section_id column — always null.
      pfbbSectionId: null,
    });
  }

  const sectionsByBdb: Record<number, SectionData[]> = {};
  for (const s of [...file.constructionElementSpecSections].sort(
    (a, b) => a.section_no - b.section_no,
  )) {
    (sectionsByBdb[s.construction_element_spec_id] ??= []).push({
      id: s.id,
      sectionNo: s.section_no,
      heading: s.heading,
      body: s.body,
      parentId: s.parent_id,
      pfbbSectionId: s.pfbb_section_id,
    });
  }

  // Group the CP detail rows once: we both expose the map to the
  // renderer and use it to flag empty control plans (#255).
  const cpRowsByPlan = groupControlPlanRows(file.controlPlanSections);

  const { path, mtimeMs, migration } = source;
  return {
    path,
    dbVersion: file.dbVersion,
    // Non-null only when this open actually converted something.
    // The renderer uses it for two things: the dialog the user has
    // to click away, and routing Save to "Save as".
    schemaUpgrade:
      migration && migration.migrated
        ? {
            fromVersion: migration.fromVersion,
            toVersion: migration.toVersion,
            losesControlPlanLinks: migration.losesControlPlanLinks,
            droppedControlPlanLinks: migration.droppedControlPlanLinks,
          }
        : null,
    mtimeMs,
    project: file.project
      ? {
          projectGuid: file.project.project_guid,
          name: file.project.name,
          projectNumber: file.project.project_number,
          builder: file.project.builder,
          createdBySystem: file.project.created_by_system,
          createdDate: file.project.created_date,
          modifiedDate: file.project.modified_date,
          moliioReferencelistDate: file.project.molio_referencelist_date,
        }
      : null,
    workSpecs: file.workSpecs.map((w) => ({
      id: w.id,
      workAreaCode: w.work_area_code,
      workAreaName: w.work_area_name,
      workAreaType: w.work_area_type,
      revision: w.revision,
      revisionDate: w.revision_date,
      contractId: w.contract_id,
      refs: {
        basisGuid: w.molio_spec_guid,
        basisRevisionGuid: w.molio_spec_revision_guid,
        paradigmGuid: w.molio_work_spec_paradigm_guid,
        paradigmRevisionGuid: w.molio_work_spec_paradigm_revision_guid,
        referencelistArea: w.molio_referencelist_area,
        referencelistAreaDate: w.molio_referencelist_area_date,
      },
      // Slice 10E — editable & locked metadata surfaces.
      createdBy: w.created_by,
      createdByOrganization: w.created_by_organization,
      issueDate: w.issue_date,
      reviewedBy: w.reviewed_by,
      approvedBy: w.approved_by,
      locked: {
        molioSpecRevisionNo: w.molio_spec_revision_no,
        molioSpecRevisionDate: w.molio_spec_revision_date,
      },
    })),
    bdbs: file.constructionElementSpecs.map((b) => {
      // The schema stores controlplan_design_id / controlplan_production_id
      // as TEXT. In practice Molio tools write them as the string form of
      // the control_plan.id integer — so we parse and check membership.
      // If the mapping is something else in real files (e.g. a GUID), this
      // simply returns an empty array and we see it in the tree.
      const cpIds = new Set(file.controlPlans.map((c) => c.id));
      const refs: number[] = [];
      for (const raw of [
        b.controlplan_design_id,
        b.controlplan_production_id,
      ]) {
        if (raw == null) continue;
        const asNum = Number.parseInt(raw, 10);
        if (Number.isFinite(asNum) && cpIds.has(asNum)) refs.push(asNum);
      }
      return {
        id: b.id,
        name: b.name,
        workSpecId: b.work_spec_id,
        isPfbb: b.is_pfbb !== 0,
        pfbbId: b.pfbb_id ?? null,
        revision: b.revision,
        revisionDate: b.revision_date,
        controlPlanIds: refs,
        refs: {
          basisGuid: b.molio_spec_guid,
          basisRevisionGuid: b.molio_spec_revision_guid,
          // BDB paradigm fields don't exist in the construction-element schema —
          // the paradigm concept is work-area-only. Keep null here so the UI
          // can just hide the paradigm row on BDB sub-tabs.
          paradigmGuid: null,
          paradigmRevisionGuid: null,
          referencelistArea: b.molio_referencelist_area,
          referencelistAreaDate: b.molio_referencelist_area_date,
        },
        // Slice 10E — editable & locked metadata surfaces.
        createdBy: b.created_by,
        createdByOrganization: b.created_by_organization,
        issueDate: b.issue_date,
        reviewedBy: b.reviewed_by,
        approvedBy: b.approved_by,
        locked: {
          molioSpecRevisionNo: b.molio_spec_revision_no,
          molioSpecRevisionDate: b.molio_spec_revision_date,
          controlplanDesignId: b.controlplan_design_id,
          controlplanProductionId: b.controlplan_production_id,
          commonControlplanDesignGuid: b.common_controlplan_design_guid,
          commonControlplanProductionGuid: b.common_controlplan_production_guid,
          molioConstructionElementSpecGuid:
            b.molio_construction_element_spec_guid,
          molioConstructionElementSpecRevisionGuid:
            b.molio_construction_element_spec_revision_guid,
          molioConstructionElementSpecRevisionNo:
            b.molio_construction_element_spec_revision_no,
          molioConstructionElementSpecRevisionDate:
            b.molio_construction_element_spec_revision_date,
        },
      };
    }),
    controlPlans: file.controlPlans.map((c) => ({
      id: c.id,
      numberText: c.number_text,
      title: c.title,
      controlPlanType: c.control_plan_type,
      revision: c.revision,
      revisionDate: c.revision_date,
      isEmpty: controlPlanIsEmpty(cpRowsByPlan[c.id] ?? []),
    })),
    contracts: file.contracts.map<ContractInfo>((c) => ({
      id: c.id,
      contractCode: c.contract_code,
      contractName: c.contract_name,
    })),
    sectionsByWorkSpec,
    sectionsByBdb,
    cpHeadersByPlan: groupControlPlanHeaders(file.controlPlanSectionHeaders),
    cpRowsByPlan,
    // Slice 10K — expose attachment summaries (no bytes) so the
    // Attachments modal can list them without an extra round-trip.
    attachments: file.attachments.map<AttachmentInfo>((a) => ({
      id: a.id,
      workSpecId: a.work_spec_id ?? 0,
      name: a.name,
      mimeType: a.mime_type,
      attachmentTypeId: a.attachment_type_id,
      byteLength: a.content.byteLength,
      sha1Hex: (a.sha1_hash ?? Buffer.alloc(0)).toString("hex"),
    })),
    // Slice 10I — surface `custom_data` rows read-only. Values are
    // stored as BLOB, so we base64-encode for IPC (Node Buffers
    // don't cross Electron IPC cleanly). Usually this array is
    // empty; non-empty means a third-party tool stashed something
    // in the file that we want the user to be aware of.
    customData: file.customData.map<CustomDataEntryInfo>((e) => ({
      key: e.key,
      valueBase64: e.value.toString("base64"),
      byteLength: e.value.byteLength,
    })),
  };
}

/**
 * Group control-plan headers by their parent plan id. The renderer
 * uses this to draw the section-group rows inside the table view.
 * Headers are sorted by `header_no` using a locale-aware natural sort
 * so e.g. "1.10" comes after "1.9".
 */
export function groupControlPlanHeaders(
  headers: ControlPlanSectionHeader[],
): Record<number, ControlPlanHeaderData[]> {
  const collator = new Intl.Collator(undefined, { numeric: true });
  const out: Record<number, ControlPlanHeaderData[]> = {};
  for (const h of headers) {
    (out[h.control_plan_id] ??= []).push({
      id: h.id,
      header: h.header,
      headerNo: h.header_no,
    });
  }
  for (const k of Object.keys(out)) {
    out[Number(k)]!.sort((a, b) => collator.compare(a.headerNo, b.headerNo));
  }
  return out;
}

/**
 * Group control-plan rows by their parent plan id. Ordering rules
 * live in `compareCpRows` (see ./cpRowSort.ts):
 *   - Populated `sectionNo` values sort naturally ("2" before "10").
 *   - Rows with empty `sectionNo` (e.g. a just-added blank row) sort
 *     to the BOTTOM so they appear below the existing numbered rows.
 *   - Ties broken by `id` so multiple blank rows keep insertion order.
 * The renderer rebuckets per-header at render time (small data set).
 */
export function groupControlPlanRows(
  rows: ControlPlanSection[],
): Record<number, ControlPlanRowData[]> {
  const collator = new Intl.Collator(undefined, { numeric: true });
  const out: Record<number, ControlPlanRowData[]> = {};
  for (const r of rows) {
    (out[r.control_plan_id] ??= []).push({
      id: r.id,
      headerId: r.header_id,
      controlType: r.control_type,
      sectionNo: r.section_no,
      subject: r.subject,
      reference: r.reference,
      method: r.method,
      quantity: r.quantity,
      time: r.time,
      acceptanceCriteria: r.acceptance_criteria,
      documentation: r.documentation,
      controlLevel: r.control_level,
      sampleLevel: r.sample_level,
    });
  }
  for (const k of Object.keys(out)) {
    out[Number(k)]!.sort((a, b) => compareCpRows(a, b, collator));
  }
  return out;
}
