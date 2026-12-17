//! Composable, parallel-safe programmatic Node primitives designed to wrap cleanly
//! around any host job queue (Krewe, Workbench, worker pools) without imposing a queue.
//! Every primitive supports `AbortSignal` cancellation and structured `onProgress` reporting.

import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { resolveRuntimeTemplateInfo } from "@superimg/core";
import { createRuntime, prepareRuntimeReport, render as runtimeRender } from "@superimg/core/runtime";
import type {
  EncodingOptions,
  ExportProgressEvent,
  ExportableMedia,
  JsonObject,
  Runtime,
} from "@superimg/types";
import { loadProjectConfig, type SuperImgProjectConfig } from "../config/index.js";
import { createNodeRuntimeAdapter } from "../runtime/adapter.js";
import {
  exportNodeMedia,
  type ExportNodeMediaInput,
  type ExportNodeMediaResult,
} from "./export.js";
import { findProjectRoot } from "./find-project-root.js";
import { applyDestinationTarget } from "./for-target.js";
import { writeFileAtomic } from "./png.js";
import { normalizeProjectRoot } from "./project.js";
import {
  captureQaStrip,
  type CaptureQaStripOptions,
  type CaptureQaStripResult,
} from "./qa-strip-capture.js";
import { loadNodeMediaValue } from "./source.js";
import {
  checkNodeSource,
  type CheckNodeSourceInput,
  type CheckReport,
} from "./source-check.js";

export type NodeProgressPhase =
  | "prepare"
  | "render"
  | "encode"
  | "verify"
  | "compose"
  | "complete";

export interface NodeProgressEvent {
  readonly frame: number;
  readonly totalFrames: number;
  readonly phase: NodeProgressPhase;
  readonly editionId?: string;
  readonly renditionId?: string;
}

export type NodeProgressCallback = (
  progress: NodeProgressEvent,
) => void | Promise<void>;

async function emitProgress(
  callback: NodeProgressCallback | undefined,
  event: NodeProgressEvent,
): Promise<void> {
  if (!callback) return;
  try {
    await callback(event);
  } catch {
    // Observer failures never abort rendering or verification.
  }
}

function inferProjectRoot(source: string, explicitRoot?: string): string {
  if (explicitRoot !== undefined) return normalizeProjectRoot(explicitRoot);
  try {
    return normalizeProjectRoot(findProjectRoot(dirname(resolve(source))));
  } catch {
    return normalizeProjectRoot(dirname(resolve(source)));
  }
}

function mimeForFormat(format: "png" | "jpeg" | "webp" | "svg"): string {
  switch (format) {
    case "jpeg": return "image/jpeg";
    case "webp": return "image/webp";
    case "svg": return "image/svg+xml";
    default: return "image/png";
  }
}

function mapExportProgress(event: ExportProgressEvent): NodeProgressEvent | undefined {
  const editionId = event.item?.editionId;
  const renditionId = event.item?.renditionId;
  if (event.item !== undefined) {
    const totalFrames = event.work?.unit === "frames" ? (event.work.total ?? 1) : 1;
    const frame = event.work?.unit === "frames" ? event.work.completed : 0;
    const phase: NodeProgressPhase =
      event.state === "started"
        ? "prepare"
        : event.state === "succeeded"
          ? "complete"
          : "render";
    return {
      frame,
      totalFrames,
      phase,
      ...(editionId !== undefined ? { editionId } : {}),
      ...(renditionId !== undefined ? { renditionId } : {}),
    };
  }
  if (event.state === "started") {
    return { frame: 0, totalFrames: event.work?.total ?? 1, phase: "prepare" };
  }
  if (event.state === "succeeded") {
    const total = event.work?.total ?? 1;
    return { frame: total, totalFrames: total, phase: "complete" };
  }
  return undefined;
}

export interface ExportMediaInput extends Omit<ExportNodeMediaInput, "projectRoot" | "onProgress"> {
  /** Project root (defaults to nearest config/package root above `source`). */
  readonly projectRoot?: string;
  /** Structured progress callback (`{ frame, totalFrames, phase, editionId }`). */
  readonly onProgress?: NodeProgressCallback;
  /** Optional raw runtime progress observer for low-level stage events. */
  readonly onRawProgress?: ExportNodeMediaInput["onProgress"];
}

