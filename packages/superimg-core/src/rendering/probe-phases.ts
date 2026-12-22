//! Probe director phase layout from a template without a full render pipeline.

import type { AnyTemplateModule, RetainedComposition } from "@superimg/types";
import {
  createDirector,
  layoutPhases,
  type NormalizedPhase,
  type PhaseConfig,
} from "@superimg/stdlib/director";
import { createRenderContext } from "./create-render-context.js";
import { parseDuration } from "../shared/utils.js";
import { computeTotalFrames } from "../shared/frame-clock.js";
import type { PreparedStdlib } from "../shared/stdlib-capabilities.js";

export type { NormalizedPhase, PhaseConfig };

export interface ProbePhasesOptions {
  fps?: number;
  durationSeconds?: number;
  width?: number;
  height?: number;
  data?: Record<string, unknown>;
  preparedStdlib?: PreparedStdlib;
  onError?: (error: unknown) => void;
  assets?: Record<string, import("@superimg/types").AssetMeta>;
  assetResolver?: (filename: string) => string;
  reducedMotion?: boolean;
}

/**
 * Run template.render once with a director wrapper that captures the first
 * phase config passed to ctx.director(...). Returns layoutPhases result, or
 * null if the template never calls director with phases.
 */
export function probeDirectorPhases(
  template: AnyTemplateModule,
  opts: ProbePhasesOptions = {},
): NormalizedPhase[] | null {
  const mod = template;
  const config = mod.config;
  const fps = opts.fps ?? config?.fps ?? 30;
  let durationSeconds = opts.durationSeconds;
  if (durationSeconds === undefined) {
    if (typeof config?.duration === "number") {
      durationSeconds = config.duration;
    } else if (config?.duration) {
      durationSeconds = parseDuration(config.duration, "duration", fps);
    } else {
      durationSeconds = 5;
    }
  }
  const width = opts.width ?? config?.width ?? 1920;
  const height = opts.height ?? config?.height ?? 1080;
  const composition = "composition" in mod ? mod.composition as RetainedComposition | undefined : undefined;
  const totalFrames = composition?.schedule.totalFrames ?? computeTotalFrames(durationSeconds, fps);
  const data = { ...(mod.sample ?? {}), ...(opts.data ?? {}) };

  const baseCtx = createRenderContext(
    0,
    fps,
    totalFrames,
    width,
    height,
    data,
    opts.assets,
    opts.assetResolver,
    undefined,
    undefined,
    undefined,
    opts.preparedStdlib,
    undefined,
    undefined,
    config?.temporal === "loop",
    undefined,
    opts.reducedMotion,
  );

  let captured: PhaseConfig | null = null;
  const directorCtx = { timeline: baseCtx.timeline, fps };

  const probeCtx = {
    ...baseCtx,
    director: (phases?: PhaseConfig, opts?: import("@superimg/stdlib/director").DirectorOpts) => {
      if (phases && !captured) {
        captured = phases;
      }
      return createDirector(directorCtx, phases, opts);
    },
  };

  try {
    mod.render(probeCtx as typeof baseCtx);
  } catch (error) {
    opts.onError?.(error);
    // Probe is best-effort — still return layout if director was called before throw.
  }

  if (!captured) return null;
  return layoutPhases(captured, durationSeconds);
}

/** Find the active phase at scene progress 0–1. */
export function activePhaseAt(
  phases: NormalizedPhase[],
  progress: number,
): { phase: NormalizedPhase; phaseLocal: number } | null {
  if (phases.length === 0) return null;
  const p = Math.max(0, Math.min(1, progress));
  for (const ph of phases) {
    const containsEnd = p >= 1 && ph.end >= 1;
    if (p >= ph.start && (p < ph.end || containsEnd)) {
      const span = ph.end - ph.start;
      const phaseLocal = span <= 0 ? 1 : Math.min(1, (p - ph.start) / span);
      return { phase: ph, phaseLocal };
    }
  }
  const last = phases[phases.length - 1]!;
  return { phase: last, phaseLocal: 1 };
}
