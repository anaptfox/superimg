//! Pure TypeScript implementations (no WASM)

import type {
  RenderContext,
  AssetMeta,
  ImageRenderContext,
  SvgRenderContext,
  ImageStdlib,
  SvgStdlib,
  JsonObject,
  Timeline,
  ReportFact,
} from "@superimg/types";
import {
  createStaticStdlib as createBaseStdlib,
  getDirectorFactory,
  getTrackFactory,
  type StaticStdlib,
} from "../shared/stdlib.js";
import { getEdgeStdlib } from "../shared/stdlib-edge.js";
import { bindStdTiming } from "../shared/bind-std-timing.js";
import { createFrameTime, createTimeline } from "../shared/create-timeline.js";
import type { DirectorContext, DirectorInstrument } from "@superimg/stdlib/director";
import type { TrackInstrument } from "@superimg/stdlib/track";
import type { TrackSource } from "@superimg/types";
import type { IrInstrumentSink } from "../ir/instrument.js";

/**
 * Compute orientation flags from dimensions
 */
function computeOrientationFlags(width: number, height: number) {
  const aspectRatio = width / height;
  const isPortrait = aspectRatio < 1.0;
  const isLandscape = aspectRatio > 1.0;
  const isSquare = aspectRatio > 0.9 && aspectRatio < 1.1;
  return { aspectRatio, isPortrait, isLandscape, isSquare };
}

function createImageStdlib(baseStdlib: StaticStdlib, scale: number): ImageStdlib {
  const {
    oscillate: _oscillate,
    loop: _loop,
    pingpong: _pingpong,
    wiggle: _wiggle,
    mergeMotion: _mergeMotion,
    ...still
  } = baseStdlib;

  return {
    ...still,
    px: (value: number) => `${value * scale}px`,
    scale,
  } as ImageStdlib;
}

export interface CreateRenderContextOptions {
  data?: Record<string, unknown>;
  assets?: Record<string, AssetMeta>;
  assetResolver?: (filename: string) => string;
  designWidth?: number;
  /** Internal IR instrumentation (not author-facing). */
  instrument?: IrInstrumentSink;
  sceneId?: string;
  sceneIndex?: number;
  sceneStartFrame?: number;
}

/**
 * Create a RenderContext from parameters
 */
