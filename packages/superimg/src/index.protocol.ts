//! Zero-heavy-dependency shared protocol contracts for SuperImg hosts,
//! CLI clients, daemons, MCP servers, Electron shells, and downstream Media Libs.
//! Contains NO Node builtins, Playwright, Sharp, or heavy rendering runtimes.

export {
  describeCapabilities,
  SUPPORTED_BLEND_MODES,
  SUPERIMG_CAPABILITIES_VERSION,
  SUPERIMG_INSPECTION_VERSION,
} from "@superimg/core/capabilities";

export const SUPERIMG_PROTOCOL_VERSION = 1 as const;

/** Canonical domain-agnostic SuperImg harness operation identifiers. */
export const SUPERIMG_HARNESS_OPERATIONS = Object.freeze({
  PROJECT_DISCOVER: "media.project.discover",
  SOURCE_DESCRIBE: "media.source.describe",
  SOURCE_CHECK: "media.source.check",
  SOURCE_INSPECT: "media.source.inspect",
  CRAFT_CHECK: "media.craft.check",
  TRAJECTORY_DIFF: "media.trajectory.diff",
  COLLECTION_SNAPSHOT: "media.collection.snapshot",
  ARTIFACT_COMPILE: "media.artifact.compile",
  EXPORT: "media.export",
  EDIT_PROPOSE: "media.edit.propose",
  ACCEPT: "media.accept",
  /** @deprecated Frozen literal-AST edit operations; prefer `media.edit.propose` with `MediaOriginRef`. */
  EDIT_BINDINGS: "media.edit.bindings",
  /** @deprecated Frozen literal-AST edit operations; prefer `media.edit.propose` with `MediaOriginRef`. */
  EDIT_SET_NODE_TRANSFORM: "media.edit.set-node-transform",
  /** @deprecated Frozen literal-AST edit operations; prefer `media.edit.propose` with `MediaOriginRef`. */
  EDIT_TRIM_SCENE_END: "media.edit.trim-scene-end",
  /** @deprecated Frozen literal-AST edit operations; prefer `media.edit.propose` with `MediaOriginRef`. */
  EDIT_SET_PHASE_BOUNDARY: "media.edit.set-phase-boundary",
  OUTLINE: "media.outline",
  TAKES_LIST: "media.takes.list",
  TAKES_DIFF: "media.takes.diff",
  PLUGINS_LIST: "media.plugins.list",
  PACKS_LIST: "media.packs.list",
} as const);

export type SuperImgHarnessOperationId =
  (typeof SUPERIMG_HARNESS_OPERATIONS)[keyof typeof SUPERIMG_HARNESS_OPERATIONS];

/**
 * Honest wire envelope structurally identical to `@foxworth/boundary/harness`
 * `HarnessEnvelope<T>` (declared without runtime Boundary dependency so
 * browser/edge/zero-dep protocol clients share the exact wire contract).
 */
export type SuperImgProtocolDelivery =
  | "not_started"
  | "not_completed"
  | "committed"
  | "awaiting_confirmation"
  | "unknown";

export type SuperImgProtocolRetryPolicy = "refresh" | "after-correction" | "never";

export type SuperImgProtocolErrorDisposition =
  | "policy_deny"
  | "user_reject"
  | "cancelled"
  | "validation"
  | "stale"
  | "conflict"
  | "fault"
  | "declared_error";

export type SuperImgProtocolActionKind =
  | "retry"
  | "refresh"
  | "confirm"
  | "inspect"
  | "configure"
  | "custom";

