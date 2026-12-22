//! Pure, synchronous HTML rendering for worker and request-time hosts.
//!
//! This surface intentionally excludes runtime initialization, provider
//! execution, font fetching, rasterization, publication, and host authority.

import {
  renderTemplateFrame, resolveRuntimeTemplateInfo, parseDuration,
  getEdgeStdlib,
  prepareEdgeStdlib, describeEdgeStdlib, type EdgeStdlibPack, type EdgeStdlibOptions,
  EDGE_STDLIB_CAPABILITIES,
  type EdgeStdlibCapability,
  type PreparedStdlib,
} from "@superimg/core/edge-html";
import { describeMedia, checkStdlibRequirements, describeMediaRequirements } from "./runtime.describe.js";
import { renderMediaFrameHtml } from "./media-frame.js";
import type { AssetMeta, MediaValue, Program, AnyTemplateModule, CanvasSize, ReportFact, JsonObject } from "@superimg/types";

export {
  prepareEdgeStdlib, describeEdgeStdlib, type EdgeStdlibPack, type EdgeStdlibOptions,
  EDGE_STDLIB_CAPABILITIES,
  type EdgeStdlibCapability,
  type PreparedStdlib,
};

// Renderer callbacks are invariant in their data. Erase only inside the adapter,
// while public calls infer the data from the supplied media.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ErasedData = any;

export type MediaTime =
  | { frame: number; seconds?: never; progress?: never }
  | { seconds: number; frame?: never; progress?: never }
  | { progress: number; frame?: never; seconds?: never };

export interface HtmlHostOptions {
  assets?: Record<string, AssetMeta>;
  assetResolver?: (filename: string) => string;
  reducedMotion?: boolean;
}

export interface NativeRenderOptions<D = JsonObject> extends HtmlHostOptions {
  at?: MediaTime;
  sampling?: "encoded" | "exact";
  /** A realized media module (image/video/svg/gif). */
  media: AnyTemplateModule<D>;
  /** Canvas dimensions override (alternative to separate `width` / `height`). */
  size?: CanvasSize;
  /** Width of the output (default: from template config or 1920). */
  width?: number;
  /** Height of the output (default: from template config or 1080). */
  height?: number;
  /** Template data merged on top of sample. */
  data?: Partial<NoInfer<D>>;
  /** Frame index for video/gif templates (default: 0). */
  frame?: number;
  /** Time offset in seconds for video/gif templates (alternative to `frame` / `progress`). */
  seconds?: number;
  /** Scene progress 0–1 — alternative to frame. */
  progress?: number;
  /**
   * Snap `seconds` / `progress` to the encoded integer frame clock `[0..totalFrames-1]`
   * (default `true`). Pass `false` to render exact timestamps without snapping
   * `totalFrames - 1` onto `progress = 1` or clamping virtual frame `totalFrames`.
   */
  snapToFrame?: boolean;
  fps?: number;
  durationSeconds?: number;
  /** Include the background/watermark wrapper (default: true). */
  composite?: boolean;
  /** Optional named edition from `media.editions` to render instead of the root render/size. */
  edition?: string;
  /** Optional observer for structured facts emitted via `ctx.report(key, value)`. */
  onReport?: ReportFact;
  /** Optional prepared edge stdlib override (defaults to the pure edge-safe stdlib pack). */
  stdlib?: PreparedStdlib;
}

/**
 * Render one frame from an already-realized media module to HTML.
 *
 * This entry deliberately does not accept source strings: compiling author
 * source belongs to a compiler-enabled host, while request-time hosts can keep
 * this renderer synchronous and capability-free.
 */
type PlannedFrameOptions = Pick<NativeRenderOptions, "assets" | "reducedMotion" | "at" | "sampling" | "frame" | "seconds" | "progress" | "snapToFrame" | "assetResolver" | "onReport" | "composite" | "stdlib"> & {
  target: import("@superimg/core/runtime").PlannedOutput;
};

