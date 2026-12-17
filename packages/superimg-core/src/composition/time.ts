import {
  Frame,
  Html,
  isMediaElement,
  PRIMITIVE_TYPES,
  type MediaChild,
  resolveSceneTree,
  collectSceneSnapshots,
  placeSceneSnapshot,
  multiplySceneMatrices,
} from "@superimg/stdlib/tree";
import type {
  AudioValue,
  CompositionFit,
  JsonObject,
  MediaDefinition,
  RenderContext,
  RenderOutput,
  Program,
  CompositionEntryData,
  InteractiveCompositionRuntime,
  SceneMatrix,
  SpatialSceneSnapshot,
} from "@superimg/types";
import { createDirector } from "@superimg/stdlib/director";
import { createTrack } from "@superimg/stdlib/track";
import { bindStdTiming } from "../shared/bind-std-timing.js";
import { createFrameTime, createTimeline } from "../shared/create-timeline.js";
import { attachIrSink, getIrSink } from "../ir/sink-symbol.js";
import { lowerRenderOutput } from "../rendering/lower-output.js";
import {
  compositionSchedule,
  planComposition,
  type CompositionProjectionOptions,
  type PlannedLeaf,
} from "./plan.js";
import { liftCompositionAudio } from "./audio.js";
import { scopedCompositionData, snapshotJsonObject } from "./scoped-data.js";
import { preparedChildResourcesFor } from "./resources.js";
import {
  compositionAssetNamespace,
  portableChildResourcesFor,
} from "./resources.js";
import { liftCompositionFonts } from "./fonts.js";
import { parseDuration } from "../shared/utils.js";
import { uniqueNativeModuleSets } from "./native-modules.js";
import { applyEasing, renderSvgWithTransition, renderWithTransition } from "./transitions.js";
import { placedFrameObserver } from "./leaf-observation.js";

export type TimeOptions = CompositionProjectionOptions & {
  /** Opt in to qualified occurrence metadata for browser inspection. */
  readonly inspection?: boolean;
  /** Optional composition-wide audio bed or clips (supports `atScene` targeting occurrence paths). */
  readonly audio?: AudioValue;
};

const interactiveRuntimes = new WeakMap<
  object,
  readonly { path: string; runtime: InteractiveCompositionRuntime }[]
>();
const interactiveRuntimesKey = Symbol.for(
  "superimg.interactive-composition-runtimes",
);
const inspectionKey = Symbol.for("superimg.composition-inspection");

// Live child renderers resolve their local scene before composition sees it.
// Qualify only portable occurrence identities; DOM actions still route through
// the child's local identities and the enclosing occurrence binding.
function occurrencePacket(
  packet: SpatialSceneSnapshot,
  leaf: PlannedLeaf,
): SpatialSceneSnapshot {
  if (!leaf.interactiveRuntime) return packet;
  const id = (value: string) => `${leaf.path}/${value}`;
  const qualifyTarget = (target: import("@superimg/types").CameraTarget): import("@superimg/types").CameraTarget =>
    typeof target === "string" ? id(target) : target;
  const qualifyFit = (
    fit: SpatialSceneSnapshot["camera"]["fit"],
  ): SpatialSceneSnapshot["camera"]["fit"] => {
    if (!fit) return null;
    if ("target" in fit && fit.target !== undefined) {
      return { ...fit, target: qualifyTarget(fit.target) };
    }
    if ("targets" in fit && fit.targets !== undefined) {
      return { ...fit, targets: fit.targets.map(qualifyTarget) };
    }
    return fit;
  };
  const camera = (value: SpatialSceneSnapshot["camera"]): SpatialSceneSnapshot["camera"] => ({
    ...value,
    fit: qualifyFit(value.fit),
    follow: value.follow
      ? { ...value.follow, target: id(value.follow.target) }
      : null,
  });
  return {
    ...packet,
    sceneId: id(packet.sceneId),
    rootIds: packet.rootIds.map(id),
    nodes: packet.nodes.map((node) => ({
      ...node,
      id: id(node.id),
      parentId: node.parentId === null ? null : id(node.parentId),
      childIds: node.childIds.map(id),
    })),
    camera: camera(packet.camera),
    states: Object.fromEntries(
      Object.entries(packet.states).map(([key, state]) => [
        key,
        {
          ...state,
          operations: state.operations.map((operation) => ({
            ...operation,
            target: id(operation.target),
          })),
          ...(state.camera
            ? {
                camera: {
                  ...state.camera,
                  ...(state.camera.fit !== undefined
                    ? { fit: qualifyFit(state.camera.fit) }
                    : {}),
                  ...(state.camera.follow
                    ? {
                        follow: {
                          ...state.camera.follow,
                          target: id(state.camera.follow.target),
                        },
                      }
                    : {}),
                },
              }
            : {}),
        },
      ]),
    ),
    instances: packet.instances.map((instance) => ({
      ...instance,
      id: id(instance.id),
      attachment: instance.attachment
        ? { ...instance.attachment, instance: id(instance.attachment.instance) }
        : null,
    })),
    parts: packet.parts.map((part) => ({
      ...part,
      id: id(part.id),
      instanceId: id(part.instanceId),
    })),
  };
}

