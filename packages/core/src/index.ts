/**
 * Public API of the Molio 2.0 core package.
 *
 * This package is pure TypeScript / Node and knows nothing about Electron,
 * React, or the DOM. The UI layer uses only what is exported from here.
 */

export * from "./types.js";
export {
  CoreError,
  SectionBodyTooLongError,
  parseCoreErrorMessage,
  type CoreErrorCode,
  type CoreErrorParams,
  type CoreErrorParamValue,
} from "./errors.js";
export {
  openMoliospec,
  MoliospecHandle,
  isGzipped,
  isSqlite,
  type OpenMoliospecOptions,
  type SaveAsOptions,
} from "./io.js";

// Path canonicalisation. Shared by the editor and the MCP server, which
// compare paths across a process boundary (M4).
//
// Placed here, and not at the end of the file, on purpose: the Community
// straddler patch removes the molio-api block, which is the last thing in
// this file, and its hunk runs to the end. Anything added after that block
// makes the patch fail. Anything added before it just shifts the line
// numbers, which patch handles.
export { canonicalPath, samePath } from "./paths.js";
// Task 105 - DOM-free allowlist sanitizer for section bodies, applied
// by applyEdits to every body write. The allowlist is exported for the
// parity test against the renderer's copy.
export { sanitizeSectionBody } from "./sanitizeSectionBody.js";
export {
  SECTION_BODY_ALLOWED_TAGS,
  SECTION_BODY_ALLOWED_ATTRS,
  SECTION_BODY_MAX_LENGTH,
  ALLOWED_CLASSES_BY_TAG as SECTION_BODY_ALLOWED_CLASSES,
  isAllowedAttribute,
} from "./sectionBodyAllowlist.js";
// Task 192 - the editor's userData folder name and the MCP state
// folder name, packaged vs dev. Shared by main and the MCP server.
export {
  EDITOR_DEV_PROFILE_ENV,
  DEFAULT_EDITOR_DEV_PROFILE,
  MCP_STATE_DIR,
  readEditorDevProfile,
  editorDevProfile,
  editorUserDataDirName,
  mcpStateDirName,
} from "./editorDataDir.js";
// Task 155 - fiksdato -> versionDate for the reference-list lookup.
// Not under molio-api/: it is pure date arithmetic, not API client
// code. Main and the MCP server import it; the renderer must not
// (see the file's own header).
export {
  isIsoDateOnly,
  danishDayEndToVersionDate,
  resolveReferencelistDate,
  type ReferencelistDateCandidate,
  type ReferencelistDateResolution,
  type ReferencelistDateSource,
} from "./referencelistDate.js";
export * from "./referencelistDateText.js"; // card 188, shared with MCP
export {
  readMoliospec,
  readDbVersion,
  readAttachmentBytes,
  type AttachmentBytesResult,
} from "./read.js";
export {
  CURRENT_DB_VERSION,
  OLDEST_CURRENT_SCHEMA_VERSION,
  applyCanonicalSchema,
  CANONICAL_TABLES,
  CANONICAL_TABLE_EXTRAS,
  CANONICAL_SEEDS,
  readColumns,
  columnsMatch,
  type CanonicalColumn,
  type SchemaExtra,
} from "./schema.js";
export {
  planMigration,
  migrateToCurrent,
  compareDbVersion,
  getCanonicalColumns,
  type MigrationPlan,
  type MigrationResult,
} from "./migrate.js";
export {
  applyEdits,
  type Edit,
  type SectionBodyEdit,
  type ApplyEditsResult,
  type CpRowEditableField,
} from "./write.js";
export {
  readWorkSpecSections,
  workSpecMolioLinks,
  type FillWorkSpecEdit,
  type WorkSpecMolioLinks,
  type WorkSpecSectionCopy,
} from "./workSpecFill.js";
export {
  createWorkSpec,
  duplicateWorkArea,
  deleteWorkArea,
  deleteBdb,
  getDeleteImpact,
  type CreateWorkSpecArgs,
  type CreateWorkSpecResult,
  type DuplicateWorkAreaArgs,
  type DuplicateWorkAreaResult,
  type DeleteWorkAreaArgs,
  type DeleteBdbArgs,
  type DeleteSummary,
  type DeleteImpact,
} from "./writeStructural.js";
export {
  stampNewProjectIdentity,
  type NewProjectIdentity,
  type NewProjectIdentityOptions,
} from "./newProject.js";
export {
  createContract,
  deleteContract,
  type CreateContractArgs,
  type CreateContractResult,
} from "./writeContract.js";
export {
  createBdb,
  duplicateBdb,
  createPfbbChild,
  type CreateBdbArgs,
  type CreateBdbResult,
  type DuplicateBdbArgs,
  type DuplicateBdbResult,
  type CreatePfbbChildArgs,
  type CreatePfbbChildResult,
} from "./writeBdb.js";
export {
  createControlPlan,
  duplicateControlPlan,
  moveControlPlan,
  deleteControlPlan,
  addControlPlanRow,
  deleteControlPlanRow,
  addControlPlanHeader,
  deleteControlPlanHeader,
  type CpSlot,
  type CreateControlPlanArgs,
  type CreateControlPlanResult,
  type DuplicateControlPlanArgs,
  type DuplicateControlPlanResult,
  type MoveControlPlanArgs,
  type MoveControlPlanResult,
  type AddControlPlanRowArgs,
  type AddControlPlanHeaderArgs,
} from "./writeCp.js";
export {
  addAttachment,
  deleteAttachment,
  replaceAttachment,
  renameAttachment,
  moveAttachment,
  DuplicateAttachmentError,
  type AddAttachmentArgs,
  type ReplaceAttachmentArgs,
} from "./writeAttachment.js";
export {
  VIRTUAL_WORK_SPEC_NAME,
  VIRTUAL_WORK_SPEC_CODE,
  isVirtualWorkSpec,
  findVirtualWorkSpecId,
  ensureVirtualWorkSpec,
  migrateOrphanPfbbMasters,
  moveBdbToVirtualWorkSpec,
  type EnsureVirtualWorkSpecResult,
  type MigrateOrphanPfbbMastersResult,
  type MoveBdbToVirtualWorkSpecResult,
} from "./pfbbWorkSpec.js";
export {
  searchSections,
  sectionHtmlToText,
  type SearchSectionHit,
  type SearchSectionInput,
  type SearchSectionsOptions,
} from "./searchSections.js";
export {
  importFromMoliospec,
  getImportPrecheck,
  fillEmptyWorkSpec,
  type ImportPlan,
  type WorkAreaImportPlan,
  type BdbImportPlan,
  type ImportPrecheck,
  type WorkAreaCollision,
  type BdbCollision,
  type ImportResult,
  type CollisionPolicy,
  type FillEmptyWorkSpecResult,
} from "./import.js";
// Community edition: the Molio API client + types are Glasshouse-only and the
// `molio-api` module is removed by the strip, so this re-export is dropped.
