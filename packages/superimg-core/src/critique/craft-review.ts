import { checkIntent, detectMotion, type EntityIntent } from "./intent.js";
import { renderTemplateFrame } from "../rendering/render-frame.js";
//! Value-first programmatic review, contact sheet, and multi-frame temporal
//! craft checking (`inspectMotion`, `renderContactSheet`, `checkCraft`).

import type {
  AnyTemplateModule,
  CanvasSize,
  DeterministicMediaValue,
  MediaLayout,
  MediaNode,
  MediaOriginRef,
  OutlinePart,
  Program,
} from "@superimg/types";
import { validateInputValues } from "@superimg/types";
import { readTimeSeconds, wordCount } from "@superimg/stdlib/timing";
import { lintStateMachine, type StateMachineDefinition } from "@superimg/stdlib/state-machine";
import { walkMediaTree, type TreeNodeSemantics } from "@superimg/stdlib/tree/walk";
import { time } from "../composition/time.js";
import { withPlacedLeafObserver, type LeafReview } from "../composition/leaf-observation.js";
import { checkPixelFrames, inspectPixelFrame, type PixelCheck, type PixelCheckReport, type PixelInspection } from "./pixel-review.js";
import { compareObservations } from "./trajectory-comparison.js";
import {
  buildContactSheetHtml,
  type ContactSheetOptions,
} from "../html/contact-sheet.js";
import {
  checkMediaLoopSeam,
  type CheckMediaLoopSeamOptions,
  type LoopSeamReport,
} from "../inspection/loop-seam.js";
import { createRenderContext } from "../rendering/create-render-context.js";
import {
  probeDirectorPhases,
  type NormalizedPhase,
} from "../rendering/probe-phases.js";
import { extractOutlineParts } from "../runtime/outline.js";
import { computeTotalFrames } from "../shared/frame-clock.js";
import { resolveAudioTimeline } from "../shared/audio-resolve.js";
import { getEdgeStdlib } from "../shared/stdlib-edge.js";
import { parseDuration } from "../shared/utils.js";
import {
  critiqueTemplate,
  type CritiqueCode,
  type CritiqueIssue,
  type CritiqueMetrics,
  type CritiqueOptions,
  type CritiqueReport,
} from "./motion-critique.js";

export type TemporalCraftCode =
  | "TEMPORAL_READING_TIME_SHORT"
  | "TEMPORAL_FOCAL_TELEPORT"
  | "TEMPORAL_DEAD_AIR"
  | "TEMPORAL_CLUTTER_SPIKE"
  | "TEMPORAL_EDGE_CLIP"
  | "TEMPORAL_UNINTENDED_OVERLAP"
  | "TEMPORAL_STROBE_VELOCITY"
  | "TEMPORAL_OVERLAY_LEAD_SHORT"
  | "TEMPORAL_POST_OVERLAY_HOLD_SHORT";

export type AudioCraftCode =
  | "AUDIO_CLIP_OVERFLOW"
  | "AUDIO_VOICE_OVERLAP"
  | "AUDIO_MISSING_DUCKING"
  | "AUDIO_DEAD_SILENCE"
  | "AUDIO_FOREGROUND_CROWDING"
  | "AUDIO_FOLEY_EARLY";

export type CraftFindingCode = CritiqueCode | TemporalCraftCode | AudioCraftCode | (string & {});

export interface CraftFinding {
  readonly severity: "info" | "warning" | "error";
  readonly code: CraftFindingCode;
  readonly message: string;
  readonly suggestion: string;
  readonly source: "motion" | "temporal" | "audio" | "plugin" | "pixels";
  readonly atSeconds?: number;
  readonly partId?: string;
  readonly entity?: string;
  readonly sourceRef?: string;
  readonly origin?: MediaOriginRef;
}

export interface AudioCraftMetrics {
  readonly clipCount: number;
  readonly voiceClipCount: number;
  readonly musicClipCount: number;
  readonly voiceOverlapCount: number;
  readonly longestSilenceSeconds: number;
  readonly duckingEnabled: boolean;
}

export interface EntityFrameSample {
  /** Qualified program leaf and explicit node identity for disambiguating repeated entities. */
  readonly occurrence?: string;
  readonly id?: string;
  readonly path?: string;
  readonly group?: string;
  readonly sourceRef?: string;
  readonly origin?: MediaOriginRef;
  readonly frame: number;
  readonly seconds: number;
  readonly partId?: string;
  readonly bounds: MediaLayout;
  readonly opacity: number;
  readonly scale: number;
  readonly rotate: number;
  readonly text?: string;
  readonly clipped: boolean;
  readonly tag: string;
}

export interface EntityTrajectory {
  readonly entity: string;
  readonly tag: string;
  readonly sourceRef?: string;
  readonly origin?: MediaOriginRef;
  readonly samples: readonly EntityFrameSample[];
  readonly maxVelocityPxPerSec: number;
  readonly clippedFrames: number;
  readonly minOpacity: number;
  readonly maxOpacity: number;
}

export interface TrajectoryInspectionOptions<D = Record<string, unknown>> {
  readonly revision?: string;
  readonly edition?: string;
  readonly data?: Partial<D>;
  readonly fps?: number;
  readonly size?: CanvasSize;
  readonly width?: number;
  readonly height?: number;
  readonly routes?: Readonly<Record<string, string>>;
  readonly times?: readonly number[];
  readonly sampleCount?: number;
}

export interface TrajectoryInspectionReport {
  readonly revision?: string;
  readonly edition?: string;
  readonly requestedTimes: readonly number[];
  /** Skipped sample requests. A render failure never counts as an observed empty frame. */
  readonly gaps?: readonly { readonly seconds: number; readonly reason: "out-of-range" | "render"; readonly message?: string }[];
  /** Includes successfully observed empty frames. Missing entries are never evidence of absence. */
  readonly observations: readonly {
    readonly seconds: number;
    readonly frame: number;
    readonly encodedSeconds: number;
    readonly inTransition?: boolean;
  }[];
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly durationSeconds: number;
  readonly sampleCount: number;
  readonly outline: readonly OutlinePart[];
  readonly trajectories: readonly EntityTrajectory[];
}

export type TrajectoryDiffChangeKind =
  | "added"
  | "removed"
  | "moved"
  | "resized"
  | "text-changed"
  | "visibility-changed"
  | "new-overlap"
  | "new-clip";

export interface TrajectoryDiffChange {
  readonly beforeSeconds: number;
  readonly afterSeconds: number;
  readonly beforeSample?: EntityFrameSample;
  readonly afterSample?: EntityFrameSample;
  readonly otherBeforeSample?: EntityFrameSample;
  readonly otherAfterSample?: EntityFrameSample;
  readonly kind: TrajectoryDiffChangeKind;
  readonly entity: string;
  readonly sourceRef?: string;
  readonly origin?: MediaOriginRef;
  readonly partId?: string;
  readonly atSeconds: number;
  readonly summary: string;
  readonly dx?: number;
  readonly dy?: number;
  readonly distancePx?: number;
  readonly beforeText?: string;
  readonly afterText?: string;
  readonly otherEntity?: string;
  readonly overlapArea?: number;
}

export interface TrajectoryDiffOptions<B = Record<string, unknown>, A = B> extends TrajectoryInspectionOptions<B & A> {
  readonly before?: TrajectoryInspectionOptions<B>;
  readonly after?: TrajectoryInspectionOptions<A>;
  /** Explicit corresponding source times for retimed material. Replaces the default shared schedule. */
  readonly timePairs?: readonly { readonly before: number; readonly after: number }[];
  /** Map after bounds into before pixels when the canvases differ. */
  readonly normalizeCanvas?: boolean;
  /** Minimum Euclidean movement in px to report a `moved` change (default 2). */
  readonly moveThresholdPx?: number;
  /** Minimum opacity delta to report a `visibility-changed` change (default 0.1). */
  readonly opacityThreshold?: number;
  /** Minimum overlap area in px² to report a `new-overlap` change (default 36). */
  readonly overlapAreaThreshold?: number;
}

export type TrajectoryDiffReport = (
  | { readonly status: "unchanged-at-samples" }
  | { readonly status: "changed" }
  | { readonly status: "incomplete" }
) & {
  /** Only the sampled facts listed here are compared. Excludes paint, audio and final pixels. */
  readonly scope: {
    readonly fields: readonly ["bounds", "opacity", "text", "overlap", "clipping"];
    readonly moveThresholdPx: number;
    readonly opacityThreshold: number;
    readonly overlapAreaThreshold: number;
    readonly normalizeCanvas: boolean;
  };
  readonly matched: readonly { readonly before: number; readonly after: number }[];
  readonly missing: readonly {
    readonly reason: "unobserved" | "ambiguous" | "canvas" | "clock" | "transition" | "schedule";
    readonly side?: "before" | "after";
    readonly seconds?: number;
    readonly entity?: string;
    readonly occurrence?: string;
  }[];
  readonly changes: readonly TrajectoryDiffChange[];
  readonly before: TrajectoryInspectionReport;
  readonly after: TrajectoryInspectionReport;
}

export interface SampledFrameSnapshot {
  readonly inTransition?: boolean;
  readonly seconds: number;
  readonly frame: number;
  readonly nodes: readonly TreeNodeSemantics[];
  readonly visibleText: string;
  readonly wordCount: number;
  readonly focalCentroid: Readonly<{ x: number; y: number }> | null;
  readonly visibleLeafCount: number;
  readonly structuralSignature: string;
}

export interface CraftCriticContext {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly durationSeconds: number;
  readonly outline: readonly OutlinePart[];
  readonly frames: readonly SampledFrameSnapshot[];
}

