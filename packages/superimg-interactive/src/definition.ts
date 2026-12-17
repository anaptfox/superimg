import { delegateSceneActions } from "./delegated-actions.js";
import { sceneProjectionInput } from "@superimg/stdlib/scene-semantic";
import { isMediaElement } from "@superimg/types";
import { resolveSceneTree, collectSceneSnapshots } from "@superimg/stdlib/tree";
import {
  evaluateStateMachine,
  type StateMachineDefinition,
  type StateMachineEvent,
} from "@superimg/stdlib/state-machine";
//! Omakase authoring for one live, explorable media experience.

import type {
  CanvasSize,
  CompileResult,
  JsonObject,
  MediaDefinition,
  RenderContext,
  InteractiveCompositionRuntime,
  VideoDefinition,
} from "@superimg/types";
import { Frame, Html, h } from "@superimg/stdlib/tree";
import { lower } from "@superimg/stdlib/tree/lower";
import type {
  DefineInteractiveInput,
  InteractiveDefinition,
  SceneGuide,
  SceneActionEvent,
  SceneRuntimeInput,
  SceneSnapshot,
  SceneStyleRenderer,
} from "./contracts.js";
import {
  interactiveSceneAtFrame,
  interactiveStepAtFrame,
  layoutInteractiveGuide,
  parseInteractiveDuration,
} from "./guide-controller.js";
import {
  createInteractiveSceneAuthoring,
  projectInteractiveSceneHtml,
  projectInteractiveSceneTree,
} from "./semantic.js";

export const INTERACTIVE_DEFAULT_FPS = 30;
export const INTERACTIVE_DEFAULT_SIZE = Object.freeze({
  width: 1920,
  height: 1080,
});

/** The clock derived from the guide. Interactive authors do not repeat it. */
export interface InteractiveClock {
  readonly fps: number;
  readonly durationSeconds: number;
  readonly totalFrames: number;
}

/**
 * Define one interactive experience. Live data belongs to the host, while
 * `sample` is only the optional offline/preview value.
 */
export function resolveInteractiveSize(
  size: CanvasSize | undefined = undefined,
): CanvasSize {
  if (size === undefined) return { ...INTERACTIVE_DEFAULT_SIZE };
  assertInteractiveSize(size);
  return Object.freeze({ width: size.width, height: size.height });
}

export function defineInteractive<TData = JsonObject>(
  input: DefineInteractiveInput<TData>,
): InteractiveDefinition<TData> {
  assertInteractiveInput(input);
  const resolvedGuide: SceneGuide<TData> = input.guide ?? {
    id: "live",
    steps: [
      {
        id: "live",
        label: "Live",
        duration: "1s",
        scene: {},
      },
    ],
  };
  // Validate the complete guide at definition time, including duplicate ids,
  // positive durations, and the minimum one-frame-per-step invariant.
  resolveInteractiveClock(resolvedGuide);
  const size =
    input.size !== undefined ? resolveInteractiveSize(input.size) : undefined;
  const resolvedSample =
    input.sample !== undefined
      ? input.sample
      : input.inputs !== undefined
        ? (input.inputs.defaults() as TData)
        : undefined;
  const definition: InteractiveDefinition<TData> &
    NonNullable<CompileResult["interactive"]> = Object.freeze({
    kind: "interactive" as const,
    guide: resolvedGuide,
    ...(size !== undefined ? { size } : {}),
    ...(resolvedSample !== undefined ? { sample: resolvedSample } : {}),
    ...(input.inputs !== undefined ? { inputs: input.inputs } : {}),
    ...(input.stateMachine !== undefined ? { stateMachine: input.stateMachine } : {}),
    ...(input.stateKey !== undefined ? { stateKey: input.stateKey } : {}),
    render: input.render,
    createCompositionRuntime(
      this: InteractiveDefinition<TData> | void,
    ): InteractiveCompositionRuntime {
      // Hosts may stamp a clone of this frozen definition. Detached factory
      // calls retain the original definition as their source.
      const source = isInteractiveDefinition<TData>(this) ? this : definition;
      const runtime: InteractiveRuntimeTemplate<TData> =
        lowerInteractiveDefinition(source);
      return {
        media: runtime,
        setScene: (value: unknown) =>
          runtime.setInteractiveScene(value as SceneRuntimeInput),
        getSnapshot: () => runtime.getInteractiveSnapshot(),
        subscribe: (listener: (snapshot: unknown) => void) =>
          runtime.subscribeInteractiveScene(listener),
        attachActions: (
          container: HTMLElement,
          getFrame: () => number,
          listener: (event: {
            readonly action: string;
            readonly trigger?: SceneActionEvent["trigger"];
            readonly progress?: number;
            readonly nodeId: string;
            readonly frame: number;
          }) => void,
        ) => runtime.attachActions(container, getFrame, listener),
      } satisfies import("@superimg/types").InteractiveCompositionRuntime;
    },
  });
  return definition;
}

