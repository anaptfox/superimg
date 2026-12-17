//! Engine orchestration - create render plans and execute them with pluggable adapters

import type {
  RenderPlan,
  RenderProgress,
  RenderJob,
  Rasterizer,
  VideoEncoder,
  RenderContext,
  TemplateModule,
  TemplateBundle,
  RenderExecutionOptions,
  RenderLimits,
  RetainedComposition,
} from "@superimg/types";
import type { ResolvedAssetDeclaration } from "../shared/assets.js";
import {
  TemplateRuntimeError,
  RenderError,
  RenderExecutionError,
  raceWithExecution,
  throwIfExecutionCancelled,
  inferTemplateAnimated,
  resolveCaptureDefaults,
  resolveCaptureRegion,
  isStillOutputFormat,
} from "@superimg/types";
import { enrichError } from "../errors/enrich.js";
import { compileTemplate } from "./compiler.js";
import { createRenderContext } from "./create-render-context.js";
import { computeTotalFrames } from "../shared/frame-clock.js";
import { lowerRenderOutput } from "./lower-output.js";
import { buildCompositeHtml } from "../html/composite.js";
import { parseDuration } from "../shared/utils.js";
import { fonts as fontsRegistry, googleFontSpecs, overlayFontFaces, type ResolvedFont } from "./fonts.js";
import { measurerForPlan, rememberPlanMeasurer, textMeasurerFromFaces } from "./text-measurer.js";
import type { TextMeasurer } from "@superimg/stdlib/svg";
import { loadBundledInter, loadBundledMono } from "./bundled-inter.js";
import { fontBytesDataUrl, fontFaceCss } from "./font-css.js";
import { fontDeclarationIssue } from "@superimg/types";
import { resolveAudioTimeline } from "../shared/assets.js";
import type { ResolvedAudioTimeline } from "@superimg/types";
import { applyTemplateResolve } from "./resolve-template.js";
import { createPreparedStdlibForTemplate } from "../shared/stdlib-capabilities.js";
import { prepareRuntimeCompositionMedia } from "../runtime/selection.js";

/**
 * Truncate large data objects for error messages.
 * Prevents massive objects from overwhelming error output.
 */
function truncateForError(data: unknown, maxDepth = 2): unknown {
  if (data === null || typeof data !== "object") return data;
  if (Array.isArray(data)) {
    return data.length > 5
      ? [...data.slice(0, 3).map((d) => truncateForError(d, maxDepth - 1)), `... ${data.length - 3} more`]
      : data.map((d) => truncateForError(d, maxDepth - 1));
  }
  if (maxDepth <= 0) return "{...}";
  const result: Record<string, unknown> = {};
  const keys = Object.keys(data);
  for (const key of keys.slice(0, 10)) {
    result[key] = truncateForError((data as Record<string, unknown>)[key], maxDepth - 1);
  }
  if (keys.length > 10) result["..."] = `${keys.length - 10} more keys`;
  return result;
}

/**
 * Safely render a template, wrapping errors with frame/time context plus
 * sourcemap-mapped source location and code frame when a bundle is available.
 */
import { decideFrameLane } from "./render-frame.js";

function safeRender(
  template: TemplateModule,
  ctx: RenderContext,
  templateName?: string,
  bundle?: TemplateBundle,
  measurer?: TextMeasurer,
  nativePaint?: Parameters<typeof decideFrameLane>[3],
): string {
  try {
    const output = template.render(ctx);
    if (nativePaint) {
      const decision = decideFrameLane({ ...template, animated: false }, output, {
        width: ctx.width, height: ctx.height, ...(measurer ? { measurer } : {}),
      }, nativePaint);
      if (!decision.svg) throw new Error("Unsupported native paint: " + decision.browserReasons.map(r => r.reason).join(", "));
      return decision.svg;
    }
    return lowerRenderOutput(output, template.medium, {
      width: ctx.width,
      height: ctx.height,
      ...(measurer !== undefined ? { measurer } : {}),
    });
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    const tre = new TemplateRuntimeError({
      ...(templateName !== undefined ? { templateName } : {}),
      frame: ctx.globalFrame,
      originalError: err.message,
      timeContext: {
        timelineFrame: ctx.timeline.frame,
        timelineSeconds: ctx.timeline.seconds,
        timelineProgress: ctx.timeline.progress,
        globalTimeSeconds: ctx.globalTimeSeconds,
      },
      dataSnapshot: truncateForError(ctx.data),
    });
    // Carry the original stack so enrichError can map it via sourcemap.
    if (err.stack) tre.stack = err.stack;
    throw enrichError(tre, bundle);
  }
}

export interface ExecuteRenderPlanCallbacks extends RenderExecutionOptions {
  onProgress?: (progress: RenderProgress) => void;
  onFrameRendered?: (
    frame: number,
    html: string,
    compositeHtml: string,
  ) => void;
  /** Maximum captured frames waiting for ordered encoding in parallel mode. */
  maxBufferedFrames?: number;
}