/**
 * Programmatically export one media source with structured `{ frame, totalFrames, phase, editionId }`
 * progress events and `AbortSignal` cancellation. Safe to run in parallel across editions/workers.
 */
export async function exportMedia(
  input: ExportMediaInput,
): Promise<ExportNodeMediaResult> {
  const { projectRoot: explicitRoot, onProgress, onRawProgress, ...rest } = input;
  const projectRoot = inferProjectRoot(input.source, explicitRoot);
  return exportNodeMedia({
    ...rest,
    projectRoot,
    ...(onProgress || onRawProgress
      ? {
          onProgress: async (rawEvent) => {
            if (onRawProgress) {
              try {
                await onRawProgress(rawEvent);
              } catch {
                // Observer errors never break export.
              }
            }
            if (onProgress) {
              const mapped = mapExportProgress(rawEvent);
              if (mapped) await emitProgress(onProgress, mapped);
            }
          },
        }
      : {}),
  });
}

export interface RenderStillInput {
  readonly projectRoot?: string;
  /** Route ID, slug, or path to `*.media.ts`. */
  readonly source: string;
  readonly for?: string;
  readonly edition?: string;
  readonly variant?: string;
  readonly entry?: string;
  readonly data?: Record<string, unknown>;
  /** Frame or timestamp (`0`, `"2.5s"`, `"120f"`, `"500ms"`). Defaults to `"0f"`. */
  readonly at?: number | `${number}s` | `${number}ms` | `${number}f`;
  /** Output format (default: `"png"`). */
  readonly format?: "png" | "jpeg" | "webp" | "svg";
  readonly encoding?: Omit<EncodingOptions, "format">;
  /** Optional file path to write the rendered still atomically. */
  readonly outputPath?: string;
  readonly projectConfig?: SuperImgProjectConfig;
  readonly stateDir?: string;
  /** Optional warm Runtime to reuse across calls (caller retains disposal ownership). */
  readonly runtime?: Runtime;
  readonly signal?: AbortSignal;
  readonly onProgress?: NodeProgressCallback;
}

export interface RenderStillResult {
  readonly bytes: Uint8Array;
  readonly mimeType: string;
  readonly width: number;
  readonly height: number;
  readonly frame: number;
  readonly editionId?: string;
  readonly outputPath?: string;
}

function parseFrameIndex(
  at: RenderStillInput["at"],
  fps: number,
  totalFrames: number,
): number {
  if (at === undefined) return 0;
  let frame = 0;
  if (typeof at === "number") {
    frame = Math.round(at * fps);
  } else if (at.endsWith("f")) {
    frame = Math.trunc(Number(at.slice(0, -1)));
  } else if (at.endsWith("ms")) {
    frame = Math.round((Number(at.slice(0, -2)) / 1000) * fps);
  } else if (at.endsWith("s")) {
    frame = Math.round(Number(at.slice(0, -1)) * fps);
  }
  return Math.max(0, Math.min(Math.max(0, totalFrames - 1), Number.isFinite(frame) ? frame : 0));
}

/**
 * Programmatically render a single still frame (PNG, JPEG, WebP, or SVG) with
 * `AbortSignal` and `onProgress` support. Stateless and parallel-safe.
 */
