//! Pure loop seam comparison for temporal: "loop" templates (zero Node/DOM deps).

import type { AnyTemplateModule, TemporalMode } from "@superimg/types";
import { createRenderContext } from "../rendering/create-render-context.js";
import { lowerRenderOutput } from "../rendering/lower-output.js";
import {
  renderTemplateFrame,
  type RenderTemplateFrameOptions,
} from "../rendering/render-frame.js";
import { resolveRuntimeTemplateInfo } from "../rendering/runtime-info.js";
import { createExactTimeline } from "../shared/create-timeline.js";
import type { PreparedStdlib } from "../shared/stdlib-capabilities.js";
import { getEdgeStdlib } from "../shared/stdlib-edge.js";
import { scrapeHtmlSemantics } from "./html-semantics.js";

export interface LoopSeamIssue {
  severity: "error" | "warning";
  code: string;
  message: string;
  suggestion?: string;
  progress?: number;
  edition?: string;
}

function sortedEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((v, i) => v === sb[i]);
}

export interface SeamSample {
  progress: number;
  text: string[];
  colors: string[];
  htmlBytes: number;
  /** Optional full HTML for structural fingerprint. */
  html?: string;
  error?: { message: string };
}

/**
 * The cycle closes at virtual frame N, after the N encoded frames 0…N−1.
 * renderTemplateFrame deliberately clamps encoded frame selectors by default,
 * so this diagnostic evaluates virtual frame N directly. It is never encoded.
 */
export function renderLoopBoundary(
  options: RenderTemplateFrameOptions & {
    fps: number;
    totalFrames: number;
    width: number;
    height: number;
  },
): { html: string; frame: number; progress: number; timelineSeconds: number } {
  const { template, fps, totalFrames, width, height } = options;
  if ("composition" in template && template.composition) {
    // time() clamps its occurrence clock; calling it at N would simply inspect
    // the last encoded frame again, not establish the authored closure.
    throw new Error("Retained compositions do not expose a virtual cycle boundary");
  }
  if (!Number.isSafeInteger(totalFrames) || totalFrames < 1 || !Number.isFinite(fps) || fps <= 0) {
    throw new Error("Loop boundary requires a positive integer frame count and finite fps");
  }
  const durationSeconds = totalFrames / fps;
  const boundaryTimeline = createExactTimeline(durationSeconds, fps, totalFrames);
  const ctx = createRenderContext(
    totalFrames,
    fps,
    totalFrames,
    width,
    height,
    { ...(template.sample ?? {}), ...(options.data ?? {}) },
    options.assets ?? {},
    options.assetResolver,
    template.config?.width,
    undefined,
    undefined,
    options.preparedStdlib,
    options.measurer,
    boundaryTimeline,
    template.config?.temporal === "loop",
  );
  const html = lowerRenderOutput(template.render(ctx), template.medium, {
    width,
    height,
    ...(options.measurer !== undefined ? { measurer: options.measurer } : {}),
  });
  return {
    html,
    frame: ctx.timeline.frame,
    progress: ctx.timeline.progress,
    timelineSeconds: ctx.timeline.seconds,
  };
}

/** Collapse whitespace / strip volatile noise for structural compare. */
export function htmlStructuralFingerprint(html: string): string {
  return html
    .replace(/\s+/g, " ")
    .replace(/scale\([^)]+\)/gi, "scale(*)")
    .replace(/-?\d+\.\d+/g, (n) => {
      const rounded = Math.round(Number(n) * 100) / 100;
      return Object.is(rounded, -0) ? "0" : String(rounded);
    })
    .trim();
}

export function pickSeamEndpoints(samples: SeamSample[]): {
  start: SeamSample | null;
  end: SeamSample | null;
} {
  const ok = samples.filter((s) => !s.error);
  const start = ok.reduce<SeamSample | null>((best, s) => {
    if (best === null || Math.abs(s.progress - 0) < Math.abs(best.progress - 0)) return s;
    return best;
  }, null);
  const end = ok.reduce<SeamSample | null>((best, s) => {
    if (best === null || Math.abs(s.progress - 1) < Math.abs(best.progress - 1)) return s;
    return best;
  }, null);
  return { start, end };
}

/**
 * Compare authored cycle-boundary samples at progress 0 and 1. The end
 * must be virtual frame N, not the last encoded frame N−1.
 * Text/colors exact set equality; optional HTML structural fingerprint.
 */