export function renderToHtml(options: PlannedFrameOptions): string;
export function renderToHtml<D>(options: NativeRenderOptions<D>): string;
export function renderToHtml(options: NativeRenderOptions<ErasedData> | PlannedFrameOptions): string {
  return evaluateHtml(options).compositeHtml;
}

function evaluateHtml(options: NativeRenderOptions<ErasedData> | PlannedFrameOptions): ReturnType<typeof renderTemplateFrame> {
  if ("target" in options) {
    const { target, ...frame } = options;
    const usePlannedTime = frame.at === undefined && frame.seconds === undefined && frame.frame === undefined && frame.progress === undefined && target.seconds !== undefined;
    return evaluateHtml({
      ...(usePlannedTime ? { seconds: target.seconds } : {}),
      ...frame, media: target.media, size: target.size, data: target.data,
    });
  }
  if (
    typeof options.media !== "object" ||
    options.media === null ||
    typeof options.media.render !== "function"
  ) {
    throw new TypeError(
      "@foxworth/superimg/runtime/html requires an already-realized media module; " +
        "it does not compile source strings.",
    );
  }

  let template = options.media;
  let editionWidth: number | undefined;
  let editionHeight: number | undefined;

  if (options.edition !== undefined) {
    const editions = (
      options.media as {
        editions?: Record<
          string,
          { size?: CanvasSize; render?: AnyTemplateModule["render"] }
        >;
      }
    ).editions;
    const matched = editions?.[options.edition];
    if (!matched) {
      const available = editions ? Object.keys(editions) : [];
      throw new RangeError(
        `Unknown edition "${options.edition}".` +
          (available.length > 0 ? ` Available editions: ${available.join(", ")}.` : " Media defines no editions."),
      );
    }
    editionWidth = matched.size?.width;
    editionHeight = matched.size?.height;
    if (typeof matched.render === "function") {
      template = { ...options.media, render: matched.render } as AnyTemplateModule;
    }
  }

  const width = options.width ?? options.size?.width ?? editionWidth;
  const height = options.height ?? options.size?.height ?? editionHeight;

  const { at, sampling } = options;
  const legacy = [options.seconds, options.progress, options.frame].filter(v => v !== undefined);
  if (at !== undefined) {
    const values = [at.seconds, at.progress, at.frame].filter(v => v !== undefined);
    if (legacy.length || values.length !== 1 || !Number.isFinite(values[0])) {
      throw new TypeError("Specify exactly one finite time in at, without legacy time fields.");
    }
    if ((at.frame !== undefined && (!Number.isSafeInteger(at.frame) || at.frame < 0)) ||
        (at.seconds !== undefined && at.seconds < 0) ||
        (at.progress !== undefined && (at.progress < 0 || at.progress > 1))) {
      throw new RangeError("Expected a nonnegative frame or seconds, or progress in [0, 1].");
    }
  }
  if (sampling !== undefined && (options.snapToFrame !== undefined || legacy.length > 1 ||
      (sampling !== "encoded" && sampling !== "exact"))) {
    throw new TypeError("Choose one sampling mode and a single time selector.");
  }
  const snap = sampling === undefined ? options.snapToFrame : sampling === "encoded";
  return renderTemplateFrame({
    ...(options.assets !== undefined ? { assets: options.assets } : {}),
    ...(options.reducedMotion !== undefined ? { reducedMotion: options.reducedMotion } : {}),
    ...(at?.frame !== undefined ? { frame: at.frame } : {}),
    ...(at?.seconds !== undefined ? { seconds: at.seconds } : {}),
    ...(at?.progress !== undefined ? { progress: at.progress } : {}),
    template,
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    ...(options.data !== undefined ? { data: options.data } : {}),
    ...(options.frame !== undefined ? { frame: options.frame } : {}),
    ...(options.seconds !== undefined ? { seconds: options.seconds } : {}),
    ...(options.progress !== undefined ? { progress: options.progress } : {}),
    ...(snap !== undefined ? { snapToFrame: snap } : {}),
    ...(options.fps !== undefined ? { fps: options.fps } : {}),
    ...(options.durationSeconds !== undefined
      ? { durationSeconds: options.durationSeconds }
      : {}),
    ...(options.composite !== undefined ? { composite: options.composite } : {}),
    ...(options.assetResolver !== undefined
      ? { assetResolver: options.assetResolver }
      : {}),
    ...(options.onReport !== undefined ? { onReport: options.onReport } : {}),
    preparedStdlib: options.stdlib ?? getEdgeStdlib(),
  });

}