export function resolveInteractiveClock<TData = Record<string, unknown>>(
  guide: SceneGuide<TData>,
  fps = INTERACTIVE_DEFAULT_FPS,
): InteractiveClock {
  if (!Number.isInteger(fps) || fps <= 0) {
    throw new RangeError("Interactive fps must be a positive integer");
  }
  let durationSeconds = 0;
  for (const step of guide.steps) {
    durationSeconds += parseInteractiveDuration(step.duration, fps);
  }
  const layout = layoutInteractiveGuide(guide, durationSeconds, fps);
  return Object.freeze({
    fps,
    durationSeconds,
    totalFrames: layout.totalFrames,
  });
}

/**
 * Lower an interactive definition to the existing browser media engine.
 * This is an integration seam, not a second authoring API.
 */
export interface InteractiveRuntimeTemplate<TData> extends MediaDefinition<
  TData,
  "video",
  RenderContext<TData>
> {
  setInteractiveScene(value: SceneRuntimeInput): void;
  getInteractiveSnapshot(): SceneSnapshot;
  subscribeInteractiveScene(
    listener: (snapshot: SceneSnapshot) => void,
  ): () => void;
  attachActions(
    container: HTMLElement,
    getFrame: () => number,
    listener: (event: {
      readonly action: string;
      readonly trigger?: SceneActionEvent["trigger"];
      readonly progress?: number;
      readonly nodeId: string;
      readonly frame: number;
    }) => void,
  ): () => void;
}

export interface LowerInteractiveOptions {
  sceneRenderer?: SceneStyleRenderer;
  sceneStyle?: string;
}

export function lowerInteractiveDefinition<TData>(
  definition: InteractiveDefinition<TData>,
  options: LowerInteractiveOptions = {},
): InteractiveRuntimeTemplate<TData> {
  return lowerInteractiveRuntime(definition, options);
}

/** One scripted or recorded interaction point along a deterministic timeline. */
export interface InteractivePathKeyframe<TData = Record<string, unknown>> {
  /** Timestamp in seconds (>= 0) when this interaction takes effect. */
  readonly atSeconds: number;
  /** Optional shallow data patch applied cumulatively from `atSeconds` onward. */
  readonly data?: Partial<TData>;
  /** Optional trigger name fired at `atSeconds` for `options.stateMachine`. */
  readonly trigger?: string;
  /** Optional guide step id to activate at `atSeconds` (applies that step's data and scene overrides). */
  readonly step?: string;
  /** Optional scene overrides merged from `atSeconds` onward. */
  readonly scene?: SceneRuntimeInput;
}

export interface RecordPathOptions extends LowerInteractiveOptions {
  /** Frame rate override (defaults to `INTERACTIVE_DEFAULT_FPS`). */
  readonly fps?: number;
  /** Total duration in seconds (defaults to max of guide duration and last keyframe + 1s). */
  readonly durationSeconds?: number;
  /** Canvas size override (defaults to interactive definition size). */
  readonly size?: CanvasSize;
  /** Optional pure state machine evaluated against keyframe triggers/data at each frame. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly stateMachine?: StateMachineDefinition<any, any>;
  /** Property key under `ctx.data` where the full `StateMachineEvaluation` is attached (default `"stateMachine"`). */
  readonly stateKey?: string;
}