export type CraftCritic = (
  context: CraftCriticContext,
) => readonly Omit<CraftFinding, "source">[];

export interface InspectMotionOptions extends CritiqueOptions {
  readonly fps?: number;
  readonly size?: CanvasSize;
  readonly width?: number;
  readonly height?: number;
  readonly routes?: Readonly<Record<string, string>>;
}

export interface MotionInspectionReport {
  readonly outline: readonly OutlinePart[];
  readonly phases: readonly NormalizedPhase[] | null;
  readonly critique: CritiqueReport;
  readonly metrics: CritiqueMetrics;
}

export interface RenderContactSheetOptions extends ContactSheetOptions {
  /** Shorthand for `width` / `height` matching `time()` / `present()` options. */
  readonly size?: CanvasSize;
  /** Shorthand for `tileWidth` when callers pass `tileSize`. */
  readonly tileSize?: number;
  /** Output format (currently `"html"`). */
  readonly format?: "html";
}

export interface ContactSheetResult {
  readonly format: "html";
  readonly html: string;
  readonly sampleCount: number;
  readonly times: readonly number[];
}

export interface CheckCraftOptions extends InspectMotionOptions {
  /** Explicit sample timestamps in seconds. Defaults to outline-aware multi-frame sampling. */
  readonly times?: readonly number[];
  /** Number of samples when `times` is omitted (default 6 for animated, 1 for still). */
  readonly sampleCount?: number;
  /** Optional pluggable domain critics whose findings merge into the craft report. */
  readonly critics?: readonly CraftCritic[];
  /** Clutter spike leaf threshold (default 18). */
  readonly clutterLimit?: number;
  /** Minimum contiguous empty/frozen duration in seconds to flag dead air (default 1.5). */
  readonly deadAirSeconds?: number;
  /** Normalized diagonal jump threshold [0..1] for focal teleportation (default 0.45). */
  readonly focalTeleportThreshold?: number;
  /** Maximum entity velocity in canvas-diagonals/sec before flagging `TEMPORAL_STROBE_VELOCITY` (default 2.5). */
  readonly maxEntityVelocityDiagsPerSec?: number;
  /** Minimum overlap ratio [0..1] of the smaller entity's area before flagging `TEMPORAL_UNINTENDED_OVERLAP` (default 0.12). */
  readonly overlapRatioThreshold?: number;
  /** Minimum contiguous silent stretch in seconds (when audio is declared) before flagging `AUDIO_DEAD_SILENCE` (default 2.5). */
  readonly audioSilenceSeconds?: number;
  /** Maximum simultaneous foreground (`voice` + `sfx`) audio layers overlapping visible text overlays (default 2, Murch's Law). */
  readonly maxForegroundAudioLayers?: number;
  /** Optional minimum visual lead (seconds) before a text overlay appears inside a part (`TEMPORAL_OVERLAY_LEAD_SHORT`). */
  readonly minOverlayLeadSeconds?: number;
  /** Optional minimum cushion (seconds) held after a text overlay exits before the part cuts (`TEMPORAL_POST_OVERLAY_HOLD_SHORT`). */
  readonly minPostOverlayHoldSeconds?: number;
  /** Optional state machines to lint for unreachable states, dead ends, and invalid targets. */
  readonly stateMachines?: readonly Pick<StateMachineDefinition, "id" | "initial" | "states" | "transitions">[];
}

export interface TemporalCraftMetrics {
  readonly sampleCount: number;
  readonly maxVisibleLeafCount: number;
  readonly medianVisibleLeafCount: number;
  readonly maxFocalJump: number;
  readonly emptyFrameCount: number;
  readonly longestStaticSpanSeconds: number;
  readonly trackedEntityCount: number;
  readonly maxEntityVelocityPxPerSec: number;
}

export interface CraftReport {
  readonly ok: boolean;
  readonly findings: readonly CraftFinding[];
  readonly outline: readonly OutlinePart[];
  readonly motion: CritiqueReport;
  readonly temporal: TemporalCraftMetrics;
  readonly trajectories: readonly EntityTrajectory[];
  readonly audio?: AudioCraftMetrics;
}

export interface VerifyOptions<D = Record<string, unknown>> extends Omit<CheckCraftOptions, "data"> {
  /** Cooperative sampling deadline. Incomplete evidence fails verification. */
  readonly budgetMs?: number;
  readonly acceptWarnings?: readonly {entity:string; code:string}[];
  readonly expect?: Readonly<Record<string, EntityIntent>>;
  readonly motionChecks?: boolean;
  /** Compare rendered HTML at requested frames in forward and reverse order. */
  readonly determinism?: boolean;
  /** Verify an indexed drawing independently of the sparse craft sampling schedule. */
  readonly pixels?: PixelCheck;
  /** Merge a typed patch with the definition's sample for every verification pass. */
  readonly data?: Partial<D>;
  /** Include loop-seam verification (defaults to true when `config.temporal === "loop"`). */
  readonly loop?: boolean | (Omit<CheckMediaLoopSeamOptions, "data"> & { data?: Partial<D> });
  /** Include deterministic HTML contact sheet (`true` for defaults or explicit options). */
  readonly contactSheet?: boolean | (Omit<RenderContactSheetOptions, "data"> & { data?: Partial<D> });
}

export interface VerifyReport extends CraftReport {
  readonly coverage: { readonly planned:number; readonly observed:number; readonly budgetExceeded:boolean };
  readonly determinism?: { readonly evidence: "rendered-html-replay"; readonly findings: readonly string[] };
  readonly pixels?: PixelCheckReport;
  readonly loop?: LoopSeamReport;
  readonly contactSheet?: ContactSheetResult;
}

function isProgram(value: unknown): value is Program {
  return (
    typeof value === "object" &&
    value !== null &&
    "op" in value &&
    ((value as Program).op === "sequence" ||
      (value as Program).op === "together" ||
      (value as Program).op === "choose")
  );
}

function inferProgramCanvas(program: Program): { width?: number; height?: number; fps?: number } {
  const visit = (node: unknown): { width?: number; height?: number; fps?: number } | null => {
    if (!node || typeof node !== "object") return null;
    if (isProgram(node)) {
      if (node.op === "sequence") {
        for (const part of node.parts) {
          const found = visit(part.content);
          if (found) return found;
        }
      } else if (node.op === "together") {
        if (node.size && node.size.width > 0 && node.size.height > 0) {
          return { width: node.size.width, height: node.size.height };
        }
        for (const part of node.parts) {
          const found = visit(part.content);
          if (found) return found;
        }
      } else if (node.op === "choose") {
        for (const branch of Object.values(node.paths)) {
          const found = visit(branch);
          if (found) return found;
        }
      }
      return null;
    }
    const cfg = (node as { config?: { width?: unknown; height?: unknown; fps?: unknown } }).config;
    if (cfg && typeof cfg === "object") {
      const width = typeof cfg.width === "number" && cfg.width > 0 ? cfg.width : undefined;
      const height = typeof cfg.height === "number" && cfg.height > 0 ? cfg.height : undefined;
      const fps = typeof cfg.fps === "number" && cfg.fps > 0 ? cfg.fps : undefined;
      if (width !== undefined && height !== undefined) {
        return { width, height, ...(fps !== undefined ? { fps } : {}) };
      }
    }
    return null;
  };
  return visit(program) ?? {};
}

function asMediaModule(
  input: AnyTemplateModule | DeterministicMediaValue | Program,
  opts: { size?: CanvasSize; width?: number; height?: number; fps?: number; routes?: Readonly<Record<string, string>> },
): AnyTemplateModule {
  if (isProgram(input)) {
    const inferred = inferProgramCanvas(input);
    const width = opts.size?.width ?? opts.width ?? inferred.width ?? 1920;
    const height = opts.size?.height ?? opts.height ?? inferred.height ?? 1080;
    const fps = opts.fps ?? inferred.fps ?? 30;
    return time(input, {
      size: { width, height },
      fps,
      ...(opts.routes ? { routes: opts.routes } : {}),
    }) as unknown as AnyTemplateModule;
  }
  return input as AnyTemplateModule;
}

function resolveDurationSeconds(mod: AnyTemplateModule, fps: number): number {
  const raw = mod.config?.duration;
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.max(0, raw);
  if (typeof raw === "string") {
    try {
      return Math.max(0, parseDuration(raw, "duration", fps));
    } catch {
      return 0;
    }
  }
  return 0;
}

/**
 * Value-first motion inspection: combines `extractOutlineParts`,
 * `probeDirectorPhases`, and `critiqueMotion`.
 */
export function inspectMotion(
  input: AnyTemplateModule | DeterministicMediaValue | Program,
  options: InspectMotionOptions = {},
): MotionInspectionReport {
  const mod = asMediaModule(input, options);
  const fps = options.fps ?? mod.config?.fps ?? 30;
  const width = options.size?.width ?? options.width ?? mod.config?.width ?? 1920;
  const height = options.size?.height ?? options.height ?? mod.config?.height ?? 1080;
  const durationSeconds = resolveDurationSeconds(mod, fps);
  const outline = extractOutlineParts(input, {
    fps,
    width,
    height,
    ...(options.data ? { data: options.data } : {}),
    ...(options.routes ? { routes: options.routes } : {}),
  });
  const phases =
    durationSeconds > 0
      ? probeDirectorPhases(mod, {
          fps,
          durationSeconds,
          width,
          height,
          ...(options.data ? { data: options.data } : {}),
        })
      : null;
  const critique = critiqueTemplate(mod, options);
  return {
    outline,
    phases,
    critique,
    metrics: critique.metrics,
  };
}

/**
 * Value-first deterministic contact-sheet builder. Works synchronously in
 * Node, browser, and Edge runtimes without ffmpeg or external tools.
 */
