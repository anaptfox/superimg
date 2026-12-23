export {
  assertPreparedMediaSource,
  assertSnapshotCurrent,
  compileNodeMediaSource,
  compilePreparedScene,
  defineSuperimgConfig,
  hashJson,
  listNodeMediaLocalAssets,
  loadNodeMediaValue,
  loadProjectConfig,
  materializeNodeMediaAssets,
  providerDigest,
  prepareSource,
  resolveNodeMediaSourceAnalysis,
  resolveProjectAssetDirs,
  snapshotCollection
} from "../../superimg-node/src/library/source-entry.js";
export type {
  CompiledNodeMediaSource,
  LoadedNodeMediaValue,
  LoadedProjectConfig,
  LoadNodeMediaValueOptions,
  MediaCollectionSnapshot,
  MediaCollectionSnapshotEntry,
  MediaJsonObject,
  MediaJsonValue,
  NodeMediaAuthoringOptions,
  ProviderExecutionOptions,
  PreparedSource,
  PreparedPreview,
  PrepareSourceOptions,
  PreparedSceneOptions,
  PreparedSceneProgram,
  SuperimgProjectConfig,
  SuperimgProjectDefaults
} from "../../superimg-node/src/library/source-entry.js";

// Provider-free checks on compiled or already-loaded sources.
export { checkCompiledSource, inspectCompiledSource } from "../../superimg-node/src/library/source-analysis.js";
export { checkNodeSource } from "../../superimg-node/src/library/source-check.js";
export type { CheckNodeSourceInput, CheckReport, CheckIssue, CheckSample, CheckPhase } from "../../superimg-node/src/library/source-check.js";
export { inspectPreparedSource, type PreparedSourceInspection, type SourceInspectionSample } from "../../superimg-node/src/library/source-inspect.js";

export { fitPngWidth, pngSize } from "../../superimg-node/src/library/png.js";
export {
  captureSeekableHtmlDiagnostics,
  VariantReuseCache,
  variantDependencyKey,
  type HtmlDiagnosticPage,
  type HtmlDiagnosticCaptureOptions,
  type HtmlDiagnosticCaptureResult,
  type HtmlFrameObservation,
  type VariantDependencies,
} from "../../superimg-node/src/library/source-entry.js";
