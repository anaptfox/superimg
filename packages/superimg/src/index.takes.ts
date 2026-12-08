//! Domain-agnostic content-addressed takes, diffing, feedback, and in-memory
//! store (`@foxworth/superimg/takes`). Safe in Node, browsers, and workers.

export {
  diffTakes,
  formatTakeDiff,
  takeFromExportBundle,
  createMemoryTakeStore,
} from "@superimg/core/takes";

export type {
  DiffTakesOptions,
  TakeFromBundleMeta,
  TakeFile,
  TakeOmission,
  TakeRendition,
  TakeFeedbackEntry,
  TakeCueSnapshot,
  TakeRecordV2,
  TakeLike,
  TakeStoreFilter,
  AddTakeFeedbackInput,
  TakeStore,
  TakeCueDiff,
  TakeFileDiff,
  TakeDiff,
} from "@superimg/core/takes";