export function checkLoopSeamSamples(samples: SeamSample[]): LoopSeamIssue[] {
  const issues: LoopSeamIssue[] = [];
  const { start, end } = pickSeamEndpoints(samples);

  if (!start || !end || start.progress !== 0 || end.progress !== 1) {
    issues.push({
      severity: "error",
      code: "LOOP_SEAM_BROKEN",
      message: 'temporal: "loop" requires the start and virtual cycle boundary to verify closure',
      suggestion: "Run check without --summary so the start and virtual frame N are sampled",
    });
    return issues;
  }

  const textOk = sortedEqual(start.text, end.text);
  const colorsOk = sortedEqual(start.colors, end.colors);
  let htmlOk = true;
  if (start.html !== undefined && end.html !== undefined) {
    htmlOk =
      htmlStructuralFingerprint(start.html) === htmlStructuralFingerprint(end.html);
  }

  if (!textOk || !colorsOk || !htmlOk) {
    const parts: string[] = [];
    if (!textOk) parts.push("text tokens");
    if (!colorsOk) parts.push("colors");
    if (!htmlOk) parts.push("HTML structure");
    issues.push({
      severity: "error",
      code: "LOOP_SEAM_BROKEN",
      message: `Loop seam mismatch at the virtual cycle boundary (${parts.join(", ")} differ)`,
      suggestion:
        "Design motion to return to the start pose; prefer std.loop/oscillate/pingpong; avoid one-shot enter/exit that does not close",
      progress: 1,
    });
  }

  return issues;
}

/** Default MAE threshold (0–255). ~2 allows subpixel antialias / float rounding. */
export const DEFAULT_SEAM_VISUAL_MAE = 2.5;

export function checkLoopSeamVisual(
  mae: number | null,
  threshold = DEFAULT_SEAM_VISUAL_MAE,
  neighbors?: { before: number | null; after: number | null },
): LoopSeamIssue[] {
  if (
    mae === null ||
    !Number.isFinite(mae) ||
    mae < 0 ||
    (neighbors !== undefined &&
      [neighbors.before, neighbors.after].some(
        (value) => value === null || !Number.isFinite(value) || value < 0,
      ))
  ) {
    return [
      {
        severity: "error",
        code: "LOOP_SEAM_VISUAL",
        message: "Could not compare seam frames (size mismatch or decode failure)",
        suggestion: "Ensure wrap and neighboring frames share the same canvas size",
      },
    ];
  }
  // A moving periodic scene has a normal last→first frame step. Permit that
  // measured local motion, rather than demanding a duplicated endpoint. This
  // is a bounded local discontinuity heuristic, not a proof of motion quality.
  const adjacent = neighbors === undefined ? 0 : Math.max(neighbors.before!, neighbors.after!);
  const limit = threshold + 1.5 * adjacent;
  if (mae > limit) {
    return [
      {
        severity: "error",
        code: "LOOP_SEAM_VISUAL",
        message: `Visual loop wrap MAE ${mae.toFixed(2)} exceeds local limit ${limit.toFixed(2)} (tolerance ${threshold}, neighboring maximum ${adjacent.toFixed(2)})`,
        suggestion:
          "Inspect the last→first step alongside the preceding and following steps; close any sudden wrap discontinuity",
        progress: 1,
      },
    ];
  }
  return [];
}

export interface CheckMediaLoopSeamOptions {
  /**
   * Editions to check. Omit to check `"default"` (the root canvas) plus all
   * declared editions when `"all"` is passed, or pass specific edition ids
   * (use `"default"` for root). Defaults to `["default"]`.
   */
  editions?: "all" | readonly string[];
  data?: Record<string, unknown>;
  fps?: number;
  durationSeconds?: number;
  stdlib?: PreparedStdlib;
  assetResolver?: (filename: string) => string;
}

export interface LoopSeamFrameSnapshot {
  readonly seconds: number;
  readonly progress: number;
  readonly frame: number;
  readonly html: string;
  readonly fingerprint: string;
  readonly text: readonly string[];
  readonly colors: readonly string[];
}

export interface LoopSeamEditionResult {
  readonly edition: string;
  readonly width: number;
  readonly height: number;
  readonly ok: boolean;
  readonly issues: readonly LoopSeamIssue[];
  readonly start: LoopSeamFrameSnapshot;
  readonly boundary: LoopSeamFrameSnapshot;
  readonly preWrap: LoopSeamFrameSnapshot;
  /** True when `t = duration - 1/fps` structurally matches `t = 0`. */
  readonly preWrapMatchesStart: boolean;
}

export interface LoopSeamReport {
  readonly ok: boolean;
  readonly temporal: TemporalMode | undefined;
  readonly fps: number;
  readonly durationSeconds: number;
  readonly totalFrames: number;
  readonly editions: readonly LoopSeamEditionResult[];
  readonly issues: readonly LoopSeamIssue[];
}

function projectMediaEdition(
  template: AnyTemplateModule,
  editionId: string,
  baseWidth: number,
  baseHeight: number,
): { media: AnyTemplateModule; width: number; height: number } {
  if (editionId === "default") {
    return { media: template, width: baseWidth, height: baseHeight };
  }
  const editions = (template as { editions?: Readonly<Record<string, { size: { width: number; height: number }; render?: AnyTemplateModule["render"] }>> }).editions;
  const edition = editions?.[editionId];
  if (!edition) {
    const known = Object.keys(editions ?? {});
    throw new RangeError(
      `Unknown media edition "${editionId}". Available editions: ${known.length > 0 ? known.join(", ") : "(none)"}`,
    );
  }
  return {
    media: {
      ...template,
      render: edition.render ?? template.render,
      config: {
        ...(template.config ?? {}),
        width: edition.size.width,
        height: edition.size.height,
      },
    } as AnyTemplateModule,
    width: edition.size.width,
    height: edition.size.height,
  };
}