/**
 * Media-first stateless still HTML renderer for instant contact sheets and
 * browser/SSR previews without mounting a live DOM `Player`.
 */
export function renderStillHtml<M extends AnyTemplateModule<ErasedData>>(
  media: M,
  options: Omit<NativeRenderOptions<NonNullable<M["sample"]>>, "media"> = {},
): string {
  return renderToHtml({ ...options, media });
}

export * from "./runtime.describe.js";
export { renderMediaFrameHtml, type MediaFrameHtmlOptions } from "./media-frame.js";

export type HtmlRenderOptions<D> = Omit<NativeRenderOptions<D>,
  "media" | "stdlib" | "frame" | "progress" | "seconds" | "snapToFrame" | "width" | "height">;

export type HtmlFrameOptions<D> = HtmlRenderOptions<D> & {
  responsive?: boolean;
  label?: string;
  background?: string;
};

/** Configure once per host. Rendering is synchronous and never loads fonts or assets. */
export function createRenderer(options: EdgeStdlibOptions & HtmlHostOptions = {}) {
  const { packs, capabilities, ...host } = options;
  const stdlib = packs || capabilities ? prepareEdgeStdlib(options) : getEdgeStdlib();
  const available = describeEdgeStdlib(stdlib);

  function evaluate<D>(media: AnyTemplateModule<D>, request: HtmlRenderOptions<D>) {
    return evaluateHtml({ ...host, ...request, media, stdlib });
  }
  function html<D>(media: AnyTemplateModule<D>, request: HtmlRenderOptions<D> = {}) {
    return evaluate(media, request).compositeHtml;
  }
  function frame<D>(media: AnyTemplateModule<D>, request: HtmlFrameOptions<D> = {}) {
    const { ctx, compositeHtml } = evaluate(media, request);
    if (!request.responsive) return compositeHtml;
    return renderMediaFrameHtml({
      html: compositeHtml, width: ctx.width, height: ctx.height,
      ...(request.label !== undefined ? { label: request.label } : {}),
      ...(request.background !== undefined ? { background: request.background } : {}),
    });
  }
  return Object.freeze({
    stdlib, available, html, frame,
    poster<D>(media: AnyTemplateModule<D>, request: HtmlFrameOptions<D> = {}) {
      const poster = "poster" in media ? media.poster : undefined;
      const at = request.at ?? (typeof poster === "number" || typeof poster === "string"
        ? { seconds: parseDuration(poster, "poster", request.fps ?? media.config?.fps ?? 30) }
        : { frame: 0 });
      return frame(media, { responsive: true, ...request, at });
    },
    render<D>(media: AnyTemplateModule<D>, request: HtmlRenderOptions<D> = {}) {
      const { ctx, compositeHtml } = evaluate(media, request);
      const { fonts, fontCss, stylesheets, inlineCss } = resolveRuntimeTemplateInfo(media as AnyTemplateModule<ErasedData>);
      return { html: compositeHtml, canvas: { width: ctx.width, height: ctx.height }, fonts, fontCss, stylesheets, inlineCss };
    },
    check(value: MediaValue | Program) {
      return checkStdlibRequirements(value, available);
    },
    describe(value: MediaValue | Program, request: { probePhases?: boolean } = {}) {
      return { ...describeMedia(value, { ...host, ...request, stdlib }), requirements: describeMediaRequirements(value) };
    },
  });
}
