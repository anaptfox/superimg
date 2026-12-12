//! Pure, synchronous HTML rendering for worker and request-time hosts.
//!
//! This surface intentionally excludes runtime initialization, provider
//! execution, font fetching, rasterization, publication, and host authority.

import {
  renderTemplateFrame,
  getEdgeStdlib,
  prepareEdgeStdlib,
  EDGE_STDLIB_CAPABILITIES,
  type EdgeStdlibCapability,
  type PreparedStdlib,
} from "@superimg/core/edge-html";
import type { AnyTemplateModule, CanvasSize, ReportFact, JsonObject } from "@superimg/types";

export {
  prepareEdgeStdlib,
  EDGE_STDLIB_CAPABILITIES,
  type EdgeStdlibCapability,
  type PreparedStdlib,
};

// Renderer callbacks are invariant in their data. Erase only inside the adapter,
// while public calls infer the data from the supplied media.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ErasedData = any;

export interface NativeRenderOptions<D = JsonObject> {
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
  /** Optional asset resolver. */
  assetResolver?: (filename: string) => string;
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
type PlannedFrameOptions = Pick<NativeRenderOptions, "frame" | "seconds" | "progress" | "snapToFrame" | "assetResolver" | "onReport" | "composite" | "stdlib"> & {
  target: import("@superimg/core/runtime").PlannedOutput;
};

export function renderToHtml(options: PlannedFrameOptions): string;
export function renderToHtml<D>(options: NativeRenderOptions<D>): string;
export function renderToHtml(options: NativeRenderOptions<ErasedData> | PlannedFrameOptions): string {
  if ("target" in options) {
    const { target, ...frame } = options;
    const usePlannedTime = frame.frame === undefined && frame.progress === undefined && target.seconds !== undefined;
    return renderToHtml({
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

  const { compositeHtml } = renderTemplateFrame({
    template,
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    ...(options.data !== undefined ? { data: options.data } : {}),
    ...(options.frame !== undefined ? { frame: options.frame } : {}),
    ...(options.seconds !== undefined ? { seconds: options.seconds } : {}),
    ...(options.progress !== undefined ? { progress: options.progress } : {}),
    ...(options.snapToFrame !== undefined ? { snapToFrame: options.snapToFrame } : {}),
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

  return compositeHtml;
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
