//! Internal value-first runtime kernel.
//!
//! Platform packages consume this curated module. It intentionally contains no
//! source loading, filesystem publication, Ops First authority, or public custom
//! adapter registry.

export {
  createRuntime,
  check,
  prepareRuntimeReport,
  inspect,
  render,
  exportMedia,
  inspectFile,
  startConversion,
  startExport,
} from "./kernel.js";
export type { PreparedRuntimeReport } from "./report-preparation.js";
export { assertPreparedRuntimeReport } from "./report-preparation.js";
export { bindRuntimeApi, type RuntimeApi } from "./bind.js";
export { matchCortexView, type CortexMatch } from "../cortex/match.js";
export {
  planCortexRender,
  startCortexExport,
  cortexArtifactRecord,
  CortexNoViewError,
  type CortexPlan,
} from "../cortex/render.js";
export { createConversionArtifact } from "./conversion.js";

export {
  createExportBundle,
  createMediaRenderResult,
  freezeJsonObject,
  type CreateExportBundleInput,
} from "./bundle.js";

export {
  analyzeExportMediaValue,
  digestMediaProgram,
  analyzeMediaValue,
  authoredRenderFailureFinding,
  includeSemanticIR,
  parseRuntimeAt,
  type RuntimeInspectionContribution,
  type SemanticAnalysis,
} from "./semantic.js";

export {
  assertPortableArtifactPath,
  assertMimeType,
  verifyAndOwnBytes,
  readByteStream,
} from "./bytes.js";

export type {
  RuntimeAdapter,
  RuntimeAdapterInspectionRequest,
  RuntimeAdapterCollectionRequest,
  RuntimeAdapterPreflightRequest,
  RuntimeAdapterPreflight,
  RuntimeAdapterRenderRequest,
  RuntimeAdapterRenderOutput,
  RuntimeAdapterExportRequest,
  RuntimeAdapterArtifactData,
  RuntimeArtifactBacking,
  RuntimeAdapterExportOutput,
  RuntimeAdapterConversionRequest,
  RuntimeAdapterConversionOutput,
} from "./adapter.js";

export type {
  RuntimeCollectionEntry,
  RuntimeMediaSelection,
} from "./selection.js";
export { prepareRuntimeCompositionMedia } from "./selection.js";
export { selectMediaDefinition } from "./selection-value.js";

import { installStillLaneKit } from "../rendering/still-lane-kit.js";
import { defaultStillLaneKit } from "../rendering/still-lane-install.js";

installStillLaneKit(defaultStillLaneKit);

export { staticCollectionEntries } from "./selection.js";
export { resolveEncodedFrame, resolveFrameIndex } from "../shared/frame-clock.js";
export {
  generateInputBindings,
  type InputBindingLanguage,
  type GenerateInputBindingsOptions,
} from "./input-codegen.js";
export {
  compileNativeTimeline,
  evaluateNativeTimeline,
  NATIVE_TIMELINE_KIND,
  NATIVE_TIMELINE_SCHEMA_VERSION,
  type NativeCompiledTimeline,
  type CompileNativeTimelineResult,
} from "../ir/compile-native-timeline.js";
export {
  encodeDisplayListBinary,
  decodeDisplayListBinary,
  DISPLAY_LIST_BINARY_MAGIC,
  DISPLAY_LIST_BINARY_VERSION,
  isMediaElement,
  lowerDisplayList,
} from "@superimg/stdlib/tree";
export {
  extractOutlineParts,
  describeCapabilities,
  SUPPORTED_BLEND_MODES,
  SUPERIMG_CAPABILITIES_VERSION,
  SUPERIMG_INSPECTION_VERSION,
} from "./outline.js";
export {
  inspectPixels,
  inspectMotion,
  renderContactSheet,
  checkCraft,
  inspectTrajectories,
  diffTrajectories,
} from "../critique/craft-review.js";
export { explore, describeExploreAxes } from "./explore.js";
export type {
  ExploreAxisValue,
  ExploreAxes,
  ExploreChoice,
  ExploreDecision,
  ExploreStatus,
  ExploreEvaluationResult,
  ExploreCandidateRow,
  ExploreSpec,
  ExploreReport,
  ExploreAxisControlKind,
  ExploreAxisDescriptor,
} from "./explore.js";
export { revise, checkPixelLocality } from "./revise.js";
export type {
  ReviseOptions,
  ReviseMismatchKind,
  ReviseMismatch,
  ReviseRenditionSummary,
  ReviseReport,
  RgbaTuple,
  PixelLocalityScope,
  PixelLocalityEdit,
  PixelLocalityFrame,
  PixelLocalityMismatch,
  PixelLocalityReport,
} from "./revise.js";
export { explainMismatch } from "./explain.js";
export type {
  ExplainOpSnapshot,
  ExplainMismatchFrame,
  ExplainMismatchOptions,
  MismatchExplanation,
} from "./explain.js";
export type { PixelCheck, PixelCheckReport, PixelInspection, PixelChange, PixelInvariant } from "../critique/pixel-review.js";
export type {
  TemporalCraftCode,
  AudioCraftCode,
  AudioCraftMetrics,
  CraftFindingCode,
  CraftFinding,
  EntityFrameSample,
  EntityTrajectory,
  TrajectoryInspectionOptions,
  TrajectoryInspectionReport,
  TrajectoryDiffChangeKind,
  TrajectoryDiffChange,
  TrajectoryDiffOptions,
  TrajectoryDiffReport,
  SampledFrameSnapshot,
  CraftCriticContext,
  CraftCritic,
  InspectMotionOptions,
  MotionInspectionReport,
  RenderContactSheetOptions,
  ContactSheetResult,
  CheckCraftOptions,
  TemporalCraftMetrics,
  CraftReport,
  VerifyOptions,
  VerifyReport,
} from "../critique/craft-review.js";

export { planOutputs, verify, changedRanges, type OutputSelection, type PlannedOutput, type OutputPlan, type OutputVerification, type ChangedRange, type ChangedRangeGap, type ChangedRendition, type ChangedRangesReport, type ChangedRangesOptions } from "./outputs.js";
export {
  checkEdit,
  type CheckEditFrameRange,
  type CheckEditTarget,
  type CheckEditOptions,
  type CheckEditGap,
  type CheckEditMismatch,
  type CheckEditRendition,
  type CheckEditScope,
  type CheckEditReport,
} from "./check-edit.js";