/**
 * Project a live `InteractiveDefinition` + a deterministic sequence of
 * parameter/step keyframes into a pure `VideoDefinition` usable anywhere
 * deterministic media is accepted (`Program`, `verify()`, `diffTrajectories()`,
 * `DisplayList v1`, and MP4/PNG/WebM export).
 */
export function recordPath<TData extends Record<string, unknown> = Record<string, unknown>>(
  definition: InteractiveDefinition<TData>,
  keyframes: readonly InteractivePathKeyframe<TData>[],
  options: RecordPathOptions = {},
): VideoDefinition<TData> {
  assertInteractiveDefinition<TData>(definition);
  const fps = options.fps ?? INTERACTIVE_DEFAULT_FPS;
  const clock = resolveInteractiveClock(definition.guide, fps);
  const size = resolveInteractiveSize(options.size ?? definition.size);

  const sorted = keyframes.map((kf, idx) => {
    if (!Number.isFinite(kf.atSeconds) || kf.atSeconds < 0) {
      throw new RangeError(`recordPath() keyframe[${idx}].atSeconds must be a non-negative finite number`);
    }
    if (kf.step !== undefined && !definition.guide.steps.some((s) => s.id === kf.step)) {
      throw new RangeError(`recordPath() keyframe[${idx}] references unknown guide step "${kf.step}"`);
    }
    return { kf, idx };
  });
  sorted.sort((a, b) => (a.kf.atSeconds !== b.kf.atSeconds ? a.kf.atSeconds - b.kf.atSeconds : a.idx - b.idx));
  const ordered = sorted.map((entry) => entry.kf);

  const lastAt = ordered.length > 0 ? ordered[ordered.length - 1]!.atSeconds : 0;
  const durationSeconds =
    options.durationSeconds !== undefined
      ? options.durationSeconds
      : Math.max(clock.durationSeconds, ordered.length > 0 ? lastAt + 1 : 0);
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new RangeError("recordPath() durationSeconds must be a positive finite number");
  }

  const guideLayout = layoutInteractiveGuide(definition.guide, clock.durationSeconds, fps);
  const stepsById = new Map(definition.guide.steps.map((s) => [s.id, s]));
  const baseRuntime = lowerInteractiveRuntime(definition, {
    ...(options.sceneRenderer ? { sceneRenderer: options.sceneRenderer } : {}),
    ...(options.sceneStyle !== undefined ? { sceneStyle: options.sceneStyle } : {}),
  });

  const resolvedStateMachine = options.stateMachine ?? definition.stateMachine;
  const resolvedStateKey = options.stateKey ?? definition.stateKey ?? "stateMachine";
  const stateEvents: StateMachineEvent[] = resolvedStateMachine
    ? ordered.map((kf) => ({
        atSeconds: kf.atSeconds,
        ...(kf.trigger !== undefined ? { trigger: kf.trigger } : {}),
        ...(kf.data ? { inputs: kf.data as Record<string, unknown> } : {}),
      }))
    : [];

  const media: VideoDefinition<TData> = {
    kind: "media",
    media: "video",
    fallbackFormat: "mp4",
    medium: "html",
    animated: true,
    ...(definition.mediaCapabilities?.version === 0
      ? { mediaCapabilities: definition.mediaCapabilities }
      : { mediaCapabilities: { version: 0 as const, names: ["director", "track"] } }),
    [Symbol.for("superimg.stdlib-capability-source")]: definition,
    config: {
      width: size.width,
      height: size.height,
      fps,
      duration: `${durationSeconds}s`,
      temporal: "once",
    },
    ...(definition.sample !== undefined ? { sample: definition.sample } : {}),
    render(ctx) {
      const t =
        typeof ctx.timeline.seconds === "number"
          ? ctx.timeline.seconds
          : ctx.timeline.frame / fps;
      const baseData: Record<string, unknown> = {
        ...((definition.inputs?.defaults() ?? {}) as Record<string, unknown>),
        ...((definition.sample ?? {}) as Record<string, unknown>),
        ...((ctx.data ?? {}) as Record<string, unknown>),
      };
      let mergedData: Record<string, unknown> = { ...baseData };
      let mergedScene: SceneRuntimeInput = {};

      for (const kf of ordered) {
        if (kf.atSeconds > t + 1e-6) break;
        if (kf.step) {
          const stepDef = stepsById.get(kf.step);
          if (stepDef?.data && typeof stepDef.data === "object") {
            mergedData = { ...mergedData, ...(stepDef.data as Record<string, unknown>) };
          }
          if (stepDef?.scene) {
            mergedScene = mergeSceneInput(mergedScene, stepDef.scene);
          }
        }
        if (kf.data && typeof kf.data === "object") {
          mergedData = { ...mergedData, ...(kf.data as Record<string, unknown>) };
        }
        if (kf.scene) {
          mergedScene = mergeSceneInput(mergedScene, kf.scene);
        }
      }

      if (resolvedStateMachine) {
        const evalResult = evaluateStateMachine(
          resolvedStateMachine,
          stateEvents,
          t,
          baseData,
        );
        mergedData = {
          ...mergedData,
          ...evalResult.values,
          [resolvedStateKey]: evalResult,
        };
      }

      const guideStepData = interactiveStepAtFrame(guideLayout, ctx.timeline.frame)?.data;
      const guideScene = interactiveSceneAtFrame(guideLayout, ctx.timeline.frame);
      const effectiveScene = mergeSceneInput(guideScene, mergedScene);
      const hasSceneOverrides =
        effectiveScene.state !== undefined ||
        (effectiveScene.operations !== undefined && effectiveScene.operations.length > 0) ||
        effectiveScene.camera !== undefined;

      // Fast portable path: when no semantic scene mutations or custom HTML
      // scene renderer are active, invoke `definition.render()` directly so
      // pure 7-primitive rigs stay 100% native-portable for browser-free MP4/PNG export.
      if (!options.sceneRenderer && !hasSceneOverrides) {
        const directData =
          guideStepData && typeof guideStepData === "object"
            ? {
                ...mergedData,
                ...(guideStepData as Record<string, unknown>),
                ...ordered
                  .filter((kf) => kf.atSeconds <= t + 1e-6)
                  .reduce<Record<string, unknown>>((acc, kf) => {
                    if (kf.step) {
                      const s = stepsById.get(kf.step);
                      if (s?.data && typeof s.data === "object") Object.assign(acc, s.data);
                    }
                    if (kf.data && typeof kf.data === "object") Object.assign(acc, kf.data);
                    return acc;
                  }, {}),
                ...(resolvedStateMachine
                  ? {
                      ...((mergedData[resolvedStateKey] as { values?: Record<string, unknown> } | undefined)?.values ?? {}),
                      [resolvedStateKey]: mergedData[resolvedStateKey],
                    }
                  : {}),
              }
            : mergedData;
        const scene = createInteractiveSceneAuthoring(ctx.sceneId, {});
        const direct = definition.render({
          ...ctx,
          data: directData as TData,
          scene,
        });
        if (isMediaElement(direct) && scene.snapshot().nodes.length === 0) {
          return direct;
        }
      }

      baseRuntime.setInteractiveScene(mergedScene);
      try {
        return baseRuntime.render({
          ...ctx,
          data: mergedData as TData,
        });
      } finally {
        baseRuntime.setInteractiveScene({});
      }
    },
  };
  return media;
}