export interface CreateRenderPlanOptions extends RenderExecutionOptions {
  /** Host-resolved lookup used by `ctx.asset(name)`. */
  assetResolver?: (name: string) => string;
  resolvedAssets?: ResolvedAssetDeclaration[];
  startFrame?: number;
  endFrame?: number;
  limits?: RenderLimits;
  /**
   * Explicit operator overrides (CLI flags / API). Applied after resolve.
   * Soft job defaults must NOT be passed here — only user-explicit values.
   */
  explicitOverrides?: Partial<
    Pick<import("@superimg/types").TemplateConfig, "duration" | "width" | "height" | "fps">
  >;
  /**
   * Fetch Google font specs to bytes. Always on for SVG.
   * Enable for native rasterization and Blitz. Document hosts receive
   * Google specs as `<link>` tags plus data-URL @font-face for local and bundled faces.
   */
  resolveFontBytes?: boolean;
}

function directoryOf(file: string): string | undefined {
  if (!file || file.includes("://") || !file.includes("/")) return undefined;
  const slash = file.lastIndexOf("/");
  return slash > 0 ? file.slice(0, slash) : undefined;
}

function specFamily(spec: string): string {
  return (spec.split(":")[0] ?? spec).replace(/\+/g, " ").trim().toLowerCase();
}

function assertWithinLimit(
  field: string,
  value: number,
  maximum: number | undefined,
): void {
  if (maximum !== undefined && value > maximum) {
    throw new RenderExecutionError(
      "resource_limit",
      `${field} ${value} exceeds configured maximum ${maximum}`,
    );
  }
}

function validatePlanBounds(
  plan: Pick<RenderPlan, "width" | "height" | "fps" | "durationSeconds" | "totalFrames" | "resolvedAssets"> & {
    startFrame?: number;
    endFrame?: number;
  },
  limits?: RenderLimits,
): void {
  const numericFields = [
    ["width", plan.width],
    ["height", plan.height],
    ["fps", plan.fps],
    ["durationSeconds", plan.durationSeconds],
    ["totalFrames", plan.totalFrames],
  ] as const;
  for (const [field, value] of numericFields) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new RenderExecutionError("resource_limit", `${field} must be a finite number greater than zero`);
    }
  }

  const startFrame = plan.startFrame ?? 0;
  const endFrame = plan.endFrame ?? plan.totalFrames;
  if (!Number.isSafeInteger(startFrame) || startFrame < 0) {
    throw new RenderExecutionError("resource_limit", "startFrame must be a non-negative integer");
  }
  if (!Number.isSafeInteger(endFrame) || endFrame <= startFrame || endFrame > plan.totalFrames) {
    throw new RenderExecutionError(
      "resource_limit",
      `endFrame must be greater than startFrame and no greater than ${plan.totalFrames}`,
    );
  }

  assertWithinLimit("width", plan.width, limits?.maxWidth);
  assertWithinLimit("height", plan.height, limits?.maxHeight);
  assertWithinLimit("fps", plan.fps, limits?.maxFps);
  assertWithinLimit("durationSeconds", plan.durationSeconds, limits?.maxDurationSeconds);
  assertWithinLimit("totalFrames", endFrame - startFrame, limits?.maxFrames);
  assertWithinLimit("assets", plan.resolvedAssets.length, limits?.maxAssets);
}

/**
 * Create a render plan from a render job.
 * Pure computation: compile template, collect fonts, calculate total frames.
 */