/** Internal host hook for bindings created by `time()`. */
export function interactiveCompositionRuntimes(
  media: object,
): readonly { path: string; runtime: InteractiveCompositionRuntime }[] {
  const render = (media as { render?: unknown }).render;
  const stamped =
    typeof render === "function"
      ? (
          render as unknown as Record<
            symbol,
            readonly { path: string; runtime: InteractiveCompositionRuntime }[]
          >
        )[interactiveRuntimesKey]
      : undefined;
  return interactiveRuntimes.get(media) ?? stamped ?? [];
}

function orientation(width: number, height: number) {
  const aspectRatio = width / height;
  return {
    aspectRatio,
    isPortrait: aspectRatio < 1,
    isLandscape: aspectRatio > 1,
    isSquare: aspectRatio === 1,
  };
}

function fitMarkup(markup: string, leaf: PlannedLeaf, output: Canvas): string {
  let result = markup;
  for (const { rect, source, scale, fit } of placementSteps(leaf, output, true)) {
    if (fit !== "reflow") {
      const left = (rect.width - source.width * scale) / 2;
      const top = (rect.height - source.height * scale) / 2;
      result = `<div style="position:absolute;left:${left}px;top:${top}px;width:${source.width}px;height:${source.height}px;transform:scale(${scale});transform-origin:top left">${result}</div>`;
    }
    result = `<div style="position:absolute;left:${rect.x}px;top:${rect.y}px;width:${rect.width}px;height:${rect.height}px;overflow:hidden">${result}</div>`;
  }
  return result;
}

function liftPresentationCss(
  leaves: readonly PlannedLeaf[],
): Pick<
  NonNullable<MediaDefinition["config"]>,
  "inlineCss" | "stylesheets" | "tailwind"
> {
  // Child render output shares one browser document. CSS is therefore lifted
  // verbatim to the projection root; occurrence-specific selector rewriting is
  // intentionally outside this retained structural projection.
  const inlineCss: string[] = [];
  const stylesheets = new Set<string>();
  let tailwind: NonNullable<MediaDefinition["config"]>["tailwind"] | undefined;
  for (const leaf of leaves) {
    const config = leaf.content.config;
    inlineCss.push(...(config?.inlineCss ?? []));
    for (const stylesheet of config?.stylesheets ?? [])
      stylesheets.add(stylesheet);
    if (config?.tailwind !== undefined) {
      if (
        tailwind !== undefined &&
        JSON.stringify(tailwind) !== JSON.stringify(config.tailwind)
      ) {
        throw new TypeError(
          `composition: ${leaf.path}: child Tailwind config conflicts with another selected child`,
        );
      }
      tailwind = config.tailwind;
    }
  }
  return {
    ...(inlineCss.length > 0 ? { inlineCss } : {}),
    ...(stylesheets.size > 0 ? { stylesheets: [...stylesheets] } : {}),
    ...(tailwind !== undefined ? { tailwind } : {}),
  };
}

function childCanvas(
  leaf: {
    width: number;
    height: number;
    fit?: CompositionFit;
    placement?: { rect: { width: number; height: number } };
    placementChain?: readonly { rect: { width: number; height: number } }[];
  },
  output: { width: number; height: number },
): { width: number; height: number } {
  if (leaf.fit !== "reflow") return { width: leaf.width, height: leaf.height };
  const chain = leaf.placementChain ?? (leaf.placement ? [leaf.placement] : []);
  const target = chain.at(-1)?.rect ?? output;
  return { width: target.width, height: target.height };
}