/** @internal One complete immutable request, never exposed as authored data. */
export interface InteractiveEvaluationInput<TData> {
  readonly hostData: TData;
  readonly guideOverrides?: Partial<TData>;
  readonly scene: SceneRuntimeInput;
  readonly size?: CanvasSize;
  readonly sceneStyle?: string | undefined;
}

/** @internal Controller-only data shape; whole input replaces atomically. */
export interface InteractiveControllerData<TData> {
  input: InteractiveEvaluationInput<TData>;
}

/** @internal Runtime adapter. Public lowering retains its original data contract. */
export function lowerInteractiveControllerDefinition<TData>(
  definition: InteractiveDefinition<TData>,
  options: LowerInteractiveOptions,
  initial: InteractiveEvaluationInput<TData>,
  onAccepted: (input: InteractiveEvaluationInput<TData>) => void,
): InteractiveRuntimeTemplate<InteractiveControllerData<TData>> {
  let evaluatedInput = initial;
  const runtime = lowerInteractiveRuntime(definition, options, (value) => {
    evaluatedInput = (value as unknown as InteractiveControllerData<TData>).input;
    return evaluatedInput;
  });
  return {
    ...runtime,
    sample: { input: initial },
    // Captured synchronously with evaluation, carried only on private frames.
    // A later request cannot change which input acceptance commits.
    captureFrameAcceptance() {
      const input = evaluatedInput;
      return () => onAccepted(input);
    },
  } as unknown as InteractiveRuntimeTemplate<InteractiveControllerData<TData>>;
}