export async function createRenderPlan(
  job: RenderJob,
  options?: CreateRenderPlanOptions,
): Promise<RenderPlan> {
  throwIfExecutionCancelled(options);
  const {
    templateBundle,
    duration,
    width,
    height,
    fps,
    fonts: globalFonts,
    inlineCss: globalInlineCss,
    stylesheets: globalStylesheets,
    tailwind: globalTailwind,
    audio,
    encoding,
    data,
    background,
    watermark,
  } = job;

  // Compile template
  const result = compileTemplate(templateBundle);
  if (result.error || !result.media) {
    // Re-throw the typed error if compileTemplate produced one; otherwise wrap.
    if (result.error) throw enrichError(result.error, templateBundle);
    throw enrichError(new Error("Template compilation failed: unknown error"), templateBundle);
  }

  // Pre-render resolve: template.config → resolve() → explicitOverrides (CLI/API).
  // Soft job defaults (width/duration filled from config) only fill gaps below —
  // they must not overwrite resolve results.
  const applied = await raceWithExecution(applyTemplateResolve(result.media, {
    ...(data !== undefined ? { data: data as Record<string, unknown> } : {}),
    ...(options?.explicitOverrides !== undefined
      ? { overrides: options.explicitOverrides }
      : {}),
    ...(options?.signal !== undefined ? { signal: options.signal } : {}),
  }), options);
  let template = applied.template;
  const resolveResult = applied.resolved;
  let planData = applied.data;

  // Google specs stay on the plan for HTML <link> tags. Local faces and
  // bundled Inter are embedded as data-URL @font-face so html output does not
  // depend on fonts installed on the machine.
  const declared = [...(globalFonts ?? []), ...(template.config?.fonts ?? [])];
  const invalidFont = declared.map(fontDeclarationIssue).find((issue) => issue !== undefined);
  if (invalidFont) throw new TypeError(`${invalidFont.code}: ${invalidFont.message}`);
  const fonts = [...new Set(googleFontSpecs(declared))];

  // Collect CSS (merge global + template, preserve order: global first, then template)
  const inlineCss = [...(globalInlineCss ?? []), ...(template.config?.inlineCss ?? [])];
  const stylesheets = [...(globalStylesheets ?? []), ...(template.config?.stylesheets ?? [])];

  // Merge tailwind config (template takes precedence over global)
  const templateTailwind = template.config?.tailwind;
  const tailwind = templateTailwind ?? globalTailwind;

  // Geometry: resolve/template first, then job (CLI/build defaults).
  const planFps = template.config?.fps ?? fps;
  const planWidth = template.config?.width ?? width;
  const planHeight = template.config?.height ?? height;

  // Retained compositions resolve their children for this concrete job, then
  // receive a fresh timed projection. The entry payload has been consumed by
  // named occurrences, so do not pass it through the root render again.
  const preparedComposition = await raceWithExecution(
    prepareRuntimeCompositionMedia(
      template as unknown as import("@superimg/types").DeterministicMediaDefinition<import("@superimg/types").JsonObject>,
      planData as import("@superimg/types").JsonObject,
      {
        size: { width: planWidth, height: planHeight },
        fps: planFps,
        ...(options?.signal !== undefined ? { signal: options.signal } : {}),
      },
    ),
    options,
  );
  if (preparedComposition !== undefined) {
    template = preparedComposition.media as unknown as TemplateModule;
    planData = preparedComposition.data;
  }

  // Prefer compiled/resolved template duration (compose computes scene sums at runtime).
  const durationSeconds = parseDuration(
    template.config?.duration ?? duration,
    "duration",
    planFps,
  );
  const composition = "composition" in template ? template.composition as RetainedComposition | undefined : undefined;
  const totalFrames = composition?.schedule.totalFrames ?? computeTotalFrames(durationSeconds, planFps);

  const resolvedAssets = options?.resolvedAssets ?? [];

  let finalWatermark = watermark;
  if (!finalWatermark || finalWatermark === "extracted-by-bundler") {
    finalWatermark = template.config?.watermark;
  }

  let finalBackground = background;
  if (!finalBackground || finalBackground === "extracted-by-bundler") {
    finalBackground = template.config?.background;
  }

  // medium + animated live on the module (set by define()), not in config.
  const medium = template.medium ?? "html";
  const animated = inferTemplateAnimated(template);
  const sourceDir = directoryOf(templateBundle.sourceFile);
  const localDeclarations = declared.filter((entry) => !googleFontSpecs([entry]).length);
  const localFaces = localDeclarations.length > 0
    ? await raceWithExecution(
      fontsRegistry.resolve(localDeclarations, {
        ...(sourceDir !== undefined ? { sourceDir } : {}),
        ...(options?.signal ? { signal: options.signal } : {}),
      }),
      options,
    )
    : [];
  const googleClaimsInter = fonts.some((spec) => specFamily(spec) === "inter");
  const googleClaimsMono = fonts.some((spec) => specFamily(spec) === "jetbrains mono");
  const bundleHint =
    templateBundle.code ||
    (typeof template.render === "function" ? template.render.toString() : "");
  const needsBundledMono =
    !googleClaimsMono &&
    (inlineCss.some((css) => /JetBrains\s*Mono/i.test(css)) ||
      /JetBrains\s*Mono|si-code|structured-code|\bCode\b|\bTerminal\b|layoutCode|layoutTerminal/.test(bundleHint));
  let bundled: ResolvedFont[] = [];
  if (!googleClaimsInter) {
    try {
      bundled = [
        ...bundled,
        ...(await raceWithExecution(
          loadBundledInter({ ...(options?.signal ? { signal: options.signal } : {}) }),
          options,
        )),
      ];
    } catch {
      // Inter unavailable; proceed without bundled Inter.
    }
  }
  if (needsBundledMono) {
    try {
      bundled = [
        ...bundled,
        ...(await raceWithExecution(
          loadBundledMono({ ...(options?.signal ? { signal: options.signal } : {}) }),
          options,
        )),
      ];
    } catch {
      // Best-effort bundled JetBrains Mono.
    }
  }
  const embedded = overlayFontFaces(bundled, localFaces);
  let metricFaces: ResolvedFont[] = embedded;
  let fontBuffers: Uint8Array[] | undefined = undefined;
  let resolvedFonts: import("@superimg/types").ResolvedFontFace[] | undefined = undefined;
  // Stills may rasterize through resvg even when the authored medium is html.
  if (medium === "svg" || !animated || options?.resolveFontBytes === true) {
    let googleFaces: ResolvedFont[] = [];
    if (fonts.length > 0) {
      try {
        googleFaces = await raceWithExecution(
          fontsRegistry.resolve(
            fonts.map((spec) => ({ kind: "google" as const, spec })),
            { ...(options?.signal ? { signal: options.signal } : {}) },
          ),
          options,
        );
      } catch (error) {
        // svg media has no other way to draw the face. html media still gets
        // the Google <link> tags, so a failed byte fetch only costs exact
        // metrics and the browser-free still lane for that family.
        if (medium === "svg" || options?.signal?.aborted) throw error;
      }
    }
    const resolved = overlayFontFaces(embedded, googleFaces);
    metricFaces = resolved;
    fontBuffers = resolved.map((face) => face.data);
    resolvedFonts = resolved;
  }
  if (embedded.length > 0) {
    inlineCss.push(...embedded.map((face) => fontFaceCss(
      face,
      fontBytesDataUrl(face.data, face.mimeType ?? "font/ttf"),
    )));
  }

  const audioValue = audio ?? template.config?.audio;
  const resolvedAudio = resolveAudioTimeline(audioValue, {
    fps: planFps,
    videoDurationSeconds: durationSeconds,
  });

  const plan: RenderPlan = {
    template,
    bundle: templateBundle,
    durationSeconds,
    width: planWidth,
    height: planHeight,
    fps: planFps,
    totalFrames,
    medium,
    animated,
    ...(fontBuffers !== undefined ? { fontBuffers } : {}),
    ...(resolvedFonts !== undefined ? { resolvedFonts } : {}),
    fonts,
    inlineCss,
    stylesheets,
    ...(tailwind !== undefined ? { tailwind } : {}),
    ...(audioValue !== undefined ? { audio: audioValue } : {}),
    ...(resolvedAudio ? { resolvedAudio } : {}),
    coordinates: job.coordinates ?? {
      sourceId: "template",
      variantId: "default",
      editionId: "default",
    },
    ...(encoding !== undefined ? { encoding } : {}),
    data: planData as import("@superimg/types").JsonObject,
    ...(finalBackground !== undefined ? { background: finalBackground } : {}),
    ...(finalWatermark !== undefined ? { watermark: finalWatermark } : {}),
    ...(options?.assetResolver !== undefined ? { assetResolver: options.assetResolver } : {}),
    resolveResult,
    ...(template.config?.readiness !== undefined
      ? { readiness: template.config.readiness }
      : {}),
    resolvedAssets,
    mode: template.config?.mode ?? 'frame',
    ...(options?.startFrame !== undefined ? { startFrame: options.startFrame } : {}),
    ...(options?.endFrame !== undefined ? { endFrame: options.endFrame } : {}),
  };
  rememberPlanMeasurer(plan, textMeasurerFromFaces(metricFaces));
  validatePlanBounds(plan, options?.limits);
  throwIfExecutionCancelled(options);
  return plan;
}