function snapshotAtExactSeconds(
  media: AnyTemplateModule,
  seconds: number,
  opts: {
    fps: number;
    durationSeconds: number;
    totalFrames: number;
    width: number;
    height: number;
    data?: Record<string, unknown>;
    stdlib: PreparedStdlib;
    assetResolver?: (filename: string) => string;
  },
): LoopSeamFrameSnapshot {
  const rendered = renderTemplateFrame({
    template: media,
    seconds,
    snapToFrame: false,
    fps: opts.fps,
    durationSeconds: opts.durationSeconds,
    totalFrames: opts.totalFrames,
    width: opts.width,
    height: opts.height,
    composite: false,
    preparedStdlib: opts.stdlib,
    ...(opts.data !== undefined ? { data: opts.data } : {}),
    ...(opts.assetResolver !== undefined ? { assetResolver: opts.assetResolver } : {}),
  });
  const semantics = scrapeHtmlSemantics(rendered.html);
  return {
    seconds: rendered.ctx.timeline.seconds,
    progress: rendered.ctx.timeline.progress,
    frame: rendered.ctx.timeline.frame,
    html: rendered.html,
    fingerprint: htmlStructuralFingerprint(rendered.html),
    text: semantics.text,
    colors: semantics.colors,
  };
}

/**
 * Verify loop seam continuity for an already-realized media template without
 * frame snapping. Evaluates `t = 0`, `t = duration` (virtual cycle boundary),
 * and `t = duration - 1/fps` across the requested editions.
 */
export function checkMediaLoopSeam(
  template: AnyTemplateModule,
  options: CheckMediaLoopSeamOptions = {},
): LoopSeamReport {
  if (typeof template !== "object" || template === null || typeof template.render !== "function") {
    throw new TypeError("checkLoopSeam requires an already-realized media module.");
  }
  if ("composition" in template && template.composition) {
    throw new Error("Retained compositions do not expose a virtual cycle boundary");
  }

  const runtime = resolveRuntimeTemplateInfo(template, {
    ...(options.fps !== undefined ? { fps: options.fps } : {}),
    ...(options.durationSeconds !== undefined ? { duration: options.durationSeconds } : {}),
    ...(options.data !== undefined ? { data: options.data } : {}),
  });
  const temporal = template.config?.temporal;
  const stdlib = options.stdlib ?? getEdgeStdlib();
  const editionMap = (template as { editions?: Readonly<Record<string, unknown>> }).editions;
  const editionIds =
    options.editions === "all"
      ? ["default", ...Object.keys(editionMap ?? {})]
      : options.editions && options.editions.length > 0
        ? [...options.editions]
        : ["default"];

  const preWrapSeconds = Math.max(0, runtime.duration - 1 / runtime.fps);
  const results: LoopSeamEditionResult[] = [];
  const allIssues: LoopSeamIssue[] = [];

  for (const editionId of editionIds) {
    const projected = projectMediaEdition(template, editionId, runtime.width, runtime.height);
    const shared = {
      fps: runtime.fps,
      durationSeconds: runtime.duration,
      totalFrames: runtime.totalFrames,
      width: projected.width,
      height: projected.height,
      stdlib,
      ...(options.data !== undefined ? { data: options.data } : {}),
      ...(options.assetResolver !== undefined ? { assetResolver: options.assetResolver } : {}),
    };
    const start = snapshotAtExactSeconds(projected.media, 0, shared);
    const boundary = snapshotAtExactSeconds(projected.media, runtime.duration, shared);
    const preWrap = snapshotAtExactSeconds(projected.media, preWrapSeconds, shared);

    const issues = checkLoopSeamSamples([
      {
        progress: start.progress,
        text: [...start.text],
        colors: [...start.colors],
        htmlBytes: start.html.length,
        html: start.html,
      },
      {
        progress: boundary.progress,
        text: [...boundary.text],
        colors: [...boundary.colors],
        htmlBytes: boundary.html.length,
        html: boundary.html,
      },
    ]).map((issue) => ({ ...issue, edition: editionId }));

    allIssues.push(...issues);
    results.push({
      edition: editionId,
      width: projected.width,
      height: projected.height,
      ok: issues.every((issue) => issue.severity !== "error"),
      issues,
      start,
      boundary,
      preWrap,
      preWrapMatchesStart: preWrap.fingerprint === start.fingerprint,
    });
  }

  return {
    ok: allIssues.every((issue) => issue.severity !== "error"),
    temporal,
    fps: runtime.fps,
    durationSeconds: runtime.duration,
    totalFrames: runtime.totalFrames,
    editions: results,
    issues: allIssues,
  };
}
