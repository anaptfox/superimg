//! Serializable contracts for SuperImg's semantic scene sidecar.
//!
//! The scene graph describes meaning; HTML remains the visual source of truth.
//! These contracts intentionally contain no DOM types so a snapshot can move
//! unchanged between the compiler, browser player, exporters, and edge runtimes.

import type { StateMachineDefinition } from "@superimg/stdlib/state-machine";
import type {
  CanvasSize,
  JsonObject,
  JsonValue,
  MediaCapabilities,
  MediaElement,
  RenderOutput,
  RenderContext,
  InteractiveCompositionRuntime,
} from "@superimg/types";

export type { CanvasSize };

import type { SceneNodeId, SceneTransform, SceneAnimation, SceneNodeStatePatch, SceneNodeDefinition, SceneFadeInOptions, ScenePulseOptions, SceneOperation, SceneCameraPatch, SceneCameraSnapshot, SceneStateDefinition, SceneStateInput, SceneNodeSnapshot, SceneSnapshot, SceneQuery, SceneSnapshotOptions, SceneRuntimeInput, SceneStyleRendererInput, SceneStyleRenderer, SceneNodeBinding, SceneCameraAuthoring, SceneAuthoring, SceneSemanticValue } from "@superimg/types";
export type { SceneNodeId, SceneTransform, SceneAnimation, SceneNodeStatePatch, SceneNodeDefinition, SceneFadeInOptions, ScenePulseOptions, SceneOperation, SceneCameraPatch, SceneCameraSnapshot, SceneStateDefinition, SceneStateInput, SceneNodeSnapshot, SceneSnapshot, SceneQuery, SceneSnapshotOptions, SceneRuntimeInput, SceneStyleRendererInput, SceneStyleRenderer, SceneNodeBinding, SceneCameraAuthoring, SceneAuthoring, SceneSemanticValue } from "@superimg/types";

/** Ordered explainer journey owned by the interactive package. */
export interface SceneGuide<TData = Record<string, unknown>> {
  readonly id: string;
  readonly steps: readonly SceneGuideStep<TData>[];
}

export interface SceneGuideStep<TData = Record<string, unknown>> {
  readonly id: string;
  readonly label: string;
  readonly note?: string;
  readonly scene: SceneRuntimeInput;
  readonly duration: string | { readonly durationSeconds: number };
  readonly data?: Partial<TData>;
  readonly prompt?: string;
  readonly focusNodeId?: string;
}

/** Derived timeline address of one guide step (half-open frame range). */
export interface GuideCheckpoint {
  readonly stepId: string;
  readonly label: string;
  readonly note?: string;
  readonly prompt?: string;
  readonly data?: unknown;
  readonly scene: SceneRuntimeInput;
  readonly focusNodeId?: string;
  readonly startFrame: number;
  readonly endFrame: number;
  readonly startSeconds: number;
  readonly durationSeconds: number;
}

export interface GuideLayout {
  readonly guideId: string;
  readonly totalSeconds: number;
  readonly totalFrames: number;
  readonly fps: number;
  readonly checkpoints: readonly GuideCheckpoint[];
}

/** Interactive-owned IR payload shape used inside the schema-0 extension. */
export interface MediaIRGuide {
  readonly id: string;
  readonly steps: readonly MediaIRGuideStep[];
}

export interface MediaIRGuideStep {
  readonly id: string;
  readonly label: string;
  readonly note?: string;
  readonly range: { startFrame: number; endFrame: number };
  readonly scene: SceneRuntimeInput;
  readonly focusNodeId?: string | null;
}

export interface SceneActionEvent {
  readonly action: string;
  readonly trigger: "click" | "hover-enter" | "hover-leave" | "focus" | "blur" | "scrub";
  readonly progress?: number;
  readonly nodeId: string;
  readonly frame: number;
  /** Identity of the accepted mounted render that declared this action. */
  readonly presentation: {
    readonly generation: number;
    readonly revision: number;
    readonly frame: number;
    readonly sceneId: string;
  };
}

export type InteractiveRenderContext<TData = JsonObject> = RenderContext<TData> & {
  scene: SceneAuthoring;
};

export interface InteractiveInputsSchema<TData = JsonObject> {
  defaults(): Partial<TData>;
}

/** One singular live interactive experience. */
export interface InteractiveDefinition<TData = JsonObject> {
  readonly kind: "interactive";
  /** Compiler or host metadata carried unchanged into the media runtime. */
  readonly mediaCapabilities?: MediaCapabilities;
  /** Composition-owned live projection factory; the guide remains deterministic for offline export. */
  createCompositionRuntime(): InteractiveCompositionRuntime;
  guide: SceneGuide<TData>;
  /**
   * Authored canvas. Offline export + discovery use this size.
   * When omitted, hosts fall back to 1920×1080 (`INTERACTIVE_DEFAULT_SIZE`).
   * Layout-sensitive templates should always set this explicitly.
   */
  size?: CanvasSize;
  sample?: TData;
  /** Optional typed inputs schema (`defineInputs(...)`) used for default values in live & replay hosts. */
  readonly inputs?: InteractiveInputsSchema<TData>;
  /** Optional deterministic state machine (`defineStateMachine(...)`) shared by live hosts and `recordPath()`. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly stateMachine?: StateMachineDefinition<any, any>;
  /** Property key under `ctx.data` where `StateMachineEvaluation` is attached (default `"stateMachine"`). */
  readonly stateKey?: string;
  render: (ctx: InteractiveRenderContext<TData>) => RenderOutput;
}

export interface DefineInteractiveInput<TData = JsonObject> {
  /** Optional guided walkthrough. When omitted, a single `"live"` step is synthesized for offline fallback. */
  guide?: SceneGuide<TData>;
  /**
   * Authored canvas for offline export and discovery inventory.
   * Defaults to 1920×1080 when omitted — do not assume the old video size.
   */
  size?: CanvasSize;
  sample?: TData;
  /** Optional typed inputs schema (`defineInputs(...)`); supplies `sample` defaults when `sample` is omitted. */
  inputs?: InteractiveInputsSchema<TData>;
  /** Optional deterministic state machine (`defineStateMachine(...)`) shared by live hosts and `recordPath()`. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  stateMachine?: StateMachineDefinition<any, any>;
  /** Property key under `ctx.data` where `StateMachineEvaluation` is attached (default `"stateMachine"`). */
  stateKey?: string;
  render: (ctx: InteractiveRenderContext<TData>) => RenderOutput;
}