// Profiling support: set SUPERIMG_PROFILE=1 to print per-stage timing at end of render.
interface ProfileStats {
  renderMs: number;
  captureMs: number;
  encodeMs: number;
  frames: number;
  skippedFrames: number;
}

function printProfile(stats: ProfileStats, totalMs: number): void {
  const { renderMs, captureMs, encodeMs, frames, skippedFrames } = stats;
  const captured = frames - skippedFrames;
  const pct = (n: number) => ((n / totalMs) * 100).toFixed(1).padStart(5);
  const ms = (n: number) => n.toFixed(0).padStart(7);
  const mspf = (n: number, count: number) => (count > 0 ? n / count : 0).toFixed(1).padStart(6);
  console.error(`\n[SUPERIMG_PROFILE] ${frames} frames (${skippedFrames} deduped, ${captured} captured)  total ${totalMs.toFixed(0)}ms`);
  console.error(`  stage        total ms   % wall   ms/frame`);
  console.error(`  template   ${ms(renderMs)}   ${pct(renderMs)}%  ${mspf(renderMs, frames)}`);
  console.error(`  capture    ${ms(captureMs)}   ${pct(captureMs)}%  ${mspf(captureMs, captured)}`);
  console.error(`  encode     ${ms(encodeMs)}   ${pct(encodeMs)}%  ${mspf(encodeMs, frames)}`);
  console.error(`  (capture+encode overlap reduces wall time when pipelined)\n`);
}

// Fast djb2-style hash — good enough for frame dedup, not cryptographic.
function hashString(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0;
  return h;
}

function rethrowIfExecutionError(error: unknown): void {
  if (error instanceof RenderExecutionError) throw error;
}