/** Keep the authored Program canvas intact while fitting it into a delivery canvas. */
function fitDestination(
  markup: string,
  authored: { width: number; height: number },
  destination: { width: number; height: number },
): string {
  const scale = Math.min(
    destination.width / authored.width,
    destination.height / authored.height,
  );
  const left = (destination.width - authored.width * scale) / 2;
  const top = (destination.height - authored.height * scale) / 2;
  return `<div style="position:relative;width:${destination.width}px;height:${destination.height}px;overflow:hidden"><div style="position:absolute;left:${left}px;top:${top}px;width:${authored.width}px;height:${authored.height}px;transform:scale(${scale});transform-origin:top left">${markup}</div></div>`;
}

/**
 * Choose a deterministic video clock for a retained Program.
 * The returned definition retains both the authored Program and exact integer schedule.
 */
export function time<
  TEntry extends CompositionEntryData = CompositionEntryData,
>(
  program: Program,
  options: TimeOptions,
): MediaDefinition<TEntry, "video", RenderContext<TEntry>> {
  const plan = planComposition(program, options);
  const schedule = compositionSchedule(plan);
  const audio = liftCompositionAudio(plan, options.audio);
  const fonts = liftCompositionFonts(plan.leaves);
  const nativeModuleSets = uniqueNativeModuleSets(plan.leaves.flatMap(leaf => leaf.content.config?.nativeModuleSets ?? []));
  const presentationCss = liftPresentationCss(plan.leaves);
  const assets = Object.fromEntries(
    plan.leaves.flatMap((leaf) =>
      Object.entries(leaf.content.config?.assets ?? {}).map(
        ([name, declaration]) => [
          compositionAssetNamespace(leaf.path, name),
          declaration,
        ],
      ),
    ),
  );
  const onlyLeaf = plan.leaves.length === 1 ? plan.leaves[0] : undefined;
  // Only an unplaced, standalone SVG is itself a complete SVG document.
  const medium =
    onlyLeaf !== undefined &&
    onlyLeaf.content.medium === "svg" &&
    onlyLeaf.fit === undefined &&
    onlyLeaf.placement === undefined
      ? "svg"
      : "html";

  const definition = Object.freeze({
    kind: "media",
    media: "video",
    fallbackFormat: "mp4",
    medium,
    animated: true,
    config: Object.freeze({
      width: options.size.width,
      height: options.size.height,
      fps: options.fps,
      duration: plan.totalFrames / options.fps,
      temporal: "once" as const,
      ...(Object.keys(assets).length > 0 ? { assets } : {}),
      ...(audio !== undefined ? { audio } : {}),
      ...(fonts.length > 0 ? { fonts } : {}),
      ...(nativeModuleSets.length > 0 ? { nativeModuleSets } : {}),
      ...presentationCss,
    }),
    composition: Object.freeze({
      schemaVersion: 0 as const,
      program,
      outputSize: Object.freeze({ ...options.size }),
      schedule,
    }),
    render(ctx: RenderContext<TEntry>): RenderOutput {
      const entryData = scopedCompositionData(
        ctx.data,
        plan.leaves.map((leaf) => leaf.path),
      );
      const globalFrame = Math.max(
        0,
        Math.min(Math.floor(ctx.globalFrame), plan.totalFrames - 1),
      );
      const activeLeaves = plan.leaves.filter(
        (leaf) => globalFrame >= leaf.startFrame && globalFrame < leaf.endFrame,
      );
      const rendered = activeLeaves.map((leaf) => {
        const outputFrame = Math.min(
          globalFrame - leaf.startFrame,
          (leaf.contentEndFrame ?? leaf.endFrame) - leaf.startFrame - 1,
        );
        const childFps = leaf.fps ?? options.fps;
        const duration = leaf.content.config?.duration;
        const sourceFrames =
          leaf.sourceTotalFrames ??
          (leaf.fps && duration !== undefined
            ? Math.max(
                1,
                Math.round(
                  parseDuration(duration, `${leaf.path}.duration`, childFps) *
                    childFps,
                ),
              )
            : leaf.totalFrames);
        const localFrame = Math.min(
          (leaf.trimInFrames ?? 0) + Math.floor((outputFrame * childFps) / options.fps),
          sourceFrames - 1,
        );
        const timeline = createTimeline(localFrame, childFps, sourceFrames);
        const canvas = childCanvas(leaf, options.size);
        const childOrientation = orientation(canvas.width, canvas.height);
        const outerSink = getIrSink(ctx);
        const localSink = outerSink
          ? {
              ...outerSink,
              sceneId: leaf.path,
              frame: globalFrame,
              sceneStartFrame: leaf.startFrame,
              totalFrames: leaf.totalFrames,
            }
          : undefined;
        const preparedResources = preparedChildResourcesFor(leaf.content);
        const resources =
          preparedResources ??
          portableChildResourcesFor(leaf.content, leaf.path);
        const asset = (name: string): string => {
          if (
            leaf.content.config?.assets &&
            Object.hasOwn(leaf.content.config.assets, name)
          ) {
            // The runtime freezes root declarations to owned data URLs before
            // rendering. Prefer that binding, including for a prepared child;
            // otherwise a local file URL could bypass the frozen bytes in a
            // browser frame. A bare render still falls back to the prepared
            // provider URL or the portable authored declaration.
            const rootKey = compositionAssetNamespace(leaf.path, name);
            const rootUrl = ctx.asset(rootKey);
            return rootUrl === rootKey ? resources.urls[name]! : rootUrl;
          }
          throw new TypeError(
            `composition: ${leaf.path}: asset "${name}" is not declared in child config.assets`,
          );
        };
        const localContext: RenderContext<JsonObject> = {
          ...ctx,
          globalFrame,
          globalTimeSeconds: globalFrame / options.fps,
          totalFrames: plan.totalFrames,
          totalDurationSeconds: plan.totalFrames / options.fps,
          sceneIndex: plan.leaves.indexOf(leaf),
          sceneId: leaf.path,
          fps: childFps,
          width: canvas.width,
          height: canvas.height,
          ...childOrientation,
          cssViewport: {
            width: canvas.width,
            height: canvas.height,
            devicePixelRatio: 1,
          },
          time: createFrameTime(localFrame, childFps, sourceFrames, leaf.content.config?.temporal === "loop"),
          timeline,
          director: (phases, directorOptions) =>
            createDirector(
              {
                timeline,
                fps: childFps,
                ...(localSink ? { instrument: localSink } : {}),
              },
              phases,
              directorOptions,
            ),
          track: (source) => createTrack(timeline, source, localSink),
          std: bindStdTiming(
            ctx.std,
            {
              fps: childFps,
              frame: localFrame,
              totalFrames: sourceFrames,
              progress: timeline.progress,
              timeSeconds: timeline.seconds,
              durationSeconds: timeline.durationSeconds,
            },
            ctx.std.scale ?? 1,
            localSink,
          ),
          data: snapshotJsonObject(
            {
              ...(leaf.content.sample &&
              typeof leaf.content.sample === "object" &&
              !Array.isArray(leaf.content.sample)
                ? leaf.content.sample
                : {}),
              ...(leaf.data ?? {}),
              ...(entryData[leaf.path] ?? {}),
            },
            `${leaf.path}.data`,
          ) as JsonObject,
          assets: resources?.assets ?? {},
          asset,
        };
        if (localSink) attachIrSink(localContext, localSink);
        return {
          leaf,
          output: resolveSceneTree(leaf.content.render(localContext as never), {
            prefix: leaf.path,
          }),
        };
      });
      const destination = { width: ctx.width, height: ctx.height };
      const atAuthoredSize =
        destination.width === options.size.width &&
        destination.height === options.size.height;
      const transitions = rendered.map(({ leaf }) => {
        const active = [];
        const enterFrames = leaf.enter?.durationFrames ?? 0;
        const exitFrames = leaf.exit?.durationFrames ?? 0;
        const local = globalFrame - leaf.startFrame;
        if (leaf.enter && local < enterFrames && enterFrames > 0) {
          active.push({ transition: leaf.enter, progress: local / enterFrames, phase: "enter" as const });
        }
        if (leaf.exit && exitFrames > 0) {
          const start = leaf.endFrame - exitFrames;
          if (globalFrame >= start) {
            active.push({ transition: leaf.exit, progress: (globalFrame - start) / exitFrames, phase: "exit" as const });
          }
        }
        return active;
      });
      const hasActiveTransition = transitions.some(active => active.length > 0);
      const observer = placedFrameObserver(ctx);
      if (observer) {
        const group = (program.op === "together" && program.size) || options.size;
        for (const { leaf, output } of rendered) {
          observer.leaf(leaf.path, output, childCanvas(leaf, options.size),
            packetPlacement(leaf, options.size, group, destination), hasActiveTransition);
        }
      }
      const complete = (output: RenderOutput) => {
        observer?.complete?.(output);
        return output;
      };
      if (
        atAuthoredSize &&
        !hasActiveTransition &&
        rendered.length === 1 &&
        (!rendered[0]!.leaf.fit ||
          (rendered[0]!.leaf.fit === "reflow" && !rendered[0]!.leaf.placement))
      ) {
        const { leaf, output } = rendered[0]!;
        if (!options.inspection) return complete(output);
        return complete({
          ...Html({
            width: "fill",
            height: "fill",
            html: occurrenceMarkup(
              lowerRenderOutput(
                output,
                leaf.content.medium,
                childCanvas(leaf, options.size),
              ),
              leaf.content.medium,
              leaf.path,
            ),
          }),
          sceneSnapshots: collectSceneSnapshots(output).map((packet) =>
            occurrencePacket(packet, leaf),
          ),
        });
      }
      const groupSize = program.op === "together" ? program.size : undefined;
      const contentSize = groupSize ?? options.size;
      const sceneSnapshots = rendered.flatMap(({ leaf, output }) =>
        collectSceneSnapshots(output).map((packet) =>
          placeSceneSnapshot(
            occurrencePacket(packet, leaf),
            packetPlacement(leaf, options.size, contentSize, destination),
            { x: 0, y: 0, ...destination },
          ),
        ),
      );

      // Keep ordinary fitted scenes as trees. Inspection, live DOM bindings,
      // raw documents and CSS transitions retain their markup wrappers.
      if (
        medium === "html" && !options.inspection &&
        transitions.every(active => active.every(({ transition }) => transition.type === "fade" || transition.type === "none")) &&
        rendered.every(({ leaf, output }) =>
          !leaf.interactiveRuntime && PRIMITIVE_TYPES.has(output.type) &&
          output.type !== "Html" && output.type !== "Plate")
      ) {
        const layers = rendered.map(({ leaf, output }, index) => {
          // Only the root exposes the placed packets. Keeping the original
          // child packets as well would report each scene twice.
          let layer = sceneSnapshots.length ? withoutPackets(output) : output;
          for (const { transition, progress, phase } of transitions[index]!) {
            if (transition.type !== "fade") continue;
            const t = Math.max(0, Math.min(progress, 1));
            const opacity = applyEasing(phase === "exit" ? 1 - t : t, transition.easing);
            layer = Frame({ ...childCanvas(leaf, options.size), opacity }, layer);
          }
          for (const step of placementSteps(leaf, options.size)) {
            layer = placedFrame(layer, step);
          }
          return layer;
        });
        let tree: RenderOutput = Frame({ ...contentSize, overflow: "hidden" }, ...layers);
        if (contentSize.width !== options.size.width || contentSize.height !== options.size.height)
          tree = placedFrame(tree, containStep(contentSize, options.size));
        if (!atAuthoredSize)
          tree = placedFrame(tree, containStep(options.size, destination));
        return complete(sceneSnapshots.length ? { ...tree, sceneSnapshots } : tree);
      }
      const markup = rendered
        .map(({ leaf, output }, index) => {
          const canvas = childCanvas(leaf, options.size);
          let lowered = lowerRenderOutput(output, leaf.content.medium, canvas);
          for (const { transition, progress, phase } of transitions[index]!) {
            lowered = leaf.content.medium === "svg"
              ? renderSvgWithTransition(lowered, transition, progress, phase, canvas.width, canvas.height)
              : renderWithTransition(lowered, transition, progress, phase);
          }
          return fitMarkup(
            options.inspection
              ? occurrenceMarkup(lowered, leaf.content.medium, leaf.path)
              : lowered,
            leaf,
            options.size,
          );
        })
        .join("");
      const groupMarkup = `<div style="position:relative;width:${contentSize.width}px;height:${contentSize.height}px;overflow:hidden">${markup}</div>`;
      const authoredMarkup =
        groupSize &&
        (groupSize.width !== options.size.width ||
          groupSize.height !== options.size.height)
          ? fitDestination(groupMarkup, groupSize, options.size)
          : groupMarkup;
      if (!atAuthoredSize && medium !== "html") {
        throw new TypeError(
          "composition: destination sizing for SVG children requires an authored edition",
        );
      }
      const result = Html({
        width: "fill",
        height: "fill",
        html: atAuthoredSize
          ? authoredMarkup
          : fitDestination(authoredMarkup, options.size, destination),
      });
      return complete({ ...result, sceneSnapshots });
    },
  });
  const runtimes = plan.leaves.flatMap((leaf) =>
    leaf.interactiveRuntime
      ? [{ path: leaf.path, runtime: leaf.interactiveRuntime }]
      : [],
  );
  if (runtimes.length) {
    const frozen = Object.freeze(runtimes);
    interactiveRuntimes.set(definition, frozen);
    // Render identity survives resolve() spread clones and separate browser/Node
    // build graphs, while the WeakMap remains the fast local lookup.
    Object.defineProperty(definition.render, interactiveRuntimesKey, {
      value: frozen,
    });
  }
  if (options.inspection)
    Object.defineProperty(definition.render, inspectionKey, { value: true });
  return definition;
}

