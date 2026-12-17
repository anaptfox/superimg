export type {
  Rasterizer,
  RenderEngine,
  RenderJob,
  RenderPlan,
  RenderProgress,
  VideoEncoder,
} from "@superimg/types";

export {
  CollectionExecutionError,
  loadCollectionEntries,
  type LoadCollectionEntriesOptions,
  type ResolvedEntry,
} from "./collection/index.js";

export {
  createNodeRuntimeAdapter,
  type NodeRuntimeAdapterOptions,
} from "./runtime/index.js";
export type {
  CompositionFrameCacheIdentity,
  CompositionFrameCacheOptions,
} from "./runtime/index.js";

export { doctor, setup } from "./doctor.js";
export type { DoctorReport, SetupOptions } from "@superimg/types";

export { inspectEncodedMedia } from "./narration-probe.js";

export { prepareNodeMediaExport, type PreparedNodeMediaExport } from "./runtime/index.js";
export {
  hashSourceGraph,
  hashSourceGraphDetailed,
  loadCheckDiskCache,
  saveCheckDiskCache,
  DEFAULT_CHECK_CACHE_RELATIVE_PATH,
  type CheckDiskCacheFile,
  type HashSourceGraphOptions,
  type SourceGraphHashEntry,
} from "./library/source-graph.js";
