/**
 * Import-from-another-moliospec IPC handlers (Slice 6K).
 *
 * Three handlers:
 *   - `import:read-source`  read-only: returns just enough of the
 *                           source file for the Import modal to
 *                           render its tree (contracts, work areas,
 *                           BDBs). No section bodies.
 *   - `import:precheck`     read-only on both source + target;
 *                           returns the collision report so the UI
 *                           can build the per-item resolution
 *                           dialogs.
 *   - `import:apply`        opens target (with mtime check), opens
 *                           source read-only, runs
 *                           core.importFromMoliospec inside a
 *                           transaction on target, saveAs target,
 *                           closes both. Returns new mtime + summary
 *                           counts.
 *
 * NOTE: We use string literals for the channel names instead of
 * `Channels.importPrecheck` etc. Rollup's property-DCE quirk dropped
 * those keys from the bundled `Channels` object (even though the
 * source has them), making both accesses resolve to `undefined` —
 * Electron then threw "Attempted to register a second handler for
 * 'undefined'" on startup. The Channels entries are kept in
 * shared/ipc.ts for typing consistency; the wire-level strings are
 * the same ("import:precheck" / "import:apply" /
 * "import:read-source").
 *
 * Extracted from `main/index.ts` in slice #233-followup.
 */

import { ipcMain } from "electron";

import {
  getImportPrecheck,
  importFromMoliospec,
  openMoliospec,
  readMoliospec,
  readWorkSpecSections,
  workSpecMolioLinks,
} from "@molio2-editor/core";
import {
  Channels,
  type ContractInfo,
  type ImportApplyRequest,
  type ImportApplyResult,
  type ImportPrecheckRequest,
  type ImportPrecheckResult,
  type ReadFillSectionsRequest,
  type ReadFillSectionsResult,
  type ReadImportSourceRequest,
  type ReadImportSourceResult,
} from "../../shared/ipc.js";
import { saveAsSelfWrite } from "../fileWatcher.js";
import { openForInPlaceWrite } from "./openForInPlaceWrite.js";
import { preflight, safeMtimeMs } from "./shared.js";
import { assertMoliospecPath } from "../pathGuards.js";

ipcMain.handle(
  "import:precheck",
  async (_event, req: ImportPrecheckRequest): Promise<ImportPrecheckResult> => {
    // Task 106: main does not trust a path from the renderer.
    assertMoliospecPath(req.sourcePath, "sourcePath");
    assertMoliospecPath(req.targetPath, "targetPath");
    console.log("[main] importPrecheck:", {
      source: req.sourcePath,
      target: req.targetPath,
      wsN: req.plan.workAreas.length,
      bdbN: req.plan.bdbs.length,
    });
    const tgtOk = await safeMtimeMs(req.targetPath);
    if (tgtOk === null) return { kind: "missing", which: "target" };
    const srcOk = await safeMtimeMs(req.sourcePath);
    if (srcOk === null) return { kind: "missing", which: "source" };
    let tgt: Awaited<ReturnType<typeof openMoliospec>> | null = null;
    let src: Awaited<ReturnType<typeof openMoliospec>> | null = null;
    try {
      // The precheck only reads, but it reads the target on behalf of
      // an in-place import, and it asks about `work_spec.contract_id` -
      // a column an old file does not have. Guarding here means the
      // user gets the "save it as a new file first" message before the
      // import dialog, instead of a raw SQLite error inside it.
      tgt = await openForInPlaceWrite(req.targetPath);
      // The import SOURCE is only ever read, so upgrading it costs
      // nothing and the file on disk is never written back. Doing it
      // means an old file can still be raided for content - the one
      // rescue path a user has for a project they cannot edit
      // otherwise - and the import code gets the schema it expects
      // instead of one missing tables. Task 1 / M1.
      src = await openMoliospec(req.sourcePath, { migrate: true });
      const precheck = getImportPrecheck(tgt, src, req.plan);
      return { kind: "ok", precheck };
    } catch (err) {
      console.error("[main] importPrecheck failed:", err);
      throw err;
    } finally {
      if (src) {
        try {
          await src.close();
        } catch (err) {
          console.error("[main] importPrecheck: src.close failed:", err);
        }
      }
      if (tgt) {
        try {
          await tgt.close();
        } catch (err) {
          console.error("[main] importPrecheck: tgt.close failed:", err);
        }
      }
    }
  },
);

ipcMain.handle(
  "import:read-source",
  async (
    _event,
    req: ReadImportSourceRequest,
  ): Promise<ReadImportSourceResult> => {
    // Task 106: main does not trust a path from the renderer.
    assertMoliospecPath(req.sourcePath, "sourcePath");
    console.log("[main] readImportSource:", req.sourcePath);
    const mtime = await safeMtimeMs(req.sourcePath);
    if (mtime === null) return { kind: "missing" };
    let handle: Awaited<ReturnType<typeof openMoliospec>> | null = null;
    try {
      handle = await openMoliospec(req.sourcePath, { migrate: true });
      const file = readMoliospec(handle);
      return {
        kind: "ok",
        summary: {
          contracts: file.contracts.map<ContractInfo>((c) => ({
            id: c.id,
            contractCode: c.contract_code,
            contractName: c.contract_name,
          })),
          workAreas: file.workSpecs.map((w) => ({
            id: w.id,
            workAreaCode: w.work_area_code,
            workAreaName: w.work_area_name,
            contractId: w.contract_id,
          })),
          bdbs: file.constructionElementSpecs.map((b) => ({
            id: b.id,
            name: b.name,
            workSpecId: b.work_spec_id,
          })),
        },
      };
    } catch (err) {
      console.error("[main] readImportSource failed:", err);
      throw err;
    } finally {
      if (handle) {
        try {
          await handle.close();
        } catch (err) {
          console.error("[main] readImportSource: close failed:", err);
        }
      }
    }
  },
);

