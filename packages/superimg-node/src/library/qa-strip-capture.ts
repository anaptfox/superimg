//! Programmatic Visual QA strip capture (compile -> resolve().cues/phases -> render -> cold-read f:0 -> 540/180/greyscale PNG).

import { basename, dirname, join, resolve } from "node:path";
import { normalizeCues, resolveRuntimeTemplateInfo } from "@superimg/core";
import { createRuntime, prepareRuntimeReport, render } from "@superimg/core/runtime";
import type { JsonObject, Runtime } from "@superimg/types";
import { loadProjectConfig, type SuperImgProjectConfig } from "../config/index.js";
import { createNodeRuntimeAdapter } from "../runtime/adapter.js";
import { loadCascadingConfig } from "./config-loader.js";
import { findProjectRoot } from "./find-project-root.js";
import { applyDestinationTarget } from "./for-target.js";
import { derivePhasesFromIR } from "./ir-phases.js";
import { writeFileAtomic } from "./png.js";
import { computeMediaRoute, normalizeProjectRoot, type MediaRouteMeta } from "./project.js";
import {
  analyzeColdReadFrame,
  renderQaStrip,
  selectSemanticStripBeats,
  selectTransitionBurstBeats,
  type ColdReadFinding,
  type ColdReadMetrics,
  type QaSafeArea,
  type QaStripBeat,
} from "./qa-strip.js";
import { loadNodeMediaValue } from "./source.js";
import { evaluatePreparedSourceIR } from "./source-evaluate.js";

export interface CaptureQaStripOptions {
  /** Project root (defaults to nearest package/config root above `entryPath`). */
  readonly projectRoot?: string;
  /** In-memory project config (skips reading `superimg.config.*` from disk). */
  readonly projectConfig?: SuperImgProjectConfig;
  /** State directory relative to projectRoot (default: `projectConfig?.stateDir ?? ".superimg"`). */
  readonly stateDir?: string;
  /** Destination ID or `WIDTHxHEIGHT`. */
  readonly for?: string;
  readonly entry?: string;
  readonly variant?: string;
  readonly edition?: string;
  readonly data?: Record<string, unknown>;
  /** Beat selection strategy: `"auto"` (Frame 0 + `resolve().cues` + phases), `"cues"`, `"phases"`, `"transitions"` (`±0.4s` @ 5fps burst), or `"uniform"`. */
  readonly sample?: "auto" | "cues" | "phases" | "transitions" | "uniform";
  /** Half-window in seconds for `sample: "transitions"` bursts (default: 0.4). */
  readonly burstWindowSeconds?: number;
  /** Frame rate inside each `sample: "transitions"` burst window (default: 5). */
  readonly burstFps?: number;
  /** Optional explicit transition timestamps in seconds for `sample: "transitions"`. */
  readonly aroundSeconds?: readonly number[];
  /** Frame range for `"uniform"` sampling. */
  readonly fromFrame?: number;
  readonly toFrame?: number;
  readonly step?: number;
  /** Max beats for semantic auto-sampling (default: 16). */
  readonly maxBeats?: number;
  /** Primary preview width in px (default: 540). */
  readonly primaryWidth?: number;
  /** Mobile thumb color & greyscale width in px (default: 180). */
  readonly thumbWidth?: number;
  /** Include 180px greyscale luminance panel (default: true). */
  readonly greyscale?: boolean;
  /** Cards per row (default: 2). */
  readonly cols?: number;
  /** Overlay safe-zone reticle from `safeArea` / config defaults. */
  readonly safeZone?: boolean;
  readonly safeArea?: QaSafeArea;
  /** Frame index evaluated for cold-read metrics (default: 0). */
  readonly coldReadFrame?: number;
  /** Explicit output file path for the PNG (overrides `outputDir`). */
  readonly outputPath?: string;
  /** Output directory for the PNG (defaults to `<projectRoot>/<stateDir>/inspect/<routeId>/`). */
  readonly outputDir?: string;
  /** Set `false` to return `pngBuffer` without writing to disk (default: true). */
  readonly writeFile?: boolean;
  /** Optional warm Runtime to reuse across multiple captures (caller retains disposal ownership). */
  readonly runtime?: Runtime;
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: {
    readonly frame: number;
    readonly totalFrames: number;
    readonly phase: "prepare" | "render" | "compose" | "complete";
    readonly editionId?: string;
  }) => void | Promise<void>;
}

export interface CaptureQaStripResult {
  readonly pngPath?: string;
  readonly pngBuffer: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly columns: number;
  readonly beats: readonly QaStripBeat[];
  readonly frames: readonly number[];
  readonly coldRead?: ColdReadMetrics;
  readonly coldReadFindings: readonly ColdReadFinding[];
  readonly config: {
    readonly width: number;
    readonly height: number;
    readonly fps: number;
    readonly duration: number;
    readonly totalFrames: number;
  };
  readonly route: MediaRouteMeta;
}