export interface SuperImgProtocolAction {
  readonly id: string;
  readonly label: string;
  readonly kind?: SuperImgProtocolActionKind;
  readonly target?: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

export interface SuperImgProtocolWarning {
  readonly code: string;
  readonly message: string;
  readonly hook?: string;
  readonly details?: unknown;
}

export interface SuperImgProtocolError {
  readonly code: string;
  readonly disposition: SuperImgProtocolErrorDisposition;
  readonly message: string;
  readonly retry: SuperImgProtocolRetryPolicy;
  readonly haltTurn: boolean;
  readonly recovery?: string;
  readonly actions?: readonly SuperImgProtocolAction[];
  readonly details?: unknown;
}

export interface SuperImgProtocolSuccessEnvelope<T> {
  readonly ok: true;
  readonly requestId: string;
  readonly delivery: "committed" | "awaiting_confirmation";
  readonly value: T;
  readonly warnings?: readonly SuperImgProtocolWarning[];
}

export interface SuperImgProtocolFailureEnvelope {
  readonly ok: false;
  readonly requestId: string;
  readonly delivery: SuperImgProtocolDelivery;
  readonly error: SuperImgProtocolError;
  readonly warnings?: readonly SuperImgProtocolWarning[];
}

export type SuperImgProtocolEnvelope<T> =
  | SuperImgProtocolSuccessEnvelope<T>
  | SuperImgProtocolFailureEnvelope;

/**
 * Retime-resilient spatial feedback pin shared across Desktop, Float,
 * Tailscale/Web Studios, CLI, and MCP. Anchor coordinates are normalized [0..1]
 * relative to the rendered stage and bound to semantic `entity` / `origin`.
 */
export interface SpatialPin {
  readonly id: string;
  readonly createdAt: string;
  readonly author?: string;
  readonly partId?: string;
  readonly tInPart?: number;
  readonly atSeconds: number;
  readonly normX: number;
  readonly normY: number;
  readonly entity?: string;
  readonly sourceRef?: string;
  readonly origin?: import("@superimg/types").MediaOriginRef;
  readonly note: string;
  readonly suggestedDelta?: Readonly<{
    readonly dx?: number;
    readonly dy?: number;
    readonly dScale?: number;
    readonly dSeconds?: number;
    readonly text?: string;
  }>;
  readonly annotatedBlobSha256?: string;
}

/**
 * Origin-routed edit proposal emitted by a Media Lib, Sigil plugin, or agent
 * in response to a `SpatialPin` or `CraftFinding`. Always requires explicit
 * owner acceptance (`TwoPhaseAcceptance`) before mutating project files.
 */
export interface OriginPatchProposal {
  readonly id: string;
  readonly pinId?: string;
  readonly entity?: string;
  readonly origin?: import("@superimg/types").MediaOriginRef;
  readonly path: string;
  readonly summary: string;
  readonly patch: string;
  readonly beforeContactSheetSha256?: string;
  readonly afterContactSheetSha256?: string;
}

export type {
  NumberInputField,
  BooleanInputField,
  StringInputField,
  EnumInputField,
  ColorInputField,
  TriggerInputField,
  InputFieldDescriptor,
  MediaInputSchema,
  InferInputs,
  InputValidationIssue,
  InputValidationResult,
  MediaInputsDefinition,
  MediaInputsSpec,
  OutlinePart,
  OutlineExtractionOptions,
  SuperImgCapabilities,
  MediaOriginRef,
  MediaBlendMode,
  RuntimeFinding,
  RuntimeFindingSeverity,
  RuntimeFindingCategory,
  RuntimeMediaCoordinates,
  RuntimeRenditionCoordinates,
  CheckReport,
  InspectReport,
  ExportManifest,
  ExportManifestArtifact,
  ExportProgressEvent,
  PublicationReceipt,
  DoctorReport,
} from "@superimg/types";

export type {
  TemporalCraftCode,
  AudioCraftCode,
  AudioCraftMetrics,
  CraftFindingCode,
  CraftFinding,
  EntityFrameSample,
  EntityTrajectory,
  TrajectoryInspectionReport,
  TrajectoryDiffChangeKind,
  TrajectoryDiffChange,
  TrajectoryDiffReport,
  TemporalCraftMetrics,
  CraftReport,
  VerifyReport,
} from "@superimg/core/runtime";

export type {
  PlayerEntityBound,
  PlayerHitMatch,
} from "@superimg/player/dom";

export type {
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