export async function renderStill(
  input: RenderStillInput,
): Promise<RenderStillResult> {
  input.signal?.throwIfAborted();
  const projectRoot = inferProjectRoot(input.source, input.projectRoot);
  const effectiveConfig: SuperImgProjectConfig =
    input.projectConfig !== undefined
      ? input.projectConfig
      : (await loadProjectConfig(projectRoot)).config;
  const stateDir = input.stateDir ?? effectiveConfig.stateDir ?? ".superimg";

  const loadedBase = await loadNodeMediaValue(projectRoot, input.source, {
    projectConfig: effectiveConfig,
    stateDir,
    ...(input.signal ? { signal: input.signal } : {}),
  });
  const { loaded, edition } = applyDestinationTarget(loadedBase, input.for, input.edition);
  if (loaded.value.kind === "interactive") {
    throw Object.assign(
      new Error("Interactive media cannot be rendered via renderStill()"),
      { code: "INTERACTIVE_ARTIFACT_UNSUPPORTED" },
    );
  }

  await emitProgress(input.onProgress, {
    frame: 0,
    totalFrames: 1,
    phase: "prepare",
    ...(edition !== undefined ? { editionId: edition } : {}),
  });

  const entryId = input.entry ?? loaded.snapshot?.entries[0]?.id;
  const selection = {
    providers: "skip" as const,
    ...(entryId !== undefined ? { entryId } : {}),
    ...(input.data !== undefined ? { data: input.data as JsonObject } : {}),
    ...(input.variant !== undefined ? { variantId: input.variant } : {}),
    ...(edition !== undefined ? { editionId: edition } : {}),
  };

  const ownRuntime = input.runtime === undefined;
  const runtime = input.runtime ?? createRuntime(createNodeRuntimeAdapter());
  try {
    const prepared = await prepareRuntimeReport(runtime, loaded.value, selection);
    const resolved = prepared.analysis.selections[0];
    if (prepared.analysis.selections.length !== 1 || resolved === undefined) {
      throw Object.assign(
        new Error(prepared.analysis.findings[0]?.message ?? "renderStill() requires exactly one media selection"),
        { code: prepared.analysis.findings[0]?.code ?? "UNSUPPORTED_SELECTION" },
      );
    }

    const info = resolveRuntimeTemplateInfo(resolved.media, { data: resolved.data });
    const format = input.format ?? "png";
    const at = input.at ?? "0f";
    const frameIndex = parseFrameIndex(at, info.fps, info.totalFrames);

    input.signal?.throwIfAborted();
    const rendered = await runtimeRender(
      runtime,
      loaded.value as ExportableMedia,
      {
        ...selection,
        as: format,
        at,
        ...(input.encoding !== undefined
          ? { encoding: input.encoding }
          : resolved.media.medium === "svg"
            ? {}
            : { encoding: { capture: { dpr: 1 } } }),
        ...(input.signal ? { signal: input.signal } : {}),
      },
      prepared,
    );
    const bytes = await rendered.bytes();

    await emitProgress(input.onProgress, {
      frame: 1,
      totalFrames: 1,
      phase: "render",
      ...(edition !== undefined ? { editionId: edition } : {}),
    });

    let outputPath: string | undefined;
    if (input.outputPath !== undefined) {
      outputPath = resolve(input.outputPath);
      await writeFileAtomic(outputPath, bytes);
    }

    await emitProgress(input.onProgress, {
      frame: 1,
      totalFrames: 1,
      phase: "complete",
      ...(edition !== undefined ? { editionId: edition } : {}),
    });

    return Object.freeze({
      bytes,
      mimeType: mimeForFormat(format),
      width: info.width,
      height: info.height,
      frame: frameIndex,
      ...(edition !== undefined ? { editionId: edition } : {}),
      ...(outputPath !== undefined ? { outputPath } : {}),
    });
  } finally {
    if (ownRuntime) await runtime.dispose();
  }
}

export interface RenderStripInput extends CaptureQaStripOptions {
  /** Route ID, slug, or path to `*.media.ts`. */
  readonly source: string;
}

/**
 * Programmatically render a multi-scale + greyscale Visual QA strip with
 * `AbortSignal` and `onProgress` support. Stateless and parallel-safe.
 */
export async function renderStrip(
  input: RenderStripInput,
): Promise<CaptureQaStripResult> {
  const { source, ...options } = input;
  return captureQaStrip(source, options);
}

export interface VerifyFilmInput extends Omit<CheckNodeSourceInput, "source"> {
  /** Route ID, slug, or path to `*.media.ts`. */
  readonly source: string;
  readonly onProgress?: NodeProgressCallback;
}

/**
 * Programmatically verify a film source (contract checks, craft rules, cold-read,
 * and optional audio loudness) with `AbortSignal` and `onProgress` support.
 */