/**
 * Programmatically capture a multi-scale + greyscale QA strip (540px color + 180px color + 180px greyscale)
 * with semantic beat selection from `resolve().cues` / director phases and Frame 0 cold-read verification.
 */
export async function captureQaStrip(
  entryPathOrSelector: string,
  options: CaptureQaStripOptions = {},
): Promise<CaptureQaStripResult> {
  options.signal?.throwIfAborted();
  const projectRoot = normalizeProjectRoot(
    options.projectRoot ??
      (() => {
        try {
          return findProjectRoot(dirname(resolve(entryPathOrSelector)));
        } catch {
          return dirname(resolve(entryPathOrSelector));
        }
      })(),
  );

  const effectiveConfig: SuperImgProjectConfig =
    options.projectConfig !== undefined
      ? options.projectConfig
      : (await loadProjectConfig(projectRoot)).config;

  const stateDir = options.stateDir ?? effectiveConfig.stateDir ?? ".superimg";
  const loadedBase = await loadNodeMediaValue(projectRoot, entryPathOrSelector, {
    projectConfig: effectiveConfig,
    stateDir,
    ...(options.signal ? { signal: options.signal } : {}),
  });
  const { loaded, edition } = applyDestinationTarget(loadedBase, options.for, options.edition);
  const media = loaded.value;
  if (media.kind === "interactive") {
    throw Object.assign(
      new Error("Interactive media cannot produce deterministic QA strip captures"),
      { code: "INTERACTIVE_ARTIFACT_UNSUPPORTED" },
    );
  }

  const route = computeMediaRoute(loaded.source.relativePath, effectiveConfig.mediaDir);
  const cascading = await loadCascadingConfig(loaded.source.templatePath, projectRoot);
  const entryId = options.entry ?? loaded.snapshot?.entries[0]?.id;
  const renderSelection = {
    providers: "skip" as const,
    ...(entryId === undefined ? {} : { entryId }),
    ...(options.data === undefined ? {} : { data: options.data as JsonObject }),
    ...(options.variant === undefined ? {} : { variantId: options.variant }),
    ...(edition === undefined ? {} : { editionId: edition }),
  };

  const ownRuntime = options.runtime === undefined;
  const runtime = options.runtime ?? createRuntime(createNodeRuntimeAdapter());

  try {
    const prepared = await prepareRuntimeReport(runtime, loaded.value, renderSelection);
    const resolved = prepared.analysis.selections[0];
    if (prepared.analysis.selections.length !== 1 || resolved === undefined) {
      throw Object.assign(
        new Error(prepared.analysis.findings[0]?.message ?? "captureQaStrip() requires exactly one media selection"),
        { code: prepared.analysis.findings[0]?.code ?? "UNSUPPORTED_SELECTION" },
      );
    }

    const { width, height, duration, fps, totalFrames } = resolveRuntimeTemplateInfo(
      resolved.media,
      { data: resolved.data },
    );
    const config = { width, height, duration, fps, totalFrames };

    const sampleMode = options.sample ?? "auto";
    let beats: QaStripBeat[];
    if (sampleMode === "uniform" && options.fromFrame !== undefined && options.toFrame !== undefined) {
      const start = Math.max(0, Math.min(totalFrames - 1, Math.trunc(options.fromFrame)));
      const end = Math.max(start, Math.min(totalFrames - 1, Math.trunc(options.toFrame)));
      const step = Math.max(1, Math.trunc(options.step ?? 1));
      beats = [];
      for (let frame = start; frame <= end; frame += step) {
        beats.push({ frame, seconds: frame / fps, label: `f:${frame}`, kind: "uniform" });
      }
    } else {
      const cues = sampleMode === "auto" || sampleMode === "cues" || sampleMode === "transitions"
        ? normalizeCues(resolved.preparedResolve?.resolved?.cues ?? [], fps, duration)
            .map((cue) => ({ id: cue.id, start: cue.startSeconds, end: cue.endSeconds, still: cue.stillSeconds }))
        : [];
      let phases: { name: string; startSec: number; endSec: number }[] = [];
      if ((sampleMode === "auto" && cues.length === 0) || sampleMode === "phases" || (sampleMode === "transitions" && cues.length === 0)) {
        try {
          const irEval = await evaluatePreparedSourceIR({
            loaded,
            preparedReport: prepared,
            ...(entryId !== undefined ? { entry: entryId } : {}),
            ...(options.data !== undefined ? { data: options.data } : {}),
            ...(options.variant !== undefined ? { variant: options.variant } : {}),
            ...(edition !== undefined ? { edition } : {}),
            ...(options.signal ? { signal: options.signal } : {}),
          });
          phases = irEval.ir ? derivePhasesFromIR(irEval.ir).allPhases : [];
        } catch {
          // Fall back cleanly to uniform sampling.
        }
      }
      beats = sampleMode === "transitions"
        ? selectTransitionBurstBeats({
            clock: { fps, duration, totalFrames },
            cues,
            phases,
            ...(options.aroundSeconds !== undefined ? { aroundSeconds: options.aroundSeconds } : {}),
            ...(options.burstWindowSeconds !== undefined ? { windowSeconds: options.burstWindowSeconds } : {}),
            ...(options.burstFps !== undefined ? { burstFps: options.burstFps } : {}),
            ...(options.maxBeats !== undefined ? { maxBeats: options.maxBeats } : {}),
          })
        : selectSemanticStripBeats({
            clock: { fps, duration, totalFrames },
            cues,
            phases,
            ...(options.maxBeats !== undefined ? { maxBeats: options.maxBeats } : {}),
          });
    }

    const notifyProgress = async (
      frame: number,
      total: number,
      phase: "prepare" | "render" | "compose" | "complete",
    ): Promise<void> => {
      if (!options.onProgress) return;
      try {
        await options.onProgress({
          frame,
          totalFrames: total,
          phase,
          ...(edition !== undefined ? { editionId: edition } : {}),
        });
      } catch {
        // Observer errors never break capture.
      }
    };

    await notifyProgress(0, beats.length, "prepare");

    const captureFrame = async (frame: number) => {
      options.signal?.throwIfAborted();
      const rendered = await render(
        runtime,
        media,
        {
          ...renderSelection,
          as: "png",
          at: `${frame}f`,
          ...(resolved.media.medium === "svg" ? {} : { encoding: { capture: { dpr: 1 } } }),
          ...(options.signal ? { signal: options.signal } : {}),
        },
        prepared,
      );
      return rendered.bytes();
    };
    const captured: { beat: QaStripBeat; png: Uint8Array }[] = [];
    for (let idx = 0; idx < beats.length; idx += 1) {
      const beat = beats[idx]!;
      captured.push({ beat, png: await captureFrame(beat.frame) });
      await notifyProgress(idx + 1, beats.length, "render");
    }

    const stripCfg = effectiveConfig.review?.strip;
    const coldFrame = options.coldReadFrame ?? stripCfg?.coldReadFrame ?? 0;
    if (!Number.isInteger(coldFrame) || coldFrame < 0 || coldFrame >= totalFrames) {
      throw new RangeError(`coldReadFrame must be an integer between 0 and ${totalFrames - 1}`);
    }
    const coldPng = captured.find((c) => c.beat.frame === coldFrame)?.png ?? await captureFrame(coldFrame);
    const coldRead = await analyzeColdReadFrame(coldPng, coldFrame);

    const resolvedSafeArea: QaSafeArea | undefined =
      options.safeArea ??
      (options.safeZone !== false && stripCfg?.safeZoneOverlay !== false
        ? (cascading.safeArea ?? effectiveConfig.defaults?.safeArea)
        : undefined);

    await notifyProgress(beats.length, beats.length, "compose");
    const renderedStrip = await renderQaStrip({
      canvas: { width, height },
      beats: captured,
      options: {
        primaryWidth: options.primaryWidth ?? stripCfg?.scales?.[0] ?? 540,
        thumbWidth: options.thumbWidth ?? stripCfg?.scales?.[1] ?? 180,
        greyscale: options.greyscale ?? (stripCfg?.greyscale !== false),
        cols: options.cols ?? 2,
        ...(resolvedSafeArea ? { safeArea: resolvedSafeArea } : {}),
      },
    });

    let pngPath: string | undefined;
    if (options.writeFile !== false) {
      const stem = basename(loaded.source.templatePath).replace(/\.media\.[^.]+$/i, "");
      const outDir = options.outputDir
        ? resolve(options.outputDir)
        : join(projectRoot, stateDir, "inspect", route.routeId);
      pngPath = options.outputPath
        ? resolve(options.outputPath)
        : join(outDir, `${stem}-qa-strip-${beats[0]?.frame ?? 0}-${beats.at(-1)?.frame ?? 0}.png`);
      await writeFileAtomic(pngPath, renderedStrip.png);
    }

    await notifyProgress(beats.length, beats.length, "complete");

    return Object.freeze({
      ...(pngPath ? { pngPath } : {}),
      pngBuffer: renderedStrip.png,
      width: renderedStrip.width,
      height: renderedStrip.height,
      columns: renderedStrip.columns,
      beats: Object.freeze(beats),
      frames: Object.freeze(beats.map((b) => b.frame)),
      ...(coldRead ? { coldRead } : {}),
      coldReadFindings: Object.freeze(coldRead?.findings ?? []),
      config: Object.freeze(config),
      route,
    });
  } finally {
    if (ownRuntime) await runtime.dispose();
  }
}