export function renderContactSheet(
  input: AnyTemplateModule | DeterministicMediaValue | Program,
  options: RenderContactSheetOptions = {},
): ContactSheetResult {
  const mod = asMediaModule(input, options);
  const fps = options.fps ?? mod.config?.fps ?? 30;
  const durationSeconds = options.durationSeconds ?? resolveDurationSeconds(mod, fps);
  const isAnimated = durationSeconds > 0;
  const totalFrames = isAnimated ? computeTotalFrames(durationSeconds, fps) : 1;

  let times: number[];
  if (options.times && options.times.length > 0) {
    times = [...options.times];
  } else if (options.frames && options.frames.length > 0) {
    times = options.frames.map((f) => f / fps);
  } else if (!isAnimated) {
    times = [0];
  } else {
    const count = Math.max(1, Math.floor(options.count ?? 6));
    const span = totalFrames > 1 ? (totalFrames - 1) / fps : durationSeconds;
    times =
      count === 1
        ? [0]
        : Array.from({ length: count }, (_, idx) => Number(((span * idx) / (count - 1)).toFixed(4)));
  }

  const html = buildContactSheetHtml(mod, {
    ...options,
    ...(options.size ? { width: options.size.width, height: options.size.height } : {}),
    times,
    ...(options.tileSize !== undefined && options.tileWidth === undefined
      ? { tileWidth: options.tileSize }
      : {}),
  });

  return {
    format: "html",
    html,
    sampleCount: times.length,
    times,
  };
}

function isDecorativeRole(role: string | undefined): boolean {
  return role === "decorative" || role === "surface" || role === "background";
}

function isDiegeticRole(role: string | undefined): boolean {
  return role === "diegetic" || role === "decorative" || role === "surface";
}

function effectiveSemanticRole(
  node: TreeNodeSemantics,
  byPath: ReadonlyMap<string, TreeNodeSemantics>,
): string | undefined {
  let cur: TreeNodeSemantics | undefined = node;
  while (cur) {
    if (cur.semanticRole) return cur.semanticRole;
    cur = cur.parentPath ? byPath.get(cur.parentPath) : undefined;
  }
  return undefined;
}

function isMicroDiegeticLabel(
  node: TreeNodeSemantics,
  width: number,
  height: number,
  semanticRole: string | undefined,
): boolean {
  if (isDiegeticRole(semanticRole)) return true;
  if (node.tag !== "VectorText") return false;
  const fontSize = node.typography?.fontSize;
  const minDim = Math.min(width, height);
  if (fontSize !== undefined && fontSize <= Math.max(14, minDim * 0.018)) {
    const words = node.directText ? wordCount(node.directText) : 0;
    if (words <= 3) return true;
  }
  return false;
}

function containsBox(outer: MediaLayout, inner: MediaLayout, tolerance = 2): boolean {
  return (
    outer.x <= inner.x + tolerance &&
    outer.y <= inner.y + tolerance &&
    outer.x + outer.width >= inner.x + inner.width - tolerance &&
    outer.y + outer.height >= inner.y + inner.height - tolerance
  );
}

function isBackgroundNode(node: TreeNodeSemantics, width: number, height: number): boolean {
  if (node.tag === "Fill") return true;
  if (isDecorativeRole(node.semanticRole)) return true;
  const box = node.bounds ?? node.layout;
  if (!box) return false;
  const coversStage = box.width >= width * 0.92 && box.height >= height * 0.92;
  if (coversStage && !node.directText && (node.tag === "Frame" || node.tag === "Stack" || node.tag === "VectorRect" || node.tag === "Vector")) {
    return true;
  }
  return false;
}

function isFocalContentNode(node: TreeNodeSemantics, width: number, height: number): boolean {
  if (node.motion && node.motion.opacity <= 0.02) return false;
  if (node.paint && node.paint.opacity !== undefined && node.paint.opacity <= 0.02) return false;
  if (node.vectorCheck?.hidden) return false;
  if (isBackgroundNode(node, width, height)) return false;
  if (node.tag === "Text" || node.tag === "Code" || node.tag === "Image" || node.tag === "Video" || node.tag === "VectorText") {
    return true;
  }
  if (
    node.namespace === "svg" &&
    (node.tag === "VectorCircle" ||
      node.tag === "VectorEllipse" ||
      node.tag === "VectorRect" ||
      node.tag === "VectorPolygon" ||
      node.tag === "VectorPath" ||
      node.tag === "VectorImage")
  ) {
    return true;
  }
  return false;
}

function computeFocalCentroid(
  nodes: readonly TreeNodeSemantics[],
  width: number,
  height: number,
): Readonly<{ x: number; y: number }> | null {
  let sumX = 0;
  let sumY = 0;
  let totalWeight = 0;

  for (const node of nodes) {
    if (!isFocalContentNode(node, width, height)) continue;
    const box = node.bounds ?? node.layout;
    if (!box || box.width <= 0 || box.height <= 0) continue;
    const area = Math.max(1, box.width * box.height);
    const weight = node.tag === "Text" || node.tag === "VectorText" ? area * 2 : area;
    const cx = box.x + box.width / 2 + (node.motion?.x ?? 0);
    const cy = box.y + box.height / 2 + (node.motion?.y ?? 0);
    sumX += cx * weight;
    sumY += cy * weight;
    totalWeight += weight;
  }

  if (totalWeight <= 0) return null;
  return { x: sumX / totalWeight, y: sumY / totalWeight };
}

function buildStructuralSignature(nodes: readonly TreeNodeSemantics[], width: number, height: number): string {
  const parts: string[] = [];
  for (const node of nodes) {
    if (!isFocalContentNode(node, width, height)) continue;
    const box = node.bounds ?? node.layout;
    const bx = box ? Math.round(box.x) : 0;
    const by = box ? Math.round(box.y) : 0;
    const mx = Math.round(node.motion?.x ?? 0);
    const my = Math.round(node.motion?.y ?? 0);
    const op = Math.round((node.motion?.opacity ?? 1) * 20);
    parts.push(`${node.tag}:${node.entity ?? node.id ?? ""}:${node.directText ?? ""}:${bx},${by}:${mx},${my}:${op}`);
    if (node.rasterHash) parts.push(node.rasterHash);
  }
  return parts.join("|");
}

type ReviewNode = TreeNodeSemantics & { occurrence?: string };