export async function verifyFilm(
  input: VerifyFilmInput,
): Promise<CheckReport> {
  input.signal?.throwIfAborted();
  const { onProgress, ...checkInput } = input;
  const editionId = input.editionId;

  await emitProgress(onProgress, {
    frame: 0,
    totalFrames: 1,
    phase: "prepare",
    ...(editionId !== undefined ? { editionId } : {}),
  });
  await emitProgress(onProgress, {
    frame: 0,
    totalFrames: 1,
    phase: "verify",
    ...(editionId !== undefined ? { editionId } : {}),
  });

  const report = await checkNodeSource(checkInput);

  await emitProgress(onProgress, {
    frame: 1,
    totalFrames: 1,
    phase: "complete",
    ...(editionId !== undefined ? { editionId } : {}),
  });
  return report;
}

export interface RenderedChunkFrame {
  readonly frame: number;
  readonly seconds: number;
  readonly bytes: Uint8Array;
  readonly outputPath?: string;
}

export interface RenderFrameRangeInput {
  readonly projectRoot?: string;
  /** Route ID, slug, or path to `*.media.ts`. */
  readonly source: string;
  /** Inclusive 0-indexed start frame. */
  readonly fromFrame: number;
  /** Exclusive end frame (clamped to `totalFrames`). */
  readonly toFrame: number;
  /** Frame increment (default: 1). */
  readonly step?: number;
  readonly for?: string;
  readonly edition?: string;
  readonly variant?: string;
  readonly entry?: string;
  readonly data?: Record<string, unknown>;
  /** Output image format per frame (default: `"png"`). */
  readonly format?: "png" | "jpeg" | "webp";
  readonly encoding?: Omit<EncodingOptions, "format">;
  /** Optional directory to write numbered frames (`frame-000000.<ext>`) atomically. */
  readonly outputDir?: string;
  /** Optional streaming callback invoked as each frame completes. */
  readonly onFrame?: (frame: RenderedChunkFrame) => void | Promise<void>;
  /**
   * Retain rendered frame bytes in `result.frames`.
   * Defaults to `true` when neither `outputDir` nor `onFrame` is set, otherwise `false`.
   */
  readonly collectBytes?: boolean;
  readonly projectConfig?: SuperImgProjectConfig;
  readonly stateDir?: string;
  /** Optional warm Runtime to reuse across chunks (caller retains disposal ownership). */
  readonly runtime?: Runtime;
  readonly signal?: AbortSignal;
  readonly onProgress?: NodeProgressCallback;
}

export interface RenderFrameRangeResult {
  readonly fromFrame: number;
  readonly toFrame: number;
  readonly totalFrames: number;
  readonly renderedCount: number;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly editionId?: string;
  readonly frames: readonly RenderedChunkFrame[];
}

/**
 * Stateless frame-range chunk renderer for parallel host worker pools.
 * Renders frames `[fromFrame, toFrame)` with zero shared locks, atomic per-frame writes,
 * live `onProgress`, and `AbortSignal` cancellation.
 */