export function createRenderContext(
  frame: number,
  fps: number,
  totalFrames: number,
  width: number,
  height: number,
  data: Record<string, unknown> = {},
  assets: Record<string, AssetMeta> = {},
  assetResolver?: (filename: string) => string,
  designWidth?: number,
  instrument?: IrInstrumentSink,
  sceneMeta?: { sceneId?: string; sceneIndex?: number; sceneStartFrame?: number },
  baseStdlib: StaticStdlib = createBaseStdlib(),
  measureText?: RenderContext["measureText"],
  timelineOverride?: Timeline,
  loop = false,
  report: ReportFact = ignoreFact,
  reducedMotion?: boolean,
): RenderContext {
  const timeline = timelineOverride ?? createTimeline(frame, fps, totalFrames);
  const resolvedFrame = timeline.frame;
  const timeSeconds = timeline.seconds;
  const { aspectRatio, isPortrait, isLandscape, isSquare } =
    computeOrientationFlags(width, height);

  const scale = designWidth ? width / designWidth : 1;
  const sceneId = sceneMeta?.sceneId ?? instrument?.sceneId ?? "default";
  const sceneStartFrame = sceneMeta?.sceneStartFrame ?? instrument?.sceneStartFrame ?? 0;

  const directorInstrument: DirectorInstrument | undefined = instrument
    ? {
        strictIds: instrument.strictIds === true,
        sceneId,
        frame: resolvedFrame,
        sceneStartFrame,
        totalFrames,
        ...(instrument.onDirector ? { onDirector: instrument.onDirector } : {}),
        ...(instrument.onMotion ? { onMotion: instrument.onMotion } : {}),
        ...(instrument.onIssue ? { onIssue: instrument.onIssue } : {}),
      }
    : undefined;

  const trackInstrument: TrackInstrument | undefined = instrument
    ? {
        strictIds: instrument.strictIds === true,
        sceneId,
        frame: resolvedFrame,
        sceneStartFrame,
        totalFrames,
        ...(instrument.onTrack ? { onTrack: instrument.onTrack } : {}),
        ...(instrument.onIssue ? { onIssue: instrument.onIssue } : {}),
      }
    : undefined;

  const directorCtx: DirectorContext & { readonly reducedMotion?: boolean } = {
    timeline,
    fps,
    ...(directorInstrument ? { instrument: directorInstrument } : {}),
    ...(reducedMotion !== undefined ? { reducedMotion } : {}),
  };
  const timedStdlib = bindStdTiming(
    baseStdlib,
    {
      fps,
      frame: resolvedFrame,
      totalFrames,
      progress: timeline.progress,
      timeSeconds: timeline.seconds,
      durationSeconds: timeline.durationSeconds,
    },
    scale,
    instrument,
  );

  return {
    std: timedStdlib,
    ...(measureText !== undefined ? { measureText } : {}),

    time: createFrameTime(loop && timelineOverride && timeline.seconds === timeline.durationSeconds ? 0 : frame, fps, totalFrames, loop),
    timeline,
    state: undefined,
    history: noState,
    report,
    director: (phases, opts) => {
      const createDirectorFn = getDirectorFactory(baseStdlib);
      if (!createDirectorFn) {
        throw new Error(
          'SuperImg stdlib capability "director" was not prepared. Load templates through Player/createRenderPlan before rendering.',
        );
      }
      return createDirectorFn(directorCtx, phases, opts);
    },
    track: (source: TrackSource) => {
      const createTrackFn = getTrackFactory(baseStdlib);
      if (!createTrackFn) {
        throw new Error(
          'SuperImg stdlib capability "track" was not prepared. Load templates through Player/createRenderPlan before rendering.',
        );
      }
      return createTrackFn(timeline, source, trackInstrument);
    },

    // Global position
    globalFrame: resolvedFrame,
    globalTimeSeconds: timeSeconds,
    totalFrames,
    totalDurationSeconds: timeline.durationSeconds,

    // Scene metadata
    sceneIndex: sceneMeta?.sceneIndex ?? 0,
    sceneId,

    // Video info
    fps,
    isFinite: true,

    // Dimensions
    width,
    height,
    aspectRatio,
    isPortrait,
    isLandscape,
    isSquare,

    // Data
    data: data as JsonObject,

    // Assets
    assets,

    // Asset resolver
    asset: assetResolver ?? ((filename) => filename),

    // CSS viewport
    cssViewport: {
      width,
      height,
      devicePixelRatio: 1,
    },

    ...(reducedMotion !== undefined ? { reducedMotion } : {}),
  };
}

export interface PreparedRenderContextOptions<TData = Record<string, unknown>> {
  readonly width: number;
  readonly height: number;
  /** Frames per second (default `30`). */
  readonly fps?: number;
  /** Zero-based frame index. Derived from `timeSeconds * fps` when omitted. */
  readonly frame?: number;
  /** Exact scene-local time in seconds. Overrides `timeline.seconds` when provided. */
  readonly timeSeconds?: number;
  /** Total timeline frames (default derived from `durationSeconds * fps`, or `max(1, frame + 1)`). */
  readonly totalFrames?: number;
  /** Total timeline duration in seconds (default `8` when neither `totalFrames` nor `durationSeconds` is given). */
  readonly durationSeconds?: number;
  readonly data?: TData;
  readonly assets?: Record<string, AssetMeta>;
  readonly assetResolver?: (filename: string) => string;
  readonly designWidth?: number;
  readonly measureText?: RenderContext["measureText"];
  readonly loop?: boolean;
  readonly reducedMotion?: boolean;
  readonly sceneId?: string;
  readonly sceneIndex?: number;
  readonly sceneStartFrame?: number;
  readonly report?: ReportFact;
  /** Optional custom prepared stdlib; defaults to `getEdgeStdlib()` (director + track ready). */
  readonly preparedStdlib?: StaticStdlib;
}

/**
 * Create a `RenderContext` with `ctx.director()`, `ctx.track()`, and all sync
 * stdlib capabilities pre-wired out of the box (no manual stdlib preparation).
 */