async function disposeExecutionResources(
  resources: Array<{ dispose(): Promise<void> }>,
  timeoutMs = 5_000,
): Promise<void> {
  const cleanup = Promise.allSettled(resources.map((resource) => resource.dispose())).then(() => undefined);
  if (timeoutMs <= 0) {
    await cleanup;
    return;
  }
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      cleanup,
      new Promise<void>((resolve) => {
        timeout = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
}

/**
 * Execute a render plan with the given renderer and encoder.
 * Frame loop: build context -> render -> capture -> encode.
 * capture and encode are pipelined: encode of frame N overlaps capture of frame N+1.
 */
export async function executeRenderPlan<TFrame>(
  plan: RenderPlan,
  renderer: Rasterizer<TFrame>,
  encoder: VideoEncoder<TFrame>,
  callbacks?: ExecuteRenderPlanCallbacks
): Promise<Uint8Array> {
  throwIfExecutionCancelled(callbacks);
  const {
    template,
    width,
    height,
    fps,
    totalFrames,
    fonts,
    inlineCss,
    stylesheets,
    tailwind,
    encoding,
    data,
    background,
    watermark,
    resolvedAssets,
    mode,
  } = plan;

  const frameStart = plan.startFrame ?? 0;
  const frameEnd = plan.endFrame ?? totalFrames;
  const profile = process.env.SUPERIMG_PROFILE ? { renderMs: 0, captureMs: 0, encodeMs: 0, frames: frameEnd - frameStart, skippedFrames: 0 } as ProfileStats : null;
  const t0 = profile ? performance.now() : 0;

  const assetResolver = plan.assetResolver;

  try {
  const alphaKeep = encoding?.video?.alpha === "keep";
  const captureResolved = resolveCaptureDefaults(
    encoding?.format,
    encoding?.capture,
    alphaKeep,
  );
  // Physical still masters: encoder targets viewport × dpr when scale is device.
  const stillMaster =
    isStillOutputFormat(encoding?.format) && captureResolved.scale === "device";
  const captureRegion = resolveCaptureRegion(width, height, encoding?.capture);
  const encodeWidth = stillMaster
    ? Math.round(captureRegion.width * captureResolved.dpr)
    : Math.round(captureRegion.width);
  const encodeHeight = stillMaster
    ? Math.round(captureRegion.height * captureResolved.dpr)
    : Math.round(captureRegion.height);
  const captureForInit = {
    intermediate: captureResolved.intermediate,
    jpegQuality: captureResolved.jpegQuality,
    dpr: captureResolved.dpr,
    scale: captureResolved.scale,
    colorProfile: captureResolved.colorProfile,
    ...encoding?.capture,
  };

  await raceWithExecution(renderer.init({
    width,
    height,
    fps,
    fonts,
    inlineCss,
    stylesheets,
    ...(tailwind !== undefined ? { tailwind } : {}),
    mode,
    ...(plan.fontBuffers !== undefined ? { fontBuffers: plan.fontBuffers } : {}),
    ...(plan.resolvedFonts !== undefined ? { resolvedFonts: plan.resolvedFonts } : {}),
    ...(plan.readiness !== undefined ? { readiness: plan.readiness } : {}),
    dpr: captureResolved.dpr,
    capture: captureForInit,
    ...(encoding?.format !== undefined ? { format: encoding.format } : {}),
  }), callbacks);

  let assetsMap: Record<string, import("@superimg/types").AssetMeta> = {};
  if (resolvedAssets.length > 0 && renderer.preloadAssets) {
    assetsMap = await raceWithExecution(renderer.preloadAssets(resolvedAssets), callbacks);
  }
  const preparedStdlib = await raceWithExecution(createPreparedStdlibForTemplate(template), callbacks);

  await raceWithExecution(encoder.init({
    width: encodeWidth,
    height: encodeHeight,
    fps,
    durationSeconds: totalFrames / fps,
    ...(encoding !== undefined ? { encoding } : {}),
    ...(plan.audio !== undefined ? { audio: plan.audio } : {}),
    ...(plan.resolvedAudio !== undefined ? { resolvedAudio: plan.resolvedAudio } : {}),
  }), callbacks);

  // Depth-1 pipeline: encode of frame N runs concurrently with capture of frame N+1.
  // At most one encode Promise is in-flight at any time, bounding memory to ~2 frame buffers.
  let pendingEncode: { frameIdx: number; promise: Promise<void> } | null = null;

  const flushPending = async () => {
    if (!pendingEncode) return;
    const { frameIdx, promise } = pendingEncode;
    pendingEncode = null;
    try {
      await raceWithExecution(promise, callbacks);
    } catch (e) {
      rethrowIfExecutionError(e);
      throw new RenderError({ frame: frameIdx, encoderError: (e as Error).message });
    }
  };

  // Static frame dedup: skip rasterization when HTML is identical to the previous frame.
  // Only active in frame mode — animation mode samples absolute time on every capture.
  let prevHtmlHash: number | null = null;
  let prevCapturedFrame: TFrame | null = null;

    for (let frame = frameStart; frame < frameEnd; frame++) {
      throwIfExecutionCancelled(callbacks);
      const mergedData = { ...(template.sample ?? {}), ...(data ?? {}) };
      const planMeasurer = measurerForPlan(plan);
      const ctx = createRenderContext(
        frame,
        fps,
        totalFrames,
        width,
        height,
        mergedData,
        assetsMap,
        assetResolver,
        template.config?.width,
        undefined,
        undefined,
        preparedStdlib,
        planMeasurer,
        undefined,
        template.config?.temporal === "loop",
      );

      // template.render() — throws TemplateRuntimeError (mapped via sourcemap)
      const t1 = profile ? performance.now() : 0;
      const html = safeRender(template, ctx, plan.coordinates.sourceId, plan.bundle, planMeasurer,
              renderer.input === "svg" ? { ...(background !== undefined ? { background } : {}), ...(watermark !== undefined ? { watermark } : {}) } : undefined);
      throwIfExecutionCancelled(callbacks);

      // SVG medium: rasterize the markup string directly (no HTML shell).
      // HTML medium: wrap with background/watermark for document hosts.
      let compositeHtml: string;
      if (plan.medium === "svg" || renderer.input === "svg") {
        compositeHtml = html;
      } else {
        try {
          compositeHtml = buildCompositeHtml(html, background, watermark, width, height);
        } catch (e) {
          const err = e as Error;
          throw new RenderError({ frame, htmlError: err.message });
        }
      }
      if (profile) profile.renderMs += performance.now() - t1;

      callbacks?.onFrameRendered?.(frame, html, compositeHtml);
      throwIfExecutionCancelled(callbacks);

      // Static frame dedup: if HTML hash matches last frame and we have a cached buffer, reuse it.
      const htmlHash = mode === 'frame' ? hashString(compositeHtml) : null;
      const isDuplicate = mode === 'frame' && htmlHash === prevHtmlHash && prevCapturedFrame !== null;

      // renderer.captureFrame — host capture layer.
      let capturedFrame: TFrame;
      if (isDuplicate) {
        capturedFrame = prevCapturedFrame!;
        if (profile) profile.skippedFrames++;
      } else {
        const t2 = profile ? performance.now() : 0;
        try {
          const captureOpts = {
            alpha: encoding?.video?.alpha === "keep",
            intermediate: captureResolved.intermediate,
            jpegQuality: captureResolved.jpegQuality,
            scale: captureResolved.scale,
            time: frame / fps,
            ...(callbacks?.signal ? { signal: callbacks.signal } : {}),
          };
          const captureInput = plan.medium === "svg" ? html : compositeHtml;
          capturedFrame = await raceWithExecution(renderer.rasterize(captureInput, captureOpts), callbacks);
        } catch (e) {
          rethrowIfExecutionError(e);
          const err = e as Error;
          throw new RenderError({ frame, browserError: err.message });
        }
        if (profile) profile.captureMs += performance.now() - t2;
        prevHtmlHash = htmlHash;
        prevCapturedFrame = capturedFrame;
      }

      // Backpressure is applied only after capture. This lets encode N overlap
      // capture N+1 while still allowing just one ordered encoder write at a time.
      await flushPending();

      // encoder.addFrame — fire and don't await; the next frame is captured
      // before this promise is drained.
      const timestamp = frame / fps;
      const t3 = profile ? performance.now() : 0;
      const encodePromise = encoder.addFrame(capturedFrame, timestamp).then(() => {
        if (profile) profile.encodeMs += performance.now() - t3;
      });
      pendingEncode = { frameIdx: frame, promise: encodePromise };

      callbacks?.onProgress?.({ frame, totalFrames, fps });
      throwIfExecutionCancelled(callbacks);
    }

    // Drain the last pending encode before finalization.
    await flushPending();

    // encoder.finalize — last write of muxed output.
    try {
      const result = await raceWithExecution(encoder.finalize(), callbacks);
      if (profile) printProfile(profile, performance.now() - t0);
      return result;
    } catch (e) {
      rethrowIfExecutionError(e);
      const err = e as Error;
      throw new RenderError({
        frame: totalFrames - 1,
        encoderError: err.message,
      });
    }
  } finally {
    await disposeExecutionResources(
      [renderer, encoder],
      callbacks?.cleanupTimeoutMs,
    );
  }
}

/**
 * Execute a render plan across N renderers in parallel.
 * Frames are distributed round-robin across renderers; each renderer captures
 * its assigned frames sequentially (preserving its own per-renderer dedup state).
 * After all captures complete, frames are encoded in order with the depth-1 pipeline.
 */
export async function executeRenderPlanParallel<TFrame>(
  plan: RenderPlan,
  renderers: Rasterizer<TFrame>[],
  encoder: VideoEncoder<TFrame>,
  callbacks?: ExecuteRenderPlanCallbacks
): Promise<Uint8Array> {
  throwIfExecutionCancelled(callbacks);
  if (renderers.length === 0) throw new Error("executeRenderPlanParallel: renderers array is empty");
  if (renderers.length === 1) return executeRenderPlan(plan, renderers[0]!, encoder, callbacks);

  const {
    template,
    width,
    height,
    fps,
    totalFrames,
    fonts,
    inlineCss,
    stylesheets,
    tailwind,
    encoding,
    data,
    background,
    watermark,
    resolvedAssets,
    mode,
  } = plan;

  const N = renderers.length;
  const pFrameStart = plan.startFrame ?? 0;
  const pFrameEnd = plan.endFrame ?? totalFrames;
  const profile = process.env.SUPERIMG_PROFILE
    ? { renderMs: 0, captureMs: 0, encodeMs: 0, frames: pFrameEnd - pFrameStart, skippedFrames: 0 } as ProfileStats
    : null;
  const t0 = profile ? performance.now() : 0;

  const assetResolver = plan.assetResolver;

  try {
  const alphaKeepParallel = encoding?.video?.alpha === "keep";
  const captureResolvedParallel = resolveCaptureDefaults(
    encoding?.format,
    encoding?.capture,
    alphaKeepParallel,
  );
  const stillMasterParallel =
    isStillOutputFormat(encoding?.format) && captureResolvedParallel.scale === "device";
  const captureRegionParallel = resolveCaptureRegion(width, height, encoding?.capture);
  const encodeWidthParallel = stillMasterParallel
    ? Math.round(captureRegionParallel.width * captureResolvedParallel.dpr)
    : Math.round(captureRegionParallel.width);
  const encodeHeightParallel = stillMasterParallel
    ? Math.round(captureRegionParallel.height * captureResolvedParallel.dpr)
    : Math.round(captureRegionParallel.height);
  const captureForInitParallel = {
    intermediate: captureResolvedParallel.intermediate,
    jpegQuality: captureResolvedParallel.jpegQuality,
    dpr: captureResolvedParallel.dpr,
    scale: captureResolvedParallel.scale,
    colorProfile: captureResolvedParallel.colorProfile,
    ...encoding?.capture,
  };

  // Initialize all renderers and the encoder in parallel.
  await raceWithExecution(Promise.all(
    renderers.map((r) =>
      r.init({
        width,
        height,
        fps,
        fonts,
        inlineCss,
        stylesheets,
        ...(tailwind !== undefined ? { tailwind } : {}),
        mode,
        ...(plan.fontBuffers !== undefined ? { fontBuffers: plan.fontBuffers } : {}),
        ...(plan.resolvedFonts !== undefined ? { resolvedFonts: plan.resolvedFonts } : {}),
        dpr: captureResolvedParallel.dpr,
        capture: captureForInitParallel,
        ...(encoding?.format !== undefined ? { format: encoding.format } : {}),
      }),
    ),
  ), callbacks);

  let assetsMap: Record<string, import("@superimg/types").AssetMeta> = {};
  const primaryRenderer = renderers[0]!;
  if (resolvedAssets.length > 0 && primaryRenderer.preloadAssets) {
    assetsMap = await raceWithExecution(primaryRenderer.preloadAssets(resolvedAssets), callbacks);
  }
  const preparedStdlib = await raceWithExecution(createPreparedStdlibForTemplate(template), callbacks);

  await raceWithExecution(encoder.init({
    width: encodeWidthParallel,
    height: encodeHeightParallel,
    fps,
    durationSeconds: totalFrames / fps,
    ...(encoding !== undefined ? { encoding } : {}),
    ...(plan.audio !== undefined ? { audio: plan.audio } : {}),
    ...(plan.resolvedAudio !== undefined ? { resolvedAudio: plan.resolvedAudio } : {}),
  }), callbacks);

    const capturedFrames = new Map<number, TFrame>();
    const maxBufferedFrames = Math.max(
      N,
      Math.floor(callbacks?.maxBufferedFrames ?? N * 2),
    );
    let nextFrameToEncode = pFrameStart;
    let captureError: unknown = null;
    let activeRenderers = renderers.length;
    const readyWaiters = new Set<() => void>();
    const notify = () => {
      for (const resolve of readyWaiters) resolve();
      readyWaiters.clear();
    };
    const waitForReadyFrame = () =>
      new Promise<void>((resolve) => {
        readyWaiters.add(resolve);
      });

    // Each renderer captures its assigned frames (round-robin) in frame order.
    const captureAll = Promise.all(
      renderers.map(async (renderer, rendererIdx) => {
        let prevHtmlHash: number | null = null;
        let prevCapturedFrame: TFrame | null = null;

        try {
          for (let frame = pFrameStart + rendererIdx; frame < pFrameEnd; frame += N) {
            while (frame >= nextFrameToEncode + maxBufferedFrames) {
              throwIfExecutionCancelled(callbacks);
              await raceWithExecution(waitForReadyFrame(), callbacks);
            }
            throwIfExecutionCancelled(callbacks);
            const mergedData = { ...(template.sample ?? {}), ...(data ?? {}) };
            const planMeasurer = measurerForPlan(plan);
            const ctx = createRenderContext(
              frame,
              fps,
              totalFrames,
              width,
              height,
              mergedData,
              assetsMap,
              assetResolver,
              template.config?.width,
              undefined,
              undefined,
              preparedStdlib,
              planMeasurer,
              undefined,
              template.config?.temporal === "loop",
            );

            const t1 = profile ? performance.now() : 0;
            const html = safeRender(template, ctx, plan.coordinates.sourceId, plan.bundle, planMeasurer,
              renderer.input === "svg" ? { ...(background !== undefined ? { background } : {}), ...(watermark !== undefined ? { watermark } : {}) } : undefined);
            throwIfExecutionCancelled(callbacks);
            let compositeHtml: string;
            if (plan.medium === "svg" || renderer.input === "svg") {
              compositeHtml = html;
            } else {
              try {
                compositeHtml = buildCompositeHtml(html, background, watermark, width, height);
              } catch (e) {
                throw new RenderError({ frame, htmlError: (e as Error).message });
              }
            }
            if (profile) profile.renderMs += performance.now() - t1;

            callbacks?.onFrameRendered?.(frame, html, compositeHtml);
            throwIfExecutionCancelled(callbacks);

            const htmlHash = mode === 'frame' ? hashString(compositeHtml) : null;
            const isDuplicate = mode === 'frame' && htmlHash === prevHtmlHash && prevCapturedFrame !== null;

            if (isDuplicate) {
              capturedFrames.set(frame, prevCapturedFrame!);
              if (profile) profile.skippedFrames++;
              notify();
            } else {
              const t2 = profile ? performance.now() : 0;
              try {
                const captureOpts = {
                  alpha: encoding?.video?.alpha === "keep",
                  intermediate: captureResolvedParallel.intermediate,
                  jpegQuality: captureResolvedParallel.jpegQuality,
                  scale: captureResolvedParallel.scale,
                  time: frame / fps,
                  ...(callbacks?.signal ? { signal: callbacks.signal } : {}),
                };
                const captureInput = plan.medium === "svg" ? html : compositeHtml;
                const capturedFrame = await raceWithExecution(renderer.rasterize(captureInput, captureOpts), callbacks);
                capturedFrames.set(frame, capturedFrame);
                prevCapturedFrame = capturedFrame;
                notify();
              } catch (e) {
                rethrowIfExecutionError(e);
                throw new RenderError({ frame, browserError: (e as Error).message });
              }
              if (profile) profile.captureMs += performance.now() - t2;
              prevHtmlHash = htmlHash;
            }
          }
        } finally {
          activeRenderers--;
          notify();
        }
      })
    );
    captureAll.catch((error) => {
      captureError = error;
      notify();
    });

    // Encode in order with depth-1 pipeline (same as single-renderer path).
    let pendingEncode: { frameIdx: number; promise: Promise<void> } | null = null;
    const flushPending = async () => {
      if (!pendingEncode) return;
      const { frameIdx, promise } = pendingEncode;
      pendingEncode = null;
      try { await promise; } catch (e) {
        throw new RenderError({ frame: frameIdx, encoderError: (e as Error).message });
      }
    };

    for (let frame = pFrameStart; frame < pFrameEnd; frame++) {
      while (!capturedFrames.has(frame)) {
        throwIfExecutionCancelled(callbacks);
        if (captureError) throw captureError;
        if (activeRenderers === 0) {
          throw new RenderError({ frame, browserError: "Parallel renderer did not produce frame" });
        }
        await raceWithExecution(waitForReadyFrame(), callbacks);
      }
      await flushPending();
      const capturedFrame = capturedFrames.get(frame)!;
      capturedFrames.delete(frame);
      nextFrameToEncode = frame + 1;
      notify();
      const timestamp = frame / fps;
      const t3 = profile ? performance.now() : 0;
      const encodePromise = encoder.addFrame(capturedFrame, timestamp).then(() => {
        if (profile) profile.encodeMs += performance.now() - t3;
      });
      pendingEncode = { frameIdx: frame, promise: encodePromise };
      callbacks?.onProgress?.({ frame, totalFrames, fps });
      throwIfExecutionCancelled(callbacks);
    }
    await flushPending();
    await captureAll;

    const result = await raceWithExecution(encoder.finalize(), callbacks);
    if (profile) printProfile(profile, performance.now() - t0);
    return result;
  } finally {
    await disposeExecutionResources(
      [...renderers, encoder],
      callbacks?.cleanupTimeoutMs,
    );
  }
}