export async function renderFrameRange(
  input: RenderFrameRangeInput,
): Promise<RenderFrameRangeResult> {
  input.signal?.throwIfAborted();
  if (!Number.isInteger(input.fromFrame) || input.fromFrame < 0) {
    throw new RangeError(`fromFrame must be a non-negative integer (got ${input.fromFrame})`);
  }
  if (!Number.isInteger(input.toFrame) || input.toFrame < input.fromFrame) {
    throw new RangeError(`toFrame must be an integer >= fromFrame (got ${input.toFrame})`);
  }
  const step = input.step ?? 1;
  if (!Number.isInteger(step) || step <= 0) {
    throw new RangeError(`step must be a positive integer (got ${step})`);
  }

  const projectRoot = inferProjectRoot(input.source, input.projectRoot);
  const effectiveConfig: SuperImgProjectConfig =
    input.projectConfig !== undefined
      ? input.projectConfig
      : (await loadProjectConfig(projectRoot)).config;
  const stateDir = input.stateDir ?? effectiveConfig.stateDir ?? ".superimg";

  const loadedBase = await loadNodeMediaValue(projectRoot, input.source, {
    projectConfig: effectiveConfig,
    stateDir,
    ...(input.signal ? { signal: input.signal } : {}),
  });
  const { loaded, edition } = applyDestinationTarget(loadedBase, input.for, input.edition);
  if (loaded.value.kind === "interactive") {
    throw Object.assign(
      new Error("Interactive media cannot be rendered via renderFrameRange()"),
      { code: "INTERACTIVE_ARTIFACT_UNSUPPORTED" },
    );
  }

  const entryId = input.entry ?? loaded.snapshot?.entries[0]?.id;
  const selection = {
    providers: "skip" as const,
    ...(entryId !== undefined ? { entryId } : {}),
    ...(input.data !== undefined ? { data: input.data as JsonObject } : {}),
    ...(input.variant !== undefined ? { variantId: input.variant } : {}),
    ...(edition !== undefined ? { editionId: edition } : {}),
  };

  const ownRuntime = input.runtime === undefined;
  const runtime = input.runtime ?? createRuntime(createNodeRuntimeAdapter());
  try {
    const prepared = await prepareRuntimeReport(runtime, loaded.value, selection);
    const resolved = prepared.analysis.selections[0];
    if (prepared.analysis.selections.length !== 1 || resolved === undefined) {
      throw Object.assign(
        new Error(prepared.analysis.findings[0]?.message ?? "renderFrameRange() requires exactly one media selection"),
        { code: prepared.analysis.findings[0]?.code ?? "UNSUPPORTED_SELECTION" },
      );
    }

    const info = resolveRuntimeTemplateInfo(resolved.media, { data: resolved.data });
    const clampedFrom = Math.min(input.fromFrame, info.totalFrames);
    const clampedTo = Math.min(input.toFrame, info.totalFrames);
    const frameIndices: number[] = [];
    for (let f = clampedFrom; f < clampedTo; f += step) {
      frameIndices.push(f);
    }

    const format = input.format ?? "png";
    const outDir = input.outputDir !== undefined ? resolve(input.outputDir) : undefined;
    if (outDir !== undefined) mkdirSync(outDir, { recursive: true });
    const shouldCollect = input.collectBytes ?? (outDir === undefined && input.onFrame === undefined);

    await emitProgress(input.onProgress, {
      frame: 0,
      totalFrames: frameIndices.length,
      phase: "prepare",
      ...(edition !== undefined ? { editionId: edition } : {}),
    });

    const frames: RenderedChunkFrame[] = [];
    for (let i = 0; i < frameIndices.length; i += 1) {
      input.signal?.throwIfAborted();
      const frameIndex = frameIndices[i]!;
      const rendered = await runtimeRender(
        runtime,
        loaded.value as ExportableMedia,
        {
          ...selection,
          as: format,
          at: `${frameIndex}f`,
          ...(input.encoding !== undefined
            ? { encoding: input.encoding }
            : resolved.media.medium === "svg"
              ? {}
              : { encoding: { capture: { dpr: 1 } } }),
          ...(input.signal ? { signal: input.signal } : {}),
        },
        prepared,
      );
      const bytes = await rendered.bytes();
      let outputPath: string | undefined;
      if (outDir !== undefined) {
        const ext = format === "jpeg" ? "jpg" : format;
        outputPath = join(outDir, `frame-${String(frameIndex).padStart(6, "0")}.${ext}`);
        await writeFileAtomic(outputPath, bytes);
      }
      const chunkFrame: RenderedChunkFrame = Object.freeze({
        frame: frameIndex,
        seconds: frameIndex / info.fps,
        bytes,
        ...(outputPath !== undefined ? { outputPath } : {}),
      });
      if (input.onFrame) {
        await input.onFrame(chunkFrame);
      }
      if (shouldCollect) {
        frames.push(chunkFrame);
      }
      await emitProgress(input.onProgress, {
        frame: i + 1,
        totalFrames: frameIndices.length,
        phase: "render",
        ...(edition !== undefined ? { editionId: edition } : {}),
      });
    }

    await emitProgress(input.onProgress, {
      frame: frameIndices.length,
      totalFrames: frameIndices.length,
      phase: "complete",
      ...(edition !== undefined ? { editionId: edition } : {}),
    });

    return Object.freeze({
      fromFrame: clampedFrom,
      toFrame: clampedTo,
      totalFrames: info.totalFrames,
      renderedCount: frameIndices.length,
      width: info.width,
      height: info.height,
      fps: info.fps,
      ...(edition !== undefined ? { editionId: edition } : {}),
      frames: Object.freeze(frames),
    });
  } finally {
    if (ownRuntime) await runtime.dispose();
  }
}