function lowerInteractiveRuntime<TData>(
  definition: InteractiveDefinition<TData>,
  options: LowerInteractiveOptions,
  readInput?: (data: TData) => InteractiveEvaluationInput<TData>,
): InteractiveRuntimeTemplate<TData> {
  assertInteractiveDefinition<TData>(definition);
  const clock = resolveInteractiveClock(definition.guide);
  const size = resolveInteractiveSize(definition.size);
  const layout = layoutInteractiveGuide(
    definition.guide,
    clock.durationSeconds,
    clock.fps,
  );
  let hostScene: SceneRuntimeInput = {};
  let latestSnapshot = createInteractiveSceneAuthoring().snapshot();
  let latestSceneId = "scene";
  const listeners = new Set<(snapshot: SceneSnapshot) => void>();
  const mediaCapabilities = definition.mediaCapabilities;
  return {
    kind: "media",
    media: "video",
    fallbackFormat: "mp4",
    medium: "html",
    animated: true,
    ...(mediaCapabilities?.version === 0 ? { mediaCapabilities } : {}),
    // Retain the authored callback for core's unstamped capability fallback.
    // Enumerable symbol metadata survives Player clones and render wrappers,
    // without importing the compiler/detector into the pure authoring graph.
    [Symbol.for("superimg.stdlib-capability-source")]: definition,
    config: {
      width: size.width,
      height: size.height,
      fps: clock.fps,
      duration: `${clock.durationSeconds}s`,
      temporal: "once",
    },
    ...(definition.sample !== undefined ? { sample: definition.sample } : {}),
    render(ctx) {
      const input = readInput?.(ctx.data);
      if (input) ctx = { ...ctx, data: { ...input.hostData } };
      const stepData = interactiveStepAtFrame(layout, ctx.timeline.frame)?.data;
      if (stepData && typeof stepData === "object") ctx = { ...ctx, data: { ...ctx.data, ...stepData, ...(input?.guideOverrides ?? {}) } };
      const sceneStyle = input ? input.sceneStyle : options.sceneStyle;
      latestSceneId = ctx.sceneId;
      const guideScene = interactiveSceneAtFrame(layout, ctx.timeline.frame);
      const runtimeScene = mergeSceneInput(guideScene, input ? input.scene : hostScene);
      const scene = createInteractiveSceneAuthoring(ctx.sceneId, runtimeScene);
      const authoredTree = definition.render({ ...ctx, scene });
      const tree = resolveSceneTree(authoredTree, {
        runtime: sceneProjectionInput(scene),
      });
      const retargetScene = (
        node: import("@superimg/types").MediaElement,
      ): import("@superimg/types").MediaElement => {
        if (node.props["data-si-scene-id"] === undefined && !spatial.length) return node;
        const mapChildren = (children: readonly import("@superimg/types").MediaChild[]): readonly import("@superimg/types").MediaChild[] => {
          let changed: import("@superimg/types").MediaChild[] | undefined;
          for (let index = 0; index < children.length; index++) {
            const child = children[index];
            const next = Array.isArray(child) ? mapChildren(child) : isMediaElement(child) ? retargetScene(child) : child;
            if (!changed && next !== child) changed = children.slice(0, index);
            changed?.push(next);
          }
          return changed ?? children;
        };
        const children = mapChildren(node.children);
        const changesId = node.props["data-si-scene-id"] !== undefined && node.props["data-si-scene-id"] !== ctx.sceneId;
        if (!changesId && children === node.children) return node;
        return { ...node, props: changesId ? { ...node.props, "data-si-scene-id": ctx.sceneId } : node.props, children };
      };
      const spatial = collectSceneSnapshots(tree);
      for (const packet of spatial) {
        const instances = new Map<string, (typeof packet.instances)[number]>();
        for (const instance of packet.instances) if (!instances.has(instance.id)) instances.set(instance.id, instance);
        for (const node of packet.nodes)
          scene.register({
            id: node.id,
            kind: node.kind,
            ...(node.role ? { role: node.role } : {}),
            ...(node.label ? { label: node.label } : {}),
            parent: node.parentId,
            space: node.space,
            actions: node.actions,
            tags: node.tags,
            initial: { visible: node.visible, opacity: node.opacity },
            metadata: {
              ...node.metadata,
              ...(instances.get(node.id)
                ? {
                    visual: JSON.parse(
                      JSON.stringify(
                        instances.get(node.id),
                      ),
                    ),
                  }
                : {}),
            },
          });
      }
      const registered = new Set(scene.snapshot().nodes.map(node => node.id));
      const registerOrdinary = (
        node: import("@superimg/types").MediaElement,
      ) => {
        if (node.props.semantic) {
          const semantic = node.props.semantic;
          const id = node.props["data-si-node"];
          if (typeof id === "string" && !registered.has(id)) { scene.register({ ...semantic, id }); registered.add(id); }
        }
        // Structured code hits are emitted as descendants only during lowering.
        // Register them before lowering so accepted semantic state authorizes them.
        if (node.type === "Code" && Array.isArray(node.props.hitRegions)) {
          for (const value of node.props.hitRegions) {
            if (!value || typeof value !== "object") continue;
            const hit = value as { nodeId?: unknown; actions?: unknown; x?: unknown; y?: unknown; width?: unknown; height?: unknown };
            if (typeof hit.nodeId !== "string" || registered.has(hit.nodeId) || !Array.isArray(hit.actions) || !hit.actions.every(action => typeof action === "string")) continue;
            const localHit = [hit.x, hit.y, hit.width, hit.height].every(v => typeof v === "number" && Number.isFinite(v))
              ? { hit: { kind: "rect" as const, x: hit.x as number, y: hit.y as number, width: hit.width as number, height: hit.height as number } } : {};
            scene.register({ id: hit.nodeId, kind: "code-hit", actions: hit.actions, ...localHit });
            registered.add(hit.nodeId);
          }
        }
        // Native Scene artwork may already contain a typed SVG hit target.
        const id = node.props["data-si-node"];
        const actions = node.props["data-si-actions"];
        if (typeof id === "string" && typeof actions === "string" && !registered.has(id)) {
          const { x, y, width, height } = node.props;
          const localHit = node.type === "rect" && [x, y, width, height].every(v => typeof v === "number" && Number.isFinite(v))
            ? { hit: { kind: "rect" as const, x: x as number, y: y as number, width: width as number, height: height as number } } : {};
          scene.register({ id, kind: "hit", actions: actions.trim().split(/\s+/).filter(Boolean), ...localHit });
          registered.add(id);
        }
        const walk = (child: import("@superimg/types").MediaChild): void => {
          if (Array.isArray(child)) child.forEach(walk);
          else if (isMediaElement(child)) registerOrdinary(child);
        };
        node.children.forEach(walk);
      };
      registerOrdinary(tree);
      latestSnapshot = {
        ...scene.snapshot(),
        ...(spatial.length ? { spatial } : {}),
      };
      for (const listener of listeners) listener(latestSnapshot);
      // Listeners can observe/mutate the public snapshot before projection.
      const spatialIds = new Set(spatial.flatMap(packet => packet.nodes.map(node => node.id)));
      const projectionSnapshot = { ...latestSnapshot, nodes: latestSnapshot.nodes.filter(node => !spatialIds.has(node.id)) };
      // lower() uses an explicitly sized root as its typography canvas. A new
      // fill wrapper would otherwise change that existing authoring behavior.
      const ownsDifferentCanvas =
        (typeof tree.props.width === "number" &&
          tree.props.width !== ctx.width) ||
        (typeof tree.props.height === "number" &&
          tree.props.height !== ctx.height);
      const projectedTree =
        options.sceneRenderer || ownsDifferentCanvas
          ? null
          : projectInteractiveSceneTree(tree, projectionSnapshot);
      if (projectedTree) {
        return Frame(
          { width: "fill", height: "fill" },
          h(
            "div",
            {
              "data-si-scene-id": ctx.sceneId,
              style: "position:relative;width:100%;height:100%",
            },
            retargetScene(projectedTree),
          ),
        );
      }
      const html = lower(retargetScene(tree), {
        medium: "html",
        width: ctx.width,
        height: ctx.height,
      });
      const projected = options.sceneRenderer
        ? options.sceneRenderer.render({
            html,
            scene: latestSnapshot,
            medium: "html",
            ...(sceneStyle !== undefined
              ? { style: sceneStyle }
              : {}),
          })
        : projectInteractiveSceneHtml(html, projectionSnapshot);
      return Html({
        width: "fill",
        height: "fill",
        html: `<div data-si-scene-id="${escapeAttribute(ctx.sceneId)}" style="position:relative;width:100%;height:100%">${projected}</div>`,
      });
    },
    setInteractiveScene(value) {
      hostScene = value;
    },
    getInteractiveSnapshot() {
      return latestSnapshot;
    },
    subscribeInteractiveScene(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    attachActions(container, getFrame, listener) {
      return attachInteractiveActions(
        container,
        () => latestSceneId,
        getFrame,
        listener,
      );
    },
  };
}

/** Install the semantic action bridge after a host has mounted this runtime's iframe. */
export function attachInteractiveActions(
  container: HTMLElement,
  getSceneId: string | (() => string),
  getFrame: () => number,
  listener: (event: {
    readonly action: string;
    readonly trigger?: SceneActionEvent["trigger"];
    readonly progress?: number;
    readonly nodeId: string;
    readonly frame: number;
  }) => void,
): () => void {
  const iframe = interactiveFrame(container);
  if (!(iframe instanceof HTMLIFrameElement)) return () => undefined;
  iframe.style.pointerEvents = "auto";
  const documentRoot = iframe.contentDocument;
  if (!documentRoot) return () => undefined;
  ensureInteractiveActionPolicy(documentRoot);
  return delegateSceneActions(documentRoot, () => ({
    sceneId: typeof getSceneId === "function" ? getSceneId() : getSceneId,
    frame: getFrame(),
  }), listener);
}

const actionPolicies = new WeakMap<Document, HTMLStyleElement>();

/** @internal A maintained rule enables new/replaced targets without frame scans. */
export function ensureInteractiveActionPolicy(documentRoot: Document): void {
  const current = actionPolicies.get(documentRoot);
  if (current?.isConnected || !documentRoot.head) return;
  const style = documentRoot.createElement("style");
  style.setAttribute("data-superimg-action-policy", "1");
  // Explicit semantic actions own pointer eligibility. Scene visibility and
  // accepted presentation identity still guard dispatch in the controller.
  style.textContent = "[data-si-actions]{pointer-events:auto!important}";
  documentRoot.head.appendChild(style);
  actionPolicies.set(documentRoot, style);
}

/** @internal Candidate loads may leave hidden iframes beside the committed surface. */
export function interactiveFrame(container: Element): HTMLIFrameElement | null {
  for (const iframe of container.querySelectorAll("iframe")) {
    const stage = iframe.closest<HTMLElement>("[data-superimg-player-stage]");
    if (stage?.style.visibility !== "hidden") return iframe;
  }
  return null;
}

function escapeAttribute(value: string): string {
  return value.replace(
    /[&"<>]/g,
    (char) =>
      ({ "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" })[char]!,
  );
}

function mergeSceneInput(
  guide: SceneRuntimeInput | undefined,
  host: SceneRuntimeInput,
): SceneRuntimeInput {
  return {
    ...(host.state !== undefined
      ? { state: host.state }
      : guide?.state !== undefined
        ? { state: guide.state }
        : {}),
    ...(guide?.operations?.length || host.operations?.length
      ? {
          operations: [
            ...(guide?.operations ?? []),
            ...(host.operations ?? []),
          ],
        }
      : {}),
    ...(guide?.camera || host.camera
      ? { camera: { ...(guide?.camera ?? {}), ...(host.camera ?? {}) } }
      : {}),
  };
}

export function isInteractiveDefinition<TData = unknown>(
  value: unknown,
): value is InteractiveDefinition<TData> {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<InteractiveDefinition<unknown>>;
  return (
    candidate.kind === "interactive" &&
    typeof candidate.render === "function" &&
    !!candidate.guide &&
    typeof candidate.guide === "object"
  );
}

export function assertInteractiveDefinition<TData = unknown>(
  value: unknown,
): asserts value is InteractiveDefinition<TData> {
  if (!isInteractiveDefinition<TData>(value)) {
    throw new TypeError("Expected a definition created by defineInteractive()");
  }
}

/** One mapped event entry returned by a `keyframesFromEvents()` mapper. */
export interface MappedEventKeyframe<
  TData extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly atSeconds: number;
  readonly trigger?: string;
  readonly data?: Partial<TData>;
  readonly step?: string;
}

/**
 * Project an arbitrary timestamped event log (for example an Othermorrow Canon
 * trace) into sorted `InteractivePathKeyframe[]` for `recordPath()`.
 */
export function keyframesFromEvents<
  TEvent,
  TData extends Record<string, unknown> = Record<string, unknown>,
>(
  events: readonly TEvent[],
  mapEvent: (
    event: TEvent,
    index: number,
  ) => MappedEventKeyframe<TData> | null | undefined,
): InteractivePathKeyframe<TData>[] {
  const mapped: { kf: InteractivePathKeyframe<TData>; idx: number }[] = [];
  for (let idx = 0; idx < events.length; idx++) {
    const raw = mapEvent(events[idx]!, idx);
    if (raw === null || raw === undefined) continue;
    if (
      typeof raw.atSeconds !== "number" ||
      !Number.isFinite(raw.atSeconds) ||
      raw.atSeconds < 0
    ) {
      throw new RangeError(
        `keyframesFromEvents() mapped event[${idx}].atSeconds must be a non-negative finite number`,
      );
    }
    const atSeconds = raw.atSeconds === 0 ? 0 : raw.atSeconds;
    const kf: InteractivePathKeyframe<TData> = {
      atSeconds,
      ...(raw.trigger !== undefined ? { trigger: raw.trigger } : {}),
      ...(raw.data !== undefined ? { data: raw.data } : {}),
      ...(raw.step !== undefined ? { step: raw.step } : {}),
    };
    mapped.push({ kf, idx });
  }
  mapped.sort((a, b) =>
    a.kf.atSeconds !== b.kf.atSeconds ? a.kf.atSeconds - b.kf.atSeconds : a.idx - b.idx,
  );
  return mapped.map((entry) => entry.kf);
}

function assertInteractiveInput<TData>(
  input: DefineInteractiveInput<TData>,
): void {
  if (!input || typeof input !== "object") {
    throw new TypeError("defineInteractive() requires an options object");
  }
  if (input.guide !== undefined && (!input.guide || typeof input.guide !== "object")) {
    throw new TypeError("defineInteractive() guide must be an object when provided");
  }
  if (typeof input.render !== "function") {
    throw new TypeError("defineInteractive() requires render(ctx)");
  }
  if ("entries" in input) {
    throw new TypeError(
      "Interactive media is singular; collection entries are not supported",
    );
  }
  if (input.size !== undefined) {
    assertInteractiveSize(input.size);
  }
}

function assertInteractiveSize(size: CanvasSize): void {
  if (!size || typeof size !== "object") {
    throw new TypeError("defineInteractive() size must be { width, height }");
  }
  const { width, height } = size;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new RangeError(
      "defineInteractive() size width/height must be positive integers",
    );
  }
}