function sampleFrame(
  mod: AnyTemplateModule,
  seconds: number,
  fps: number,
  totalFrames: number,
  width: number,
  height: number,
  data: Record<string, unknown>,
): SampledFrameSnapshot {
  const frame = Math.max(0, Math.min(totalFrames - 1, Math.round(seconds * fps)));
  const ctx = createRenderContext(
    frame,
    fps,
    totalFrames,
    width,
    height,
    data,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    getEdgeStdlib(),
    undefined,
    undefined,
    mod.config?.temporal === "loop",
  );
  const leaves: ReviewNode[] = [];
  let inTransition = false;
  const observe: LeafReview = (occurrence, output, canvas, matrix, transition) => {
    inTransition ||= transition;
    for (const node of walkMediaTree(output, canvas)) {
      const box = effectiveBounds(node);
      // The composition layout uses only axis-aligned scales and translations.
      leaves.push({
        ...node, occurrence,
        ...(node.path ? { path: occurrence + "/" + node.path } : {}),
        ...(node.parentPath ? { parentPath: occurrence + "/" + node.parentPath } : {}),
        ...(box ? { bounds: {
          x: matrix.a * box.x + matrix.e, y: matrix.d * box.y + matrix.f,
          width: matrix.a * box.width, height: matrix.d * box.height,
        } } : {}),
        ...(node.motion ? { motion: { ...node.motion, x: 0, y: 0 } } : {}),
      });
    }
  };
  const tree = mod.render(withPlacedLeafObserver(ctx, observe)) as MediaNode;
  const nodes = leaves.length ? leaves : walkMediaTree(tree, { width, height });
  const nodesByPath = new Map<string, TreeNodeSemantics>();
  for (const node of nodes) {
    if (node.path) nodesByPath.set(node.path, node);
  }
  const resolveLogicalEntityGroup = (node: TreeNodeSemantics): string | null => {
    let cursor: TreeNodeSemantics | undefined = node;
    while (cursor) {
      if (cursor.entity && cursor.entity.trim()) {
        return cursor.path ?? cursor.entity.trim();
      }
      cursor = cursor.parentPath ? nodesByPath.get(cursor.parentPath) : undefined;
    }
    return null;
  };

  const resolveVectorArtworkGroup = (node: TreeNodeSemantics): string | null => {
    if (node.namespace !== "svg" || node.tag === "VectorText") return null;
    // Collapse inner geometry of any `vector.group(...)` into one focal unit even without
    // an explicit `entity`, and collapse dense `VectorPath` strokes/facets under their parent `Vector`.
    let cur: TreeNodeSemantics | undefined = node.parentPath ? nodesByPath.get(node.parentPath) : undefined;
    while (cur) {
      if (cur.tag === "VectorGroup") return `vgroup:${cur.path ?? cur.id ?? "g"}`;
      if (cur.tag === "Vector") {
        return node.tag === "VectorPath" ? `vector-paths:${cur.path ?? cur.id ?? "root"}` : null;
      }
      cur = cur.parentPath ? nodesByPath.get(cur.parentPath) : undefined;
    }
    return null;
  };

  const textPieces: string[] = [];
  const seenEntityGroups = new Set<string>();
  let visibleLeafCount = 0;
  for (const node of nodes) {
    if (!isFocalContentNode(node, width, height)) continue;
    const semanticRole = effectiveSemanticRole(node, nodesByPath);
    if (isDecorativeRole(semanticRole)) continue;
    const entityGroup = resolveLogicalEntityGroup(node) ?? resolveVectorArtworkGroup(node);
    if (entityGroup !== null) {
      if (!seenEntityGroups.has(entityGroup)) {
        seenEntityGroups.add(entityGroup);
        visibleLeafCount += 1;
      }
    } else {
      visibleLeafCount += 1;
    }
    if (node.directText && node.directText.trim() && !isMicroDiegeticLabel(node, width, height, semanticRole)) {
      textPieces.push(node.directText.trim());
    }
  }
  const visibleText = textPieces.join(" ").replace(/\s+/g, " ").trim();
  const focalCentroid = computeFocalCentroid(nodes, width, height);
  const structuralSignature = buildStructuralSignature(nodes, width, height);

  return {
    seconds,
    frame,
    nodes,
    ...(inTransition ? { inTransition } : {}),
    visibleText,
    wordCount: visibleText ? wordCount(visibleText) : 0,
    focalCentroid,
    visibleLeafCount,
    structuralSignature,
  };
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function effectiveBounds(node: TreeNodeSemantics): MediaLayout | null {
  const box = node.bounds ?? node.layout;
  if (!box || box.width <= 0 || box.height <= 0) return null;
  const mx = node.motion?.x ?? 0;
  const my = node.motion?.y ?? 0;
  return {
    x: box.x + mx,
    y: box.y + my,
    width: box.width,
    height: box.height,
  };
}

function effectiveOpacity(node: TreeNodeSemantics): number {
  if (node.spatial?.hidden) return 0;
  // The semantic walker already folds motion into authored paint opacity.
  return Math.max(0, Math.min(1, node.paint?.opacity ?? node.motion?.opacity ?? 1));
}

function isPartiallyClippedByStage(box: MediaLayout, width: number, height: number): boolean {
  // Ignore fully off-stage nodes (e.g., entering/exiting off-screen).
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  const intersectsStage = right > 0 && box.x < width && bottom > 0 && box.y < height;
  if (!intersectsStage) return false;
  const margin = 2;
  return box.x < -margin || box.y < -margin || right > width + margin || bottom > height + margin;
}

function overlapArea(a: MediaLayout, b: MediaLayout): number {
  const xOverlap = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const yOverlap = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (xOverlap <= 0 || yOverlap <= 0) return 0;
  return xOverlap * yOverlap;
}

function isAncestorPath(aPath: string | undefined, bPath: string | undefined): boolean {
  if (!aPath || !bPath) return false;
  return aPath === bPath || aPath.startsWith(`${bPath}/`) || bPath.startsWith(`${aPath}/`);
}

function resolveEntityKey(node: TreeNodeSemantics): string | null {
  if (node.entity && node.entity.trim()) return node.entity.trim();
  if (node.id && node.id.trim()) return node.id.trim();
  return null;
}

function partAtSeconds(outline: readonly OutlinePart[], sec: number): string | undefined {
  return outline.find((p) => sec >= p.startSeconds - 1e-4 && sec <= p.endSeconds + 1e-4)?.id;
}

function buildEntityTrajectories(
  snapshots: readonly SampledFrameSnapshot[],
  outline: readonly OutlinePart[],
  width: number,
  height: number,
) {
  const map = new Map<
    string,
    {
      entity: string;
      tag: string;
      sourceRef?: string;
      origin?: MediaOriginRef;
      samples: EntityFrameSample[];
    }
  >();

  for (const snap of snapshots) {
    const partId = partAtSeconds(outline, snap.seconds);
    const seenInFrame = new Set<string>();
    const groups = new Map<string, string>();
    const textOwners = new Map<string, string>();
    const textByPath = new Map<string, string[]>();
    const opacityByPath = new Map<string, number>();
    for (const node of snap.nodes) {
      if (!node.path) continue;
      const parent = node.parentPath;
      const inherited = parent ? opacityByPath.get(parent) ?? 1 : 1;
      opacityByPath.set(node.path, inherited * effectiveOpacity(node));
      const owner = node.entity ? node.path : (parent && textOwners.get(parent)) || (node.id ? node.path : undefined);
      if (!owner) continue;
      textOwners.set(node.path, owner);
      if (!node.directText) continue;
      const runs = textByPath.get(owner) ?? [];
      runs.push(node.directText);
      textByPath.set(owner, runs);
      if (node.id && owner !== node.path) textByPath.set(node.path, [node.directText]);
    }
    for (const node of snap.nodes as readonly ReviewNode[]) {
      const group = node.entity ?? (node.parentPath && groups.get(node.parentPath));
      if (group && node.path) groups.set(node.path, group);
      if (!(node.tag === "Fill" && node.entity) && isBackgroundNode(node, width, height) && !(node.path && textByPath.has(node.path))) continue;
      const key = resolveEntityKey(node);
      if (!key) continue;
      // Avoid collapsing multiple instances of a non-unique entity within one frame onto one sample.
      const identity = JSON.stringify([node.occurrence, key, node.id]);
      const dedupeKey = seenInFrame.has(identity) ? identity + "#" + node.path : identity;
      seenInFrame.add(dedupeKey);
      const box = effectiveBounds(node);
      if (!box) continue;
      const opacity = node.path ? opacityByPath.get(node.path) ?? effectiveOpacity(node) : effectiveOpacity(node);
      const clipped = opacity > 0.05 && isPartiallyClippedByStage(box, width, height);
      let entry = map.get(dedupeKey);
      if (!entry) {
        entry = {
          entity: key,
          tag: node.tag,
          ...(node.sourceRef ? { sourceRef: node.sourceRef } : {}),
          ...(node.origin ? { origin: node.origin } : {}),
          samples: [],
        };
        map.set(dedupeKey, entry);
      } else {
        if (!entry.sourceRef && node.sourceRef) entry.sourceRef = node.sourceRef;
        if (!entry.origin && node.origin) entry.origin = node.origin;
      }
      const text = node.path ? textByPath.get(node.path)?.join(" ") : node.directText;
      entry.samples.push({
        ...(node.id ? { id: node.id } : {}),
        ...(node.path ? { path: node.path } : {}),
        ...(node.occurrence ? { occurrence: node.occurrence } : {}),
        ...(node.sourceRef ? { sourceRef: node.sourceRef } : {}),
        ...(node.origin ? { origin: node.origin } : {}),
        ...(group ? { group } : {}),
        frame: snap.frame,
        seconds: snap.seconds,
        ...(node.occurrence ? { partId: node.occurrence } : partId ? { partId } : {}),
        bounds: box,
        opacity,
        scale: node.motion?.scale ?? 1,
        rotate: node.motion?.rotate ?? 0,
        ...(text ? { text } : {}),
        clipped,
        tag: node.tag,
      });
    }
  }

  const trajectories: EntityTrajectory[] = [];
  const velocityPeaks = new Map<EntityTrajectory, EntityFrameSample>();
  for (const entry of map.values()) {
    let maxVelocityPxPerSec = 0;
    let peakSample: EntityFrameSample | undefined;
    let clippedFrames = 0;
    let minOpacity = 1;
    let maxOpacity = 0;
    for (let i = 0; i < entry.samples.length; i++) {
      const curr = entry.samples[i]!;
      if (curr.clipped) clippedFrames += 1;
      if (curr.opacity < minOpacity) minOpacity = curr.opacity;
      if (curr.opacity > maxOpacity) maxOpacity = curr.opacity;
      if (i > 0) {
        const prev = entry.samples[i - 1]!;
        const dt = curr.seconds - prev.seconds;
        const samePart = !prev.partId || !curr.partId || prev.partId === curr.partId;
        if (dt > 1e-4 && samePart && prev.opacity > 0.05 && curr.opacity > 0.05) {
          const prevCx = prev.bounds.x + prev.bounds.width / 2;
          const prevCy = prev.bounds.y + prev.bounds.height / 2;
          const currCx = curr.bounds.x + curr.bounds.width / 2;
          const currCy = curr.bounds.y + curr.bounds.height / 2;
          const velocity = Math.hypot(currCx - prevCx, currCy - prevCy) / dt;
          if (velocity > maxVelocityPxPerSec) {
            maxVelocityPxPerSec = velocity;
            peakSample = curr;
          }
        }
      }
    }
    const trajectory: EntityTrajectory = {
      entity: entry.entity,
      tag: entry.tag,
      ...(entry.sourceRef ? { sourceRef: entry.sourceRef } : {}),
      ...(entry.origin ? { origin: entry.origin } : {}),
      samples: entry.samples,
      maxVelocityPxPerSec: Number(maxVelocityPxPerSec.toFixed(2)),
      clippedFrames,
      minOpacity: Number(minOpacity.toFixed(4)),
      maxOpacity: Number(maxOpacity.toFixed(4)),
    };
    trajectories.push(trajectory);
    if (peakSample) velocityPeaks.set(trajectory, peakSample);
  }
  return { trajectories, velocityPeaks };
}

function resolveSampleTimes(
  isAnimated: boolean,
  totalFrames: number,
  fps: number,
  outlineLength: number,
  options: { times?: readonly number[]; sampleCount?: number },
): number[] {
  if (options.times && options.times.length > 0) {
    return [...options.times].sort((a, b) => a - b);
  }
  if (!isAnimated) return [0];
  const count = Math.max(2, Math.floor(options.sampleCount ?? Math.max(6, outlineLength * 2)));
  const last = Math.max(0, (totalFrames - 1) / fps);
  return Array.from({ length: count }, (_, idx) =>
    Number(((last * idx) / (count - 1)).toFixed(4)),
  );
}

/**
 * Sample a media value or Program and extract per-entity motion/visibility/bounds
 * trajectories with `entity`, `sourceRef`, and `origin` provenance.
 */
export function inspectTrajectories<M extends Reviewable>(
  input: M,
  options: TrajectoryInspectionOptions<NoInfer<ReviewData<M>>> = {},
): TrajectoryInspectionReport {
  validateReviewData(input, options.data);
  let mod = asMediaModule(input, options);
  if (options.edition !== undefined) {
    const editions = "editions" in input ? input.editions : undefined;
    const chosen = editions && Object.hasOwn(editions, options.edition) ? editions[options.edition] : undefined;
    if (!chosen) throw new RangeError("Unknown edition: " + options.edition);
    mod = {
      ...mod,
      config: { ...mod.config, ...chosen.size },
      render: chosen.render ?? mod.render,
    };
  }
  const fps = options.fps ?? mod.config?.fps ?? 30;
  const width = options.size?.width ?? options.width ?? mod.config?.width ?? 1920;
  const height = options.size?.height ?? options.height ?? mod.config?.height ?? 1080;
  const durationSeconds = resolveDurationSeconds(mod, fps);
  const isAnimated = durationSeconds > 0;
  const totalFrames = isAnimated ? computeTotalFrames(durationSeconds, fps) : 1;
  const data = { ...(mod.sample ?? {}), ...(options.data ?? {}) };

  const outline = extractOutlineParts(options.edition !== undefined ? mod : input, {
    fps,
    width,
    height,
    data,
    ...(options.routes ? { routes: options.routes } : {}),
  });
  const sampleTimes = [...new Set(resolveSampleTimes(isAnimated, totalFrames, fps, outline.length, options))];
  const snapshots: SampledFrameSnapshot[] = [];
  const gaps: NonNullable<TrajectoryInspectionReport["gaps"]>[number][] = [];
  for (const t of sampleTimes) {
    if (!Number.isFinite(t) || t < 0 || t > durationSeconds) {
      gaps.push({ seconds: t, reason: "out-of-range" });
      continue;
    }
    try {
      snapshots.push(sampleFrame(mod, t, fps, totalFrames, width, height, data));
    } catch (error) {
      gaps.push({ seconds: t, reason: "render", message: error instanceof Error ? error.message : String(error) });
    }
  }
  const { trajectories } = buildEntityTrajectories(snapshots, outline, width, height);
  return {
    width,
    height,
    fps,
    durationSeconds,
    ...(options.revision !== undefined ? { revision: options.revision } : {}),
    ...(options.edition !== undefined ? { edition: options.edition } : {}),
    requestedTimes: sampleTimes,
    ...(gaps.length ? { gaps } : {}),
    observations: snapshots.map(({ seconds, frame, inTransition }) => ({
      seconds, frame, encodedSeconds: frame / fps, ...(inTransition ? { inTransition } : {}),
    })),
    sampleCount: snapshots.length,
    outline,
    trajectories,
  };
}

function isTrajectoryReport(value: unknown): value is TrajectoryInspectionReport {
  return (
    typeof value === "object" &&
    value !== null &&
    "trajectories" in value &&
    Array.isArray((value as TrajectoryInspectionReport).trajectories) &&
    "outline" in value
  );
}

/**
 * Causal entity-level diff between two revisions of a media value, Program,
 * or pre-sampled `TrajectoryInspectionReport`. Reports added/removed/moved/
 * text-changed/visibility-changed/newly-overlapping/newly-clipped entities with
 * `origin` and `partId` attribution.
 */
export function diffTrajectories<B extends ReviewInput, A extends ReviewInput>(
  beforeInput: B,
  afterInput: A,
  options: TrajectoryDiffOptions<NoInfer<ReviewData<B>>, NoInfer<ReviewData<A>>> = {},
): TrajectoryDiffReport {
  const read = (input: ReviewInput, side: "before" | "after") => {
    if (isTrajectoryReport(input)) return input;
    const overrides = options[side];
    return inspectTrajectories(input, {
      ...options,
      ...overrides,
      data: { ...options.data, ...overrides?.data },
      ...(options.timePairs ? { times: options.timePairs.map(pair => pair[side]) } : {}),
    });
  };
  return compareObservations(read(beforeInput, "before"), read(afterInput, "after"), options);
}

export type Reviewable = AnyTemplateModule | DeterministicMediaValue | Program;
type ReviewInput = Reviewable | TrajectoryInspectionReport;
export type ReviewData<M> = M extends { sample?: infer D } ? D : Record<string, unknown>;

function validateReviewData(input: Reviewable, patch?: Record<string, unknown>) {
  if (!("inputs" in input) || !input.inputs) return;
  const result = validateInputValues(input.inputs, { ...input.sample, ...patch });
  if (!result.ok) throw new TypeError(result.issues.map(issue => issue.message).join(" "));
}

/**
 * Composable, value-first craft check combining director/static motion critique,
 * multi-frame temporal craft analysis (reading time, focal-point teleportation,
 * dead air, clutter spikes), and optional pluggable domain critics.
 */
export function checkCraft(
  input: AnyTemplateModule | DeterministicMediaValue | Program,
  options: CheckCraftOptions = {},
  expired: () => boolean = () => false,
): CraftReport {
  const mod = asMediaModule(input, options);
  const fps = options.fps ?? mod.config?.fps ?? 30;
  const width = options.size?.width ?? options.width ?? mod.config?.width ?? 1920;
  const height = options.size?.height ?? options.height ?? mod.config?.height ?? 1080;
  const durationSeconds = resolveDurationSeconds(mod, fps);
  const isAnimated = durationSeconds > 0;
  const totalFrames = isAnimated ? computeTotalFrames(durationSeconds, fps) : 1;
  const data = { ...(mod.sample ?? {}), ...(options.data ?? {}) };

  const outline = extractOutlineParts(input, {
    fps,
    width,
    height,
    data,
    ...(options.routes ? { routes: options.routes } : {}),
  });
  const motion = critiqueTemplate(mod, { ...options, data });

  const sampleTimes = resolveSampleTimes(isAnimated, totalFrames, fps, outline.length, options);

  const snapshots: SampledFrameSnapshot[] = [];
  for (const t of sampleTimes) {
    if (expired()) break;
    try {
      snapshots.push(sampleFrame(mod, t, fps, totalFrames, width, height, data));
    } catch {
      // Best-effort sampling; individual render errors are handled by check().
    }
  }

  const { trajectories, velocityPeaks } = buildEntityTrajectories(snapshots, outline, width, height);

  const findings: CraftFinding[] = motion.issues.map((issue: CritiqueIssue) => ({
    severity: issue.severity,
    code: issue.code,
    message: issue.message,
    suggestion: issue.suggestion,
    source: "motion",
    ...(issue.phase ? { partId: issue.phase } : {}),
  }));

  const diag = Math.hypot(width, height) || 1;
  const clutterLimit = options.clutterLimit ?? 18;
  const deadAirLimit = options.deadAirSeconds ?? 1.5;
  const focalTeleportThreshold = options.focalTeleportThreshold ?? 0.45;
  const maxEntityVelocityDiagsPerSec = options.maxEntityVelocityDiagsPerSec ?? 2.5;
  const overlapRatioThreshold = options.overlapRatioThreshold ?? 0.12;

  const leafCounts = snapshots.map((s) => s.visibleLeafCount);
  const maxVisibleLeafCount = leafCounts.length ? Math.max(...leafCounts) : 0;
  const medianVisibleLeafCount = median(leafCounts);
  let maxFocalJump = 0;
  let emptyFrameCount = 0;
  let longestStaticSpanSeconds = 0;
  const maxEntityVelocityPxPerSec = trajectories.reduce(
    (max, t) => (t.maxVelocityPxPerSec > max ? t.maxVelocityPxPerSec : max),
    0,
  );

  // 1. Clutter spikes & empty frames
  for (const snap of snapshots) {
    if (snap.visibleLeafCount === 0) {
      emptyFrameCount += 1;
    }
    if (
      snap.visibleLeafCount > clutterLimit ||
      (medianVisibleLeafCount >= 3 && snap.visibleLeafCount >= Math.ceil(medianVisibleLeafCount * 2.5) && snap.visibleLeafCount >= 10)
    ) {
      findings.push({
        severity: "warning",
        code: "TEMPORAL_CLUTTER_SPIKE",
        message: `Clutter spike at ${snap.seconds.toFixed(2)}s: ${snap.visibleLeafCount} simultaneous visible focal elements (median ${medianVisibleLeafCount.toFixed(1)}).`,
        suggestion: "Stagger or group secondary elements so no single beat overwhelms the frame.",
        source: "temporal",
        atSeconds: snap.seconds,
      });
    }
  }

  // 2. Focal-point teleportation across consecutive samples (within same outline part)
  const partAt = (sec: number): string | undefined => partAtSeconds(outline, sec);

  for (let i = 1; i < snapshots.length; i++) {
    const prev = snapshots[i - 1]!;
    const curr = snapshots[i]!;
    if (!prev.focalCentroid || !curr.focalCentroid) continue;
    const prevPart = partAt(prev.seconds);
    const currPart = partAt(curr.seconds);
    // Ignore intentional cuts across different outline parts/scenes.
    if (prevPart && currPart && prevPart !== currPart) continue;
    const dist = Math.hypot(
      curr.focalCentroid.x - prev.focalCentroid.x,
      curr.focalCentroid.y - prev.focalCentroid.y,
    );
    const normalizedJump = dist / diag;
    if (normalizedJump > maxFocalJump) maxFocalJump = normalizedJump;
    if (normalizedJump >= focalTeleportThreshold && curr.seconds - prev.seconds <= 1.0) {
      const primaryNode = curr.nodes.find((n) => isFocalContentNode(n, width, height) && (n.entity || n.id));
      findings.push({
        severity: "warning",
        code: "TEMPORAL_FOCAL_TELEPORT",
        message: `Focal centroid jumped ${(normalizedJump * 100).toFixed(0)}% of canvas diagonal between ${prev.seconds.toFixed(2)}s and ${curr.seconds.toFixed(2)}s.`,
        suggestion: "Bridge large focal shifts with an intentional transition, camera move, or staged exit/enter.",
        source: "temporal",
        atSeconds: curr.seconds,
        ...(currPart ? { partId: currPart } : {}),
        ...(primaryNode ? { entity: primaryNode.entity ?? primaryNode.id } : {}),
        ...(primaryNode?.sourceRef ? { sourceRef: primaryNode.sourceRef } : {}),
        ...(primaryNode?.origin ? { origin: primaryNode.origin } : {}),
      });
    }
  }

  // 3. Dead-air detection (contiguous empty frames OR completely frozen non-text stage)
  let runStartIndex = 0;
  for (let i = 1; i <= snapshots.length; i++) {
    const prev = snapshots[i - 1]!;
    const curr = snapshots[i];
    const sameSig = curr !== undefined && curr.structuralSignature === prev.structuralSignature;
    if (!sameSig) {
      const span = prev.seconds - snapshots[runStartIndex]!.seconds;
      if (span > longestStaticSpanSeconds) longestStaticSpanSeconds = span;
      const runSample = snapshots[runStartIndex]!;
      const isEmptyRun = runSample.visibleLeafCount === 0;
      // Only flag dead air when the stage is completely empty for >= deadAirLimit,
      // or completely frozen with zero readable text for >= deadAirLimit * 2.
      if ((isEmptyRun && span >= deadAirLimit) || (!isEmptyRun && runSample.wordCount === 0 && span >= deadAirLimit * 2)) {
        findings.push({
          severity: "warning",
          code: "TEMPORAL_DEAD_AIR",
          message: isEmptyRun
            ? `Empty stage (dead air) for ${span.toFixed(2)}s (${runSample.seconds.toFixed(2)}s–${prev.seconds.toFixed(2)}s).`
            : `Static non-text frame with no visual change for ${span.toFixed(2)}s (${runSample.seconds.toFixed(2)}s–${prev.seconds.toFixed(2)}s).`,
          suggestion: isEmptyRun
            ? "Keep a visual anchor or tighten enter/exit timing to eliminate blank stretches."
            : "Add subtle motion, progression, or tighten hold duration on non-reading beats.",
          source: "temporal",
          atSeconds: runSample.seconds,
        });
      }
      runStartIndex = i;
    }
  }

  // Measure each continuous run of readable copy independently of scene phases.
  if (isAnimated && snapshots.length >= 2) {
    const active = new Map<string, { start: number; text: string; node: TreeNodeSemantics }>();
    const finish = (key: string, until: number) => {
      const run = active.get(key)!;
      active.delete(key);
      const elapsed = until - run.start;
      const needed = readTimeSeconds(run.text);
      if (elapsed >= needed * 0.8) return;
      const entity = run.node.entity ?? run.node.id;
      findings.push({
        severity: "warning", code: "TEMPORAL_READING_TIME_SHORT", source: "temporal",
        message: `"${run.text.slice(0, 60)}" is readable for ${elapsed.toFixed(2)}s (estimated ${needed.toFixed(2)}s).`,
        suggestion: "Extend the readable hold or shorten the copy.", atSeconds: run.start,
        ...(entity ? { entity } : {}),
        ...(run.node.sourceRef ? { sourceRef: run.node.sourceRef } : {}),
        ...(run.node.origin ? { origin: run.node.origin } : {}),
      });
    };
    for (const snap of snapshots) {
      const present = new Set<string>();
      const byPath = new Map(snap.nodes.map(node => [node.path ?? "", node]));
      const opacity = new Map<string, number>();
      for (const node of snap.nodes) {
        const alpha = effectiveOpacity(node) * (node.parentPath ? opacity.get(node.parentPath) ?? 1 : 1);
        if (node.path) opacity.set(node.path, alpha);
        const text = node.directText?.trim();
        if (!text || wordCount(text) < 4 || alpha < .5 || !isFocalContentNode(node,width,height) || isDiegeticRole(effectiveSemanticRole(node,byPath))) continue;
        const key = JSON.stringify([node.path,node.entity,node.id,text]);
        present.add(key);
        if (!active.has(key)) active.set(key,{start:snap.seconds,text,node});
      }
      for (const key of active.keys()) if (!present.has(key)) finish(key,snap.seconds);
    }
    for (const key of active.keys()) finish(key,Math.min(durationSeconds,snapshots.at(-1)!.seconds + 1/fps));
  }

  // 4b. Trajectory-based checks (work identically on compiled Media Libs & procedural code)
  const strobeVelocityPxPerSec = diag * maxEntityVelocityDiagsPerSec;
  for (const traj of trajectories) {
    if (traj.maxVelocityPxPerSec > strobeVelocityPxPerSec) {
      const peakSample = velocityPeaks.get(traj);
      findings.push({
        severity: "warning",
        code: "TEMPORAL_STROBE_VELOCITY",
        message: `Entity "${traj.entity}" moved at ${Math.round(traj.maxVelocityPxPerSec)}px/s (${(traj.maxVelocityPxPerSec / diag).toFixed(1)}× canvas diagonal/s).`,
        suggestion: "Lengthen the travel duration, reduce distance, or use a cut/transition instead of a strobe jump.",
        source: "temporal",
        entity: traj.entity,
        ...(traj.sourceRef ? { sourceRef: traj.sourceRef } : {}),
        ...(traj.origin ? { origin: traj.origin } : {}),
        ...(peakSample?.seconds !== undefined ? { atSeconds: peakSample.seconds } : {}),
        ...(peakSample?.partId ? { partId: peakSample.partId } : {}),
      });
    }
    if (traj.clippedFrames > 0) {
      const clippedSample = traj.samples.find((s) => s.clipped);
      if (clippedSample && (traj.tag === "Text" || traj.tag === "VectorText")) {
        findings.push({
          severity: "warning",
          code: "TEMPORAL_EDGE_CLIP",
          message: `Text entity "${traj.entity}" extends past the canvas edge at ${clippedSample.seconds.toFixed(2)}s.`,
          suggestion: "Keep text inside safe bounds using getSafeBox() or resolveSpatialLayout().",
          source: "temporal",
          entity: traj.entity,
          ...(traj.sourceRef ? { sourceRef: traj.sourceRef } : {}),
          ...(traj.origin ? { origin: traj.origin } : {}),
          atSeconds: clippedSample.seconds,
          ...(clippedSample.partId ? { partId: clippedSample.partId } : {}),
        });
      }
    }
  }

  // 4c. Non-ancestor text/entity overlap detection on sampled trees
  const reportedOverlaps = new Set<string>();
  for (const snap of snapshots) {
    const partId = partAt(snap.seconds);
    const snapByPath = new Map<string, TreeNodeSemantics>();
    const nodeOrder = new Map<TreeNodeSemantics, number>();
    for (let idx = 0; idx < snap.nodes.length; idx++) {
      const n = snap.nodes[idx]!;
      nodeOrder.set(n, idx);
      if (n.path) snapByPath.set(n.path, n);
    }
    const checkNodes = snap.nodes.filter(
      (n) =>
        isFocalContentNode(n, width, height) &&
        !isDecorativeRole(effectiveSemanticRole(n, snapByPath)) &&
        (n.tag === "Text" || n.tag === "VectorText" || Boolean(n.entity)) &&
        effectiveBounds(n) !== null,
    );
    for (let i = 0; i < checkNodes.length; i++) {
      const a = checkNodes[i]!;
      const boxA = effectiveBounds(a)!;
      const areaA = boxA.width * boxA.height;
      for (let j = i + 1; j < checkNodes.length; j++) {
        const b = checkNodes[j]!;
        if (isAncestorPath(a.path, b.path)) continue;
        // Skip pairs where neither is text and neither explicitly declares `entity`.
        const aIsText = a.tag === "Text" || a.tag === "VectorText";
        const bIsText = b.tag === "Text" || b.tag === "VectorText";
        if (!aIsText && !bIsText && !(a.entity && b.entity && a.entity !== b.entity)) continue;
        const boxB = effectiveBounds(b)!;
        // Exempt intentional backdrops/props: a non-text shape earlier in paint order that
        // fully encloses a text node (e.g. dark pill, card, phone screen, illustrated prop)
        // or a subtle low-opacity texture overlay (opacity <= 0.15) behind text.
        const orderA = nodeOrder.get(a) ?? i;
        const orderB = nodeOrder.get(b) ?? j;
        if (!aIsText && bIsText && orderA < orderB && (containsBox(boxA, boxB) || effectiveOpacity(a) <= 0.15)) {
          continue;
        }
        if (aIsText && !bIsText && orderB < orderA && (containsBox(boxB, boxA) || effectiveOpacity(b) <= 0.15)) {
          continue;
        }
        const areaB = boxB.width * boxB.height;
        const inter = overlapArea(boxA, boxB);
        if (inter <= 0) continue;
        const minArea = Math.min(areaA, areaB);
        if (minArea <= 0 || inter / minArea < overlapRatioThreshold) continue;
        const labelA = a.entity ?? a.id ?? a.tag;
        const labelB = b.entity ?? b.id ?? b.tag;
        const pairKey = [labelA, labelB].sort().join("::");
        if (reportedOverlaps.has(pairKey)) continue;
        reportedOverlaps.add(pairKey);
        findings.push({
          severity: "warning",
          code: "TEMPORAL_UNINTENDED_OVERLAP",
          message: `"${labelA}" overlaps "${labelB}" by ${Math.round((inter / minArea) * 100)}% at ${snap.seconds.toFixed(2)}s.`,
          suggestion: "Separate overlapping elements using Stack spacing or resolveSpatialLayout() avoid constraints.",
          source: "temporal",
          atSeconds: snap.seconds,
          ...(partId ? { partId } : {}),
          ...(a.entity || a.id ? { entity: a.entity ?? a.id } : {}),
          ...(a.sourceRef ? { sourceRef: a.sourceRef } : {}),
          ...(a.origin ? { origin: a.origin } : {}),
        });
      }
    }
  }

  // 4d. Pure audio & pacing verification (zero FFmpeg/Node deps)
  let audioMetrics: AudioCraftMetrics | undefined;
  const audioInput = mod.config?.audio;
  if (audioInput && isAnimated && durationSeconds > 0) {
    try {
      const resolvedAudio = resolveAudioTimeline(audioInput, {
        fps,
        videoDurationSeconds: durationSeconds,
        scenes: outline.map((p) => ({
          id: p.id,
          startSeconds: p.startSeconds,
          endSeconds: p.endSeconds,
        })),
      });
      if (resolvedAudio && resolvedAudio.clips.length > 0) {
        const clips = resolvedAudio.clips;
        const voiceClips = clips.filter((c) => c.role === "voice");
        const musicClips = clips.filter((c) => c.role === "music");
        const silenceLimit = options.audioSilenceSeconds ?? 2.5;
        let voiceOverlapCount = 0;

        // Check clip bounds overflow
        for (const clip of clips) {
          const end = clip.atSeconds + clip.placementDurationSeconds;
          if (clip.atSeconds < -1e-3 || clip.atSeconds > durationSeconds + 0.05 || end > durationSeconds + 0.05) {
            const at = Math.max(0, clip.atSeconds);
            const clipPart = partAt(at);
            findings.push({
              severity: "warning",
              code: "AUDIO_CLIP_OVERFLOW",
              message: `Audio clip "${clip.id}" (${clip.atSeconds.toFixed(2)}s–${end.toFixed(2)}s) exceeds video duration (${durationSeconds.toFixed(2)}s).`,
              suggestion: "Trim clip duration or extend the scene duration so audio ends cleanly inside the timeline.",
              source: "audio",
              entity: clip.id,
              atSeconds: at,
              ...(clipPart ? { partId: clipPart } : {}),
            });
          }
        }

        // Check overlapping voice clips (double-talking)
        for (let i = 0; i < voiceClips.length; i++) {
          const a = voiceClips[i]!;
          const aEnd = a.atSeconds + a.placementDurationSeconds;
          for (let j = i + 1; j < voiceClips.length; j++) {
            const b = voiceClips[j]!;
            const bEnd = b.atSeconds + b.placementDurationSeconds;
            const overlap = Math.min(aEnd, bEnd) - Math.max(a.atSeconds, b.atSeconds);
            if (overlap > 0.08) {
              voiceOverlapCount += 1;
              const at = Math.max(a.atSeconds, b.atSeconds);
              const overlapPart = partAt(at);
              findings.push({
                severity: "warning",
                code: "AUDIO_VOICE_OVERLAP",
                message: `Voice clips "${a.id}" and "${b.id}" overlap by ${overlap.toFixed(2)}s at ${at.toFixed(2)}s.`,
                suggestion: "Offset the second voice clip or use planNarration() so spoken lines do not collide.",
                source: "audio",
                entity: b.id,
                atSeconds: at,
                ...(overlapPart ? { partId: overlapPart } : {}),
              });
            }
          }
        }

        // Check voice over loud un-ducked music
        if (!resolvedAudio.mix.ducking) {
          for (const voice of voiceClips) {
            const vEnd = voice.atSeconds + voice.placementDurationSeconds;
            for (const music of musicClips) {
              if (music.volume < 0.45) continue;
              const mEnd = music.atSeconds + music.placementDurationSeconds;
              const overlap = Math.min(vEnd, mEnd) - Math.max(voice.atSeconds, music.atSeconds);
              if (overlap > 0.2) {
                const at = Math.max(voice.atSeconds, music.atSeconds);
                const duckPart = partAt(at);
                findings.push({
                  severity: "warning",
                  code: "AUDIO_MISSING_DUCKING",
                  message: `Voice clip "${voice.id}" overlaps music "${music.id}" (volume ${music.volume.toFixed(2)}) with ducking disabled.`,
                  suggestion: "Enable audio.mix.ducking (default true) or lower background music volume below 0.35.",
                  source: "audio",
                  entity: music.id,
                  atSeconds: at,
                  ...(duckPart ? { partId: duckPart } : {}),
                });
                break;
              }
            }
          }
        }

        // Check early Foley sync (ITU-R BT.1359: sound before visual impact breaks collision binding)
        for (const clip of clips) {
          if (clip.syncAtSeconds !== undefined && clip.atSeconds < clip.syncAtSeconds - 1e-3) {
            const earlyMs = Math.round((clip.syncAtSeconds - clip.atSeconds) * 1000);
            const clipPart = partAt(clip.syncAtSeconds);
            findings.push({
              severity: "warning",
              code: "AUDIO_FOLEY_EARLY",
              message: `Audio clip "${clip.id}" starts ${earlyMs}ms before its synced impact (${clip.syncAtSeconds.toFixed(2)}s).`,
              suggestion: "Place impact Foley on frame 0 or +1 relative to the visual contact (never early).",
              source: "audio",
              entity: clip.id,
              atSeconds: clip.atSeconds,
              ...(clipPart ? { partId: clipPart } : {}),
            });
          }
        }

        // Check Murch's Law: > maxForegroundAudioLayers simultaneous voice/sfx tracks overlapping visible text
        const maxFgLayers = options.maxForegroundAudioLayers ?? 2;
        const foregroundClips = clips.filter((c) => c.role === "voice" || c.role === "sfx");
        let reportedCrowding = false;
        for (const snap of snapshots) {
          if (reportedCrowding || snap.visibleText.trim() === "") continue;
          const activeFg = foregroundClips.filter(
            (c) => snap.seconds >= c.atSeconds - 1e-3 && snap.seconds <= c.atSeconds + c.placementDurationSeconds + 1e-3,
          );
          if (activeFg.length > maxFgLayers) {
            reportedCrowding = true;
            const crowdPart = partAt(snap.seconds);
            findings.push({
              severity: "warning",
              code: "AUDIO_FOREGROUND_CROWDING",
              message: `${activeFg.length} foreground audio clips (${activeFg.map((c) => c.id).join(", ")}) overlap printed text at ${snap.seconds.toFixed(2)}s (limit ${maxFgLayers}).`,
              suggestion: "Cap simultaneous voice/SFX tracks to <= 2 while viewers read on-screen text (Murch's Law).",
              source: "audio",
              atSeconds: snap.seconds,
              ...(crowdPart ? { partId: crowdPart } : {}),
            });
          }
        }

        // Compute merged audible intervals to find dead silence
        const intervals = clips
          .map((c) => ({
            start: Math.max(0, Math.min(durationSeconds, c.atSeconds)),
            end: Math.max(0, Math.min(durationSeconds, c.atSeconds + c.placementDurationSeconds)),
          }))
          .filter((iv) => iv.end > iv.start)
          .sort((a, b) => a.start - b.start);

        let cursor = 0;
        let longestSilence = 0;
        let longestSilenceAt = 0;
        for (const iv of intervals) {
          if (iv.start > cursor) {
            const gap = iv.start - cursor;
            if (gap > longestSilence) {
              longestSilence = gap;
              longestSilenceAt = cursor;
            }
          }
          if (iv.end > cursor) cursor = iv.end;
        }
        if (durationSeconds > cursor) {
          const tail = durationSeconds - cursor;
          if (tail > longestSilence) {
            longestSilence = tail;
            longestSilenceAt = cursor;
          }
        }
        if (longestSilence >= silenceLimit) {
          const silencePart = partAt(longestSilenceAt);
          findings.push({
            severity: "warning",
            code: "AUDIO_DEAD_SILENCE",
            message: `Dead audio silence for ${longestSilence.toFixed(2)}s starting at ${longestSilenceAt.toFixed(2)}s.`,
            suggestion: "Add ambient/music bed or tighten clip placement so long unintentional silence gaps do not occur.",
            source: "audio",
            atSeconds: longestSilenceAt,
            ...(silencePart ? { partId: silencePart } : {}),
          });
        }

        audioMetrics = {
          clipCount: clips.length,
          voiceClipCount: voiceClips.length,
          musicClipCount: musicClips.length,
          voiceOverlapCount,
          longestSilenceSeconds: Number(longestSilence.toFixed(3)),
          duckingEnabled: resolvedAudio.mix.ducking,
        };
      }
    } catch {
      // Unrenderable/deferred speech sources stay non-fatal during static craft checks.
    }
  }

  // 4e. Optional overlay lead & post-overlay cushion timing checks
  if (
    isAnimated &&
    snapshots.length >= 2 &&
    (options.minOverlayLeadSeconds !== undefined || options.minPostOverlayHoldSeconds !== undefined)
  ) {
    for (const part of outline) {
      const partSnaps = snapshots.filter(
        (s) => s.seconds >= part.startSeconds - 1e-3 && s.seconds <= part.endSeconds + 1e-3,
      );
      const firstTextSnap = partSnaps.find((s) => s.visibleText.trim().length > 0);
      const lastTextSnap = [...partSnaps].reverse().find((s) => s.visibleText.trim().length > 0);
      if (
        firstTextSnap &&
        options.minOverlayLeadSeconds !== undefined &&
        options.minOverlayLeadSeconds > 0 &&
        firstTextSnap.seconds - part.startSeconds < options.minOverlayLeadSeconds - 1e-3
      ) {
        findings.push({
          severity: "warning",
          code: "TEMPORAL_OVERLAY_LEAD_SHORT",
          message: `Text overlay in "${part.id}" appears ${(firstTextSnap.seconds - part.startSeconds).toFixed(2)}s after cut (below ${options.minOverlayLeadSeconds.toFixed(2)}s visual lead).`,
          suggestion: "Hold the visual pose/baseline for 6–12 frames (0.25–0.5s) before revealing overlay text.",
          source: "temporal",
          atSeconds: firstTextSnap.seconds,
          partId: part.id,
        });
      }
      if (
        lastTextSnap &&
        options.minPostOverlayHoldSeconds !== undefined &&
        options.minPostOverlayHoldSeconds > 0 &&
        part.endSeconds - lastTextSnap.seconds < options.minPostOverlayHoldSeconds - 1e-3
      ) {
        findings.push({
          severity: "warning",
          code: "TEMPORAL_POST_OVERLAY_HOLD_SHORT",
          message: `Part "${part.id}" cuts ${(part.endSeconds - lastTextSnap.seconds).toFixed(2)}s after its final text overlay (below ${options.minPostOverlayHoldSeconds.toFixed(2)}s cushion).`,
          suggestion: "Add 12–24 frames (0.5–1.0s) of post-overlay reaction hold before cutting.",
          source: "temporal",
          atSeconds: lastTextSnap.seconds,
          partId: part.id,
        });
      }
    }
  }

  // 5. Run pluggable domain critics
  if (options.critics && options.critics.length > 0) {
    const criticContext: CraftCriticContext = {
      width,
      height,
      fps,
      durationSeconds,
      outline,
      frames: snapshots,
    };
    for (const critic of options.critics) {
      const extra = critic(criticContext);
      for (const finding of extra) {
        findings.push({ ...finding, source: "plugin" });
      }
    }
  }

  if (options.stateMachines && options.stateMachines.length > 0) {
    for (const machine of options.stateMachines) {
      for (const issue of lintStateMachine(machine)) {
        findings.push({
          severity: issue.severity,
          code: issue.code,
          message: machine.id ? `[${machine.id}] ${issue.message}` : issue.message,
          suggestion:
            issue.code === "STATE_INVALID_TARGET"
              ? "Point every state transition to a declared state key."
              : issue.code === "STATE_UNREACHABLE"
                ? "Add a transition reaching this state or remove the unused state."
                : "Add a return transition if this state should not be a permanent sink.",
          source: "temporal",
          ...(issue.stateId ? { partId: issue.stateId } : {}),
        });
      }
    }
  }

  const hasError = findings.some((f) => f.severity === "error");

  return {
    ok: !hasError,
    findings,
    outline,
    motion,
    temporal: {
      sampleCount: snapshots.length,
      maxVisibleLeafCount,
      medianVisibleLeafCount,
      maxFocalJump: Number(maxFocalJump.toFixed(4)),
      emptyFrameCount,
      longestStaticSpanSeconds: Number(longestStaticSpanSeconds.toFixed(4)),
      trackedEntityCount: trajectories.length,
      maxEntityVelocityPxPerSec: Number(maxEntityVelocityPxPerSec.toFixed(2)),
    },
    trajectories,
    ...(audioMetrics ? { audio: audioMetrics } : {}),
  };
}

function pixelClock(mod: AnyTemplateModule, options: InspectMotionOptions) {
  const fps = options.fps ?? mod.config?.fps ?? 30;
  const durationSeconds = resolveDurationSeconds(mod, fps);
  return {
    template: mod, fps, durationSeconds, totalFrames: computeTotalFrames(durationSeconds, fps),
    width: options.size?.width ?? options.width ?? mod.config?.width ?? 1920,
    height: options.size?.height ?? options.height ?? mod.config?.height ?? 1080,
    data: { ...options.data }, preparedStdlib: getEdgeStdlib(),
  };
}

/** Inspect an authored grid before compositing or compression. Cell coordinates are zero based. */
export function inspectPixels<M extends Reviewable>(
  input: M,
  options: Pick<TrajectoryInspectionOptions<NoInfer<ReviewData<M>>>, "data" | "size" | "fps" | "routes"> &
    { readonly id: string; readonly frame: number },
): PixelInspection {
  validateReviewData(input, options.data);
  const clock = pixelClock(asMediaModule(input, options), options);
  return inspectPixelFrame(clock, options.id, options.frame);
}

/**
 * Unified, fluent verification entrypoint combining `checkCraft()`,
 * per-entity trajectories, optional loop-seam verification, optional
 * contact sheet assembly, and pluggable domain critics.
 */
export function verify<M extends Reviewable>(
  input: M,
  options: VerifyOptions<NoInfer<ReviewData<M>>> = {},
): VerifyReport {
  validateReviewData(input, options.data);
  const loopOpts = typeof options.loop === "object" ? options.loop : undefined;
  const sheetOpts = typeof options.contactSheet === "object" ? options.contactSheet : undefined;
  if (loopOpts?.data) validateReviewData(input, { ...options.data, ...loopOpts.data });
  if (sheetOpts?.data) validateReviewData(input, { ...options.data, ...sheetOpts.data });
  const mod = asMediaModule(input, options);
  const clock = pixelClock(mod, options);
  const times = options.times?.length || options.sampleCount !== undefined
    ? resolveSampleTimes(clock.durationSeconds > 0, clock.totalFrames, clock.fps, 0, options)
    : Array.from({length: Math.max(1,clock.totalFrames)}, (_,i)=>i/clock.fps);
  const budget = options.budgetMs ?? Infinity;
  if (!(budget >= 0)) throw new RangeError("Invalid sampling budget");
  const started = Date.now();
  const expired = () => Date.now() - started >= budget;
  const craft = checkCraft(input, {...options, times}, expired);

  const shouldCheckLoop =
    options.loop !== false &&
    (options.loop !== undefined || mod.config?.temporal === "loop");
  const loop = shouldCheckLoop
    ? checkMediaLoopSeam(mod, {
        ...loopOpts,
        data: { ...options.data, ...loopOpts?.data },
      })
    : undefined;

  const contactSheet = options.contactSheet
    ? renderContactSheet(input, {
        ...(options.size ? { size: options.size } : {}),
        ...(options.width ? { width: options.width } : {}),
        ...(options.height ? { height: options.height } : {}),
        ...(options.fps ? { fps: options.fps } : {}),
        ...(options.routes ? { routes: options.routes } : {}),
        ...sheetOpts,
        data: { ...options.data, ...sheetOpts?.data },
      })
    : undefined;

  const loopOk = loop ? loop.ok : true;
  const pixels = options.pixels ? checkPixelFrames(pixelClock(mod, options), options.pixels) : undefined;
  const determinism = options.determinism
    ? (() => {
        const findings: string[] = [];
        const frames = [...new Set(times.map(t => Math.min(clock.totalFrames - 1, Math.round(t * clock.fps))))];
        const render = (frame:number) => renderTemplateFrame({...clock, frame}).html;
        const first: string[] = [];
        for (const frame of frames) {
          if (expired()) break;
          first.push(render(frame));
        }
        for (let i = first.length - 1; i >= 0 && !expired(); i--) {
          if (first[i] !== render(frames[i]!)) findings.push("HTML differed at frame " + frames[i]);
        }
        return { evidence: "rendered-html-replay" as const, findings };
      })()
    : undefined;
  const budgetExceeded = expired();
  const findings = [...craft.findings, ...checkIntent(craft.trajectories, options.expect ?? {})];
  if (options.motionChecks) findings.push(...detectMotion(craft.trajectories, Math.hypot(clock.width, clock.height)));
  if (budgetExceeded || craft.temporal.sampleCount !== times.length) findings.push({
    code:"OBSERVATION_GAP", severity:"error", source:"temporal",
    message:"Some requested frames could not be observed.", suggestion:"Check rendering at the requested times.",
  });
  for (const message of determinism?.findings ?? []) findings.push({
    code:"REPLAY_MISMATCH",severity:"error",source:"temporal",message,suggestion:"Remove ambient time or state from render.",
  });
  if (pixels) {
    const { firstGap, firstMismatch, id } = pixels;
    if (firstGap) findings.push({
      source: "pixels", severity: "error", code: "PIXEL_OBSERVATION_GAP",
      message: `Pixels "${id}" at frame ${firstGap.frame}: ${firstGap.reason}`,
      suggestion: "Render the same uniquely identified Pixels grid throughout the checked interval.",
    });
    if (firstMismatch) findings.push({
      source: "pixels", severity: "error", code: "PIXEL_INVARIANT_CHANGED",
      message: `Pixels "${id}" changed ${firstMismatch.field} at frame ${firstMismatch.frame}.`,
      suggestion: `Inspect the drawing at frames ${pixels.baselineFrame} and ${firstMismatch.frame}.`,
    });
  }
  return {
    ...craft,
    coverage: {planned: times.length, observed: craft.temporal.sampleCount, budgetExceeded},
    findings: findings.filter(f => !(f.severity === "warning" && options.acceptWarnings?.some(a=>a.entity === f.entity && a.code === f.code))),
    ok: !findings.some(f => f.severity === "error") && loopOk && (pixels?.ok ?? true),
    ...(pixels ? { pixels } : {}),
    ...(loop ? { loop } : {}),
    ...(contactSheet ? { contactSheet } : {}),
    ...(determinism ? { determinism } : {}),
  };
}