function occurrenceMarkup(
  markup: string,
  medium: "html" | "svg",
  path: string,
): string {
  const escaped = path.replace(
    /[&"<>]/g,
    (character) =>
      ({ "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" })[character]!,
  );
  if (medium === "svg")
    return markup.replace(
      /<svg(?=[\s>])/i,
      `<svg data-si-occurrence="${escaped}"`,
    );
  return `<div data-si-occurrence="${escaped}" style="display:contents">${markup}</div>`;
}

type Canvas = { width: number; height: number };
type PlacementStep = {
  fit: CompositionFit;
  source: Canvas;
  rect: Canvas & { x: number; y: number };
  scale: number;
};

function withoutPackets(node: RenderOutput): RenderOutput {
  const { sceneSnapshot: _single, sceneSnapshots: _multiple, ...rest } = node;
  const strip = (child: MediaChild): MediaChild =>
    Array.isArray(child) ? child.map(strip) : isMediaElement(child) ? withoutPackets(child) : child;
  return { ...rest, children: node.children.map(strip) };
}

function placementStep(
  source: Canvas,
  rect: PlacementStep["rect"],
  fit: CompositionFit,
): PlacementStep {
  const scale = fit === "reflow" ? 1 :
    (fit === "contain" ? Math.min : Math.max)(rect.width / source.width, rect.height / source.height);
  return { source, rect, scale, fit };
}

function containStep(source: Canvas, target: Canvas): PlacementStep {
  return placementStep(source, { x: 0, y: 0, ...target }, "contain");
}

/** Clip in the parent's coordinates, then scale about the centered child canvas. */
function placedFrame(child: RenderOutput, { source, rect, scale }: PlacementStep): RenderOutput {
  const content = Frame({
    width: source.width, height: source.height,
    x: (rect.width - source.width) / 2,
    y: (rect.height - source.height) / 2,
    ...(scale === 1 ? {} : {
      motion: {
        scale, opacity: 1, phase: "steady" as const,
        style: `transform:scale(${scale})`,
      },
    }),
  }, child);
  return Frame({ ...rect, overflow: "hidden" }, content);
}

/** Inner to outer, shared by typed placement and spatial inspection. */
function placementSteps(
  leaf: PlannedLeaf,
  authored: Canvas,
  legacyMarkup = false,
): PlacementStep[] {
  const chain = leaf.placementChain ?? (leaf.placement ? [leaf.placement] : []);
  let source = childCanvas(leaf, authored);
  if (!chain.length) {
    if (!leaf.fit || leaf.fit === "reflow") return [];
    return [placementStep(source, { x: 0, y: 0, ...authored }, leaf.fit)];
  }
  const steps: PlacementStep[] = [];
  for (let i = chain.length - 1; i >= 0; i--) {
    const { rect, fit, groupSize } = chain[i]!;
    steps.push(placementStep(source, rect, fit));
    // A legacy CSS reflow wrapper becomes the immediate parent canvas.
    // Typed placement retains the whole group (including sibling layers).
    source = legacyMarkup && fit === "reflow"
      ? rect
      : groupSize ?? (i > 0 ? chain[i - 1]!.rect : authored);
  }
  return steps;
}

function packetPlacement(
  leaf: PlannedLeaf,
  authored: Canvas,
  group: Canvas,
  destination: Canvas,
): SceneMatrix {
  const steps = placementSteps(leaf, authored);
  if (group.width !== authored.width || group.height !== authored.height)
    steps.push(containStep(group, authored));
  steps.push(containStep(authored, destination));
  let matrix: SceneMatrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  for (const { source, rect, scale } of steps) {
    matrix = multiplySceneMatrices({
      a: scale, b: 0, c: 0, d: scale,
      e: rect.x + (rect.width - source.width * scale) / 2,
      f: rect.y + (rect.height - source.height * scale) / 2,
    }, matrix);
  }
  return matrix;
}