export function createPreparedRenderContext<TData = Record<string, unknown>>(
  options: PreparedRenderContextOptions<TData>,
): RenderContext<TData> {
  const fps = options.fps ?? 30;
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new RangeError("createPreparedRenderContext: fps must be a positive finite number");
  }
  const timeSeconds =
    options.timeSeconds !== undefined
      ? Math.max(0, options.timeSeconds)
      : Math.max(0, (options.frame ?? 0) / fps);
  const frame =
    options.frame !== undefined
      ? Math.max(0, Math.round(options.frame))
      : Math.max(0, Math.round(timeSeconds * fps));
  const durationSeconds =
    options.durationSeconds !== undefined
      ? options.durationSeconds
      : options.totalFrames !== undefined
        ? options.totalFrames / fps
        : Math.max(8, timeSeconds + 1 / fps);
  const totalFrames =
    options.totalFrames !== undefined
      ? Math.max(1, Math.round(options.totalFrames))
      : Math.max(1, Math.round(durationSeconds * fps));

  const timelineOverride: Timeline | undefined =
    options.timeSeconds !== undefined
      ? {
          frame,
          fps,
          seconds: timeSeconds,
          durationSeconds,
          totalFrames,
          progress: durationSeconds > 0 ? Math.max(0, Math.min(1, timeSeconds / durationSeconds)) : 0,
        }
      : undefined;

  return createRenderContext(
    frame,
    fps,
    totalFrames,
    options.width,
    options.height,
    (options.data ?? {}) as Record<string, unknown>,
    options.assets ?? {},
    options.assetResolver,
    options.designWidth,
    undefined,
    options.sceneId !== undefined || options.sceneIndex !== undefined || options.sceneStartFrame !== undefined
      ? {
          ...(options.sceneId !== undefined ? { sceneId: options.sceneId } : {}),
          ...(options.sceneIndex !== undefined ? { sceneIndex: options.sceneIndex } : {}),
          ...(options.sceneStartFrame !== undefined ? { sceneStartFrame: options.sceneStartFrame } : {}),
        }
      : undefined,
    options.preparedStdlib ?? getEdgeStdlib(),
    options.measureText,
    timelineOverride,
    options.loop ?? false,
    options.report ?? ignoreFact,
    options.reducedMotion,
  ) as RenderContext<TData>;
}

const ignoreFact: ReportFact = () => {};
const noState = () => undefined;

export interface StaticContextOptions {
  report?: ReportFact;
  data?: Record<string, unknown>;
  assets?: Record<string, AssetMeta>;
  assetResolver?: (filename: string) => string;
  designWidth?: number;
  measureText?: RenderContext["measureText"];
  preparedStdlib?: StaticStdlib;
  reducedMotion?: boolean;
}

export function createImageRenderContext(
  width: number,
  height: number,
  options: StaticContextOptions = {}
): ImageRenderContext {
  const { aspectRatio, isPortrait, isLandscape, isSquare } =
    computeOrientationFlags(width, height);
  const scale = options.designWidth ? width / options.designWidth : 1;

  return {
    report: options.report ?? ignoreFact,
    std: createImageStdlib(options.preparedStdlib ?? createBaseStdlib(), scale),
    ...(options.measureText !== undefined ? { measureText: options.measureText } : {}),
    width,
    height,
    aspectRatio,
    isPortrait,
    isLandscape,
    isSquare,
    data: (options.data ?? {}) as JsonObject,
    assets: options.assets ?? {},
    asset: options.assetResolver ?? ((filename) => filename),
    ...(options.reducedMotion !== undefined ? { reducedMotion: options.reducedMotion } : {}),
  };
}

export interface SvgContextOptions extends StaticContextOptions {
  duration?: number;
}

export function createSvgRenderContext(
  width: number,
  height: number,
  options: SvgContextOptions = {}
): SvgRenderContext {
  const base = createImageRenderContext(width, height, options);
  return {
    ...base,
    std: base.std as SvgStdlib,
    ...(options.duration !== undefined ? { duration: options.duration } : {}),
  };
}