ipcMain.handle(
  "import:apply",
  async (_event, req: ImportApplyRequest): Promise<ImportApplyResult> => {
    // Task 106: main does not trust a path from the renderer.
    assertMoliospecPath(req.sourcePath, "sourcePath");
    assertMoliospecPath(req.path);
    console.log("[main] importApply:", {
      source: req.sourcePath,
      target: req.path,
      wsN: req.plan.workAreas.length,
      bdbN: req.plan.bdbs.length,
    });
    const pre = await preflight(req.path, req.storedMtimeMs, req.force);
    if (pre) return pre;
    const srcExists = await safeMtimeMs(req.sourcePath);
    if (srcExists === null) return { kind: "source-missing" };

    let tgt: Awaited<ReturnType<typeof openMoliospec>> | null = null;
    let src: Awaited<ReturnType<typeof openMoliospec>> | null = null;
    try {
      tgt = await openForInPlaceWrite(req.path);
      src = await openMoliospec(req.sourcePath, { migrate: true });
      const result = importFromMoliospec(tgt, src, req.plan);
      const mtimeMs = await saveAsSelfWrite(tgt, req.path);
      return {
        kind: "ok",
        mtimeMs,
        summary: {
          workAreasImported: result.workAreasImported,
          bdbsImported: result.bdbsImported,
          controlPlansImported: result.controlPlansImported,
          skippedWorkAreas: result.skippedWorkAreas,
          skippedBdbs: result.skippedBdbs,
        },
      };
    } catch (err) {
      console.error("[main] importApply failed:", err);
      throw err;
    } finally {
      if (src) {
        try {
          await src.close();
        } catch (err) {
          console.error("[main] importApply: src.close failed:", err);
        }
      }
      if (tgt) {
        try {
          await tgt.close();
        } catch (err) {
          console.error("[main] importApply: tgt.close failed:", err);
        }
      }
    }
  },
);

/* ------------------------------------------------------------------ */
/*  Card 239 — readFillSections                                       */
/* ------------------------------------------------------------------ */

/**
 * Read the sections of one work area in a source file, so the editor
 * can stage them as an unsaved fill of an empty work area. Read-only:
 * nothing is written here; the sections reach the open file with the
 * user's next Save (core `applyEdits`, edit `fillWorkSpec`).
 *
 * Without `sourceWorkSpecId` the source must hold exactly one work
 * area (a Molio standard does); with more, the answer is `pick`.
 */
ipcMain.handle(
  Channels.readFillSections,
  async (
    _event,
    req: ReadFillSectionsRequest,
  ): Promise<ReadFillSectionsResult> => {
    // Task 106: main does not trust a path from the renderer.
    assertMoliospecPath(req.sourcePath, "sourcePath");
    if (
      req.sourceWorkSpecId !== undefined &&
      !Number.isInteger(req.sourceWorkSpecId)
    ) {
      throw new Error("sourceWorkSpecId must be an integer.");
    }
    console.log("[main] readFillSections:", req.sourcePath);
    if ((await safeMtimeMs(req.sourcePath)) === null) {
      return { kind: "missing" };
    }
    let src: Awaited<ReturnType<typeof openMoliospec>> | null = null;
    try {
      // Read-only source: upgrading an old schema in memory is safe
      // and nothing is written back (same reasoning as import).
      src = await openMoliospec(req.sourcePath, { migrate: true });
      const workAreas = readMoliospec(src).workSpecs;
      let chosen = workAreas.find((w) => w.id === req.sourceWorkSpecId);
      if (req.sourceWorkSpecId === undefined) {
        if (workAreas.length === 0) return { kind: "empty" };
        if (workAreas.length > 1) {
          return {
            kind: "pick",
            workAreas: workAreas.map((w) => ({
              id: w.id,
              workAreaCode: w.work_area_code ?? null,
              workAreaName: w.work_area_name,
              contractId: w.contract_id ?? null,
            })),
          };
        }
        chosen = workAreas[0];
      }
      if (!chosen) return { kind: "empty" };
      const sections = readWorkSpecSections(src, chosen.id);
      if (sections.length === 0) return { kind: "empty" };
      return {
        kind: "ok",
        sections,
        links: workSpecMolioLinks(chosen),
        source: {
          code: chosen.work_area_code ?? null,
          name: chosen.work_area_name,
        },
      };
    } finally {
      if (src) {
        try {
          await src.close();
        } catch (err) {
          console.error("[main] readFillSections: close failed:", err);
        }
      }
    }
  },
);
