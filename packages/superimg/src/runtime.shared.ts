//! Shared public types for `@foxworth/superimg/runtime`.
//!
//! Platform binders provide `init()`, `setup()`, `doctor()`, and the media-first
//! operations from `bindRuntimeApi`.

/** A complete browser-ready module closure prepared by the calling host. */
export interface NativeSurfacePreparationOptions {
  readonly entry: string;
  readonly files: Readonly<Record<string, string | Uint8Array>>;
}

export interface NativeSurfacePreparation {
  readonly module: Readonly<{ identity: string; moduleUrl: string; bridgeUrl: string }>;
  readonly nativeModuleSets: readonly import("@superimg/types").PreparedNativeModuleSet[];
}

export {
  PRORES_MASTER_ENCODING,
  PRORES_MASTER_ALPHA_ENCODING,
  SuperImgError,
  isSuperImgError,
  RuntimeInfrastructureError,
  RuntimeDisposedError,
  CapabilityUnavailableError,
  RuntimeCancelledError,
  MediaPreflightError,
  ExportBundleDisposedError,
} from "@superimg/types";

export {
  generateInputBindings,
  encodeDisplayListBinary,
  decodeDisplayListBinary,
  DISPLAY_LIST_BINARY_MAGIC,
  DISPLAY_LIST_BINARY_VERSION,
  extractOutlineParts,
  describeCapabilities,
  SUPPORTED_BLEND_MODES,
  SUPERIMG_CAPABILITIES_VERSION,
  SUPERIMG_INSPECTION_VERSION,
  inspectMotion,
  renderContactSheet,
  checkCraft,
  inspectTrajectories,
  diffTrajectories,
  planOutputs,
  verify,
} from "@superimg/core/runtime";
export type {
  InputBindingLanguage,
  GenerateInputBindingsOptions,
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
  OutputPlan, OutputSelection, PlannedOutput, OutputVerification,
  VerifyOptions,
  VerifyReport,
} from "@superimg/core/runtime";

export type {
  MediaValue,
  ExportableMedia,
  OutlinePart,
  OutlineExtractionOptions,
  SuperImgCapabilities,
  MediaOriginRef,
  InitOptions,
  Runtime,
  MediaRuntimeCapabilities as RuntimeCapabilities,
  RuntimeMediaCoordinates,
  RuntimeRenditionCoordinates as RenditionCoordinates,
  RuntimeFinding,
  RuntimeTechnicalCoverage,
  CheckOptions,
  CheckReport,
  InspectOptions,
  InspectReport,
  MediaRenderOptions as RenderOptions,
  MediaRenderResult as RenderResult,
  ExportOptions,
  ExportTarget,
  ExportRenditionRequest,
  ExportManifest,
  ExportManifestArtifact,
  ExportArtifact,
  ExportBundle,
  PublicationReceipt,
  FrozenAssetMetadata,
  FrozenFontMetadata,
  SuperImgErrorCode,
  DoctorReport,
  SetupOptions,
} from "@superimg/types";

export type {
  EncodingQuality,
  MediaInput,
  MediaInspection,
  MediaTrackInspection,
  MediaInspectOptions,
  MediaTrim,
  ConversionTrackSelection,
  ConversionVideoSelection,
  ConversionCopyOptions,
  ConversionTrackPlan,
  ConversionSource,
  ConversionRequest,
  ConversionArtifact,
  PausableJob,
  JobState,
  JobEvent,
} from "@superimg/types";
