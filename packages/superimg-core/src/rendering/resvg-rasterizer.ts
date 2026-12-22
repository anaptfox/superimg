//! Browser-free SVG rasterizer backed by @resvg/resvg-wasm.
//!
//! Platform-specific `ensureInit` is bound at module load via
//! `resvg-rasterizer.edge.ts` or `resvg-rasterizer.node.ts`.

import { Resvg } from "@resvg/resvg-wasm";
import { SuperImgError } from "@superimg/types";
import { assertNativeFont } from "./font-format.js";
import { diagnoseResvgFailure, sanitizeSvgForResvg } from "./resvg-sanitize.js";
import type {
  Medium,
  Rasterizer,
  RasterizerCapabilities,
  RasterizerConfig,
} from "@superimg/types";

/** Anything `@resvg/resvg-wasm`'s `initWasm` accepts. */
export type WasmSource =
  | ArrayBuffer
  | Uint8Array
  | Response
  | URL
  | WebAssembly.Module;

type EnsureInitFn = (source?: WasmSource | Promise<WasmSource>) => Promise<void>;

let boundEnsureInit: EnsureInitFn | null = null;

/** Called once by platform entry modules (edge vs node). */
export function bindEnsureInit(fn: EnsureInitFn): void {
  boundEnsureInit = fn;
}

function getEnsureInit(): EnsureInitFn {
  if (!boundEnsureInit) {
    throw new Error(
      "resvg ensureInit is not bound — import from resvg-rasterizer.edge or resvg-rasterizer.node",
    );
  }
  return boundEnsureInit;
}

/**
 * Initialise the resvg WASM module exactly once (idempotent, concurrency-safe).
 *
 * In Node the WASM binary is resolved automatically from the installed
 * package. In environments without filesystem access (Cloudflare Workers),
 * pass an explicit `source` — typically the bound `.wasm` asset/module.
 */
export function ensureInit(source?: WasmSource | Promise<WasmSource>): Promise<void> {
  return getEnsureInit()(source);
}

export const MAX_SURFACE_DIMENSION = 4096;
export const MAX_SURFACE_BYTES = 64 * 1024 * 1024;

export type RgbaPixelFormat =
  | "rgba8-straight"
  | "rgba8-premultiplied"
  | "bgra8-premultiplied";

export interface RasterizeSvgOptions {
  /** Target width in pixels. The SVG is scaled to this width (aspect preserved). */
  width: number;
  /** Target height (used by the Rasterizer adapter; informational for fitTo:width). */
  height?: number;
  /** Raw font buffers (TTF/OTF). Required for any text to render. */
  fontBuffers?: Uint8Array[];
  /** Background CSS color (e.g. "white", "rgba(0,0,0,0)"). Default: transparent. */
  background?: string;
  /** Fallback family when an element specifies none. */
  defaultFontFamily?: string;
  /**
   * DPI for physical SVG units (default 96). Higher values improve print-style
   * units without changing `fitTo: width` pixel target when width is set.
   */
  dpi?: number;
  /**
   * Device pixel ratio multiplier applied to `width` (default 1).
   * Pass `2` for `@2x` Retina RGBA/PNG buffers without manually multiplying `width`.
   */
  dpr?: number;
  /**
   * Optional zoom supersample before width fit. Prefer increasing `width` or `dpr`
   * for Retina masters so the size contract stays explicit.
   */
  zoom?: number;
  /** Output pixel format for RGBA rasterization (default `"rgba8-straight"`). */
  pixelFormat?: RgbaPixelFormat;
  /** Caller-owned reusable output buffer of exact byte length `width * height * 4`. */
  out?: Uint8Array;
}

export type RasterizeRgbaOptions = RasterizeSvgOptions;

export interface RgbaRasterResult {
  /** Tightly packed pixel buffer (`width * height * 4` bytes) in `format`. */
  readonly rgba: Uint8Array;
  /** Physical rasterized pixel width. */
  readonly width: number;
  /** Physical rasterized pixel height. */
  readonly height: number;
  /** Output pixel format of `rgba`. */
  readonly format: RgbaPixelFormat;
  /** Row stride in bytes (`width * 4`). */
  readonly stride: number;
}

import { countSvgTextElements } from "./svg-text-scan.js";
export { countSvgTextElements } from "./svg-text-scan.js";

const validatedFontBuffers = new WeakSet<Uint8Array>();

function assertNativeFontOnce(font: Uint8Array): void {
  if (validatedFontBuffers.has(font)) return;
  assertNativeFont(font);
  validatedFontBuffers.add(font);
}

function assertSurfaceDimensions(width: number, height?: number): void {
  if (!Number.isFinite(width) || width <= 0 || width > MAX_SURFACE_DIMENSION) {
    throw new RangeError(
      `Surface width ${width} exceeds Quark limit (must be 1..${MAX_SURFACE_DIMENSION}px)`,
    );
  }
  if (height !== undefined) {
    if (!Number.isFinite(height) || height <= 0 || height > MAX_SURFACE_DIMENSION) {
      throw new RangeError(
        `Surface height ${height} exceeds Quark limit (must be 1..${MAX_SURFACE_DIMENSION}px)`,
      );
    }
    const bytes = width * height * 4;
    if (!Number.isFinite(bytes) || bytes > MAX_SURFACE_BYTES) {
      throw new RangeError(
        `Surface byte size ${bytes} (${width}x${height}x4) exceeds Quark limit (${MAX_SURFACE_BYTES} bytes)`,
      );
    }
  }
}

function assertPixelFormat(format: RgbaPixelFormat): void {
  if (
    format !== "rgba8-straight" &&
    format !== "rgba8-premultiplied" &&
    format !== "bgra8-premultiplied"
  ) {
    throw new RangeError(`Unsupported pixelFormat: ${String(format)}`);
  }
}

function convertResvgPixels(
  src: Uint8Array,
  width: number,
  height: number,
  format: RgbaPixelFormat,
  out?: Uint8Array,
): Uint8Array {
  const expectedBytes = width * height * 4;
  if (out !== undefined && out.byteLength !== expectedBytes) {
    throw new RangeError(
      `Output buffer byteLength ${out.byteLength} does not match expected ${expectedBytes} bytes (${width}x${height}x4)`,
    );
  }
  const dst = out ?? new Uint8Array(expectedBytes);
  switch (format) {
    case "rgba8-premultiplied":
      dst.set(src);
      return dst;
    case "bgra8-premultiplied":
      for (let i = 0; i < expectedBytes; i += 4) {
        dst[i] = src[i + 2]!;
        dst[i + 1] = src[i + 1]!;
        dst[i + 2] = src[i]!;
        dst[i + 3] = src[i + 3]!;
      }
      return dst;
    case "rgba8-straight":
      for (let i = 0; i < expectedBytes; i += 4) {
        const a = src[i + 3]!;
        if (a === 0) {
          dst[i] = 0;
          dst[i + 1] = 0;
          dst[i + 2] = 0;
          dst[i + 3] = 0;
        } else if (a === 255) {
          dst[i] = src[i]!;
          dst[i + 1] = src[i + 1]!;
          dst[i + 2] = src[i + 2]!;
          dst[i + 3] = 255;
        } else {
          dst[i] = Math.min(255, Math.round((src[i]! * 255) / a));
          dst[i + 1] = Math.min(255, Math.round((src[i + 1]! * 255) / a));
          dst[i + 2] = Math.min(255, Math.round((src[i + 2]! * 255) / a));
          dst[i + 3] = a;
        }
      }
      return dst;
    default:
      throw new RangeError(`Unsupported pixelFormat: ${String(format)}`);
  }
}

function createResvgInstance(svg: string, opts: RasterizeSvgOptions): InstanceType<typeof Resvg> {
  const fontBuffers = opts.fontBuffers ?? [];
  for (const font of fontBuffers) assertNativeFontOnce(font);
  const textElements = countSvgTextElements(svg);
  if (textElements > 0 && fontBuffers.length === 0) {
    throw new SuperImgError(
      `SVG contains ${textElements} text element${textElements === 1 ? "" : "s"} but no font buffers were provided, so resvg would drop every glyph`,
      "SVG_TEXT_NO_FONT",
      { textElements },
      "Pass font bytes (fontBuffers) or declare fonts on the media definition.",
    );
  }
  if (!Number.isFinite(opts.width)) {
    throw new RangeError(`Surface width ${opts.width} must be finite`);
  }
  if (opts.zoom !== undefined && !Number.isFinite(opts.zoom)) {
    throw new RangeError(`Surface zoom ${opts.zoom} must be finite`);
  }
  const dpr = opts.dpr !== undefined && Number.isFinite(opts.dpr) && opts.dpr > 0 ? opts.dpr : 1;
  const useZoom = opts.zoom !== undefined && opts.zoom > 0;
  const targetWidth = Math.max(1, Math.round(opts.width * dpr));
  let targetHeight: number | undefined;
  if (opts.height !== undefined) {
    if (!Number.isFinite(opts.height)) {
      throw new RangeError(`Surface height ${opts.height} must be finite`);
    }
    targetHeight = Math.max(1, Math.round(opts.height * dpr));
  }
  if (!useZoom) {
    assertSurfaceDimensions(targetWidth, targetHeight);
  } else if (targetHeight !== undefined) {
    assertSurfaceDimensions(Math.min(targetWidth, MAX_SURFACE_DIMENSION), targetHeight);
  }
  const fitTo = useZoom
    ? { mode: "zoom" as const, value: opts.zoom! }
    : { mode: "width" as const, value: targetWidth };
  // resvg-wasm 2.6.2 recognizes SVG 1.1 optimizeSpeed for nearest-neighbor
  // image scaling. Preserve the CSS pixelated spelling in portable SVG/HTML.
  const pixelated = svg.includes('image-rendering="pixelated"')
    ? svg.replace(/<image\s[^>]*>/g, tag => tag.replace(' image-rendering="pixelated"', ' image-rendering="optimizeSpeed"'))
    : svg;
  const source = sanitizeSvgForResvg(pixelated, targetWidth, targetHeight);
  // Skip passing font buffers to WASM when the SVG contains no text elements.
  const effectiveFonts = textElements > 0 ? fontBuffers : [];
  let resvg: InstanceType<typeof Resvg>;
  try {
    resvg = new Resvg(source, {
      dpi: opts.dpi ?? 96,
      fitTo,
      // geometricPrecision / optimizeQuality (resvg-wasm enum ints)
      shapeRendering: 2,
      textRendering: 1,
      imageRendering: 0,
      ...(opts.background !== undefined ? { background: opts.background } : {}),
      font: {
        loadSystemFonts: false,
        fontBuffers: effectiveFonts,
        ...(opts.defaultFontFamily !== undefined
          ? { defaultFontFamily: opts.defaultFontFamily }
          : {}),
      },
    });
  } catch (error) {
    throw diagnoseResvgFailure(source, { width: targetWidth, ...(targetHeight !== undefined ? { height: targetHeight } : {}) }, error);
  }
  if (resvg.width > 0 && resvg.height > 0) {
    const projectedWidth = useZoom ? resvg.width * opts.zoom! : targetWidth;
    const projectedHeight = useZoom
      ? resvg.height * opts.zoom!
      : (resvg.height * targetWidth) / resvg.width;
    if (
      projectedWidth > MAX_SURFACE_DIMENSION + 1 ||
      projectedHeight > MAX_SURFACE_DIMENSION + 1 ||
      projectedWidth * projectedHeight * 4 > MAX_SURFACE_BYTES + MAX_SURFACE_DIMENSION * 4
    ) {
      resvg.free();
      throw new RangeError(
        `Projected SVG dimensions (${Math.round(projectedWidth)}x${Math.round(projectedHeight)}) exceed Quark limits (${MAX_SURFACE_DIMENSION}px per axis, ${MAX_SURFACE_BYTES} bytes)`,
      );
    }
  }
  return resvg;
}

/**
 * Rasterize an SVG string to PNG bytes. `ensureInit()` must have resolved
 * first (the async `rasterize()` wrapper does this for you).
 *
 * System fonts are never loaded (determinism + build⟷edge parity); supply
 * `fontBuffers` for any text. Text with no font buffers throws
 * `SVG_TEXT_NO_FONT` instead of rasterizing a PNG that silently drops glyphs.
 *
 * Size contract: default `fitTo: { mode: "width", value: Math.round(opts.width * dpr) }` is
 * preserved. Quality flags (shape/text/image rendering) apply without
 * changing the width fit semantics.
 */
export function rasterizeSvgSync(svg: string, opts: RasterizeSvgOptions): Uint8Array {
  const resvg = createResvgInstance(svg, opts);
  let rendered: ReturnType<InstanceType<typeof Resvg>["render"]>;
  try {
    rendered = resvg.render();
  } catch (error) {
    resvg.free();
    throw diagnoseResvgFailure(svg, opts, error);
  }
  try {
    assertSurfaceDimensions(rendered.width, rendered.height);
    return rendered.asPng();
  } finally {
    rendered.free();
    resvg.free();
  }
}

/**
 * Rasterize an SVG string directly to a tightly packed pixel buffer (no PNG encode/decode).
 * Defaults to unpremultiplied `"rgba8-straight"` (`@resvg/resvg-wasm` emits premultiplied RGBA8).
 * `ensureInit()` must have resolved first (or use async `rasterizeRgba()`).
 */
export function rasterizeSvgRgbaSync(svg: string, opts: RasterizeRgbaOptions): RgbaRasterResult {
  const format: RgbaPixelFormat = opts.pixelFormat ?? "rgba8-straight";
  assertPixelFormat(format);
  const resvg = createResvgInstance(svg, opts);
  let rendered: ReturnType<InstanceType<typeof Resvg>["render"]>;
  try {
    rendered = resvg.render();
  } catch (error) {
    resvg.free();
    throw diagnoseResvgFailure(svg, opts, error);
  }
  try {
    assertSurfaceDimensions(rendered.width, rendered.height);
    // Copy & convert out of WASM linear memory before freeing `rendered`.
    const rgba = convertResvgPixels(
      rendered.pixels,
      rendered.width,
      rendered.height,
      format,
      opts.out,
    );
    return {
      rgba,
      width: rendered.width,
      height: rendered.height,
      format,
      stride: rendered.width * 4,
    };
  } finally {
    rendered.free();
    resvg.free();
  }
}

/** Ensure-init + rasterize convenience for one-shot edge/build calls (PNG). */
export async function rasterize(
  svg: string,
  opts: RasterizeSvgOptions & { wasm?: WasmSource | Promise<WasmSource> },
): Promise<Uint8Array> {
  await ensureInit(opts.wasm);
  return rasterizeSvgSync(svg, opts);
}

/** Ensure-init + rasterize convenience returning raw RGBA/BGRA pixels. */
export async function rasterizeRgba(
  svg: string,
  opts: RasterizeRgbaOptions & { wasm?: WasmSource | Promise<WasmSource> },
): Promise<RgbaRasterResult> {
  await ensureInit(opts.wasm);
  return rasterizeSvgRgbaSync(svg, opts);
}

const RESVG_CAPABILITIES: RasterizerCapabilities = {
  media: ["svg"],
  browserFree: true,
  workerSafe: true,
};

/**
 * The `Rasterizer` contract implementation for the SVG medium. Selected by the
 * rasterizer registry whenever `medium === "svg"` — at build time and edge.
 */
export class ResvgRasterizer implements Rasterizer<Uint8Array> {
  readonly capabilities = RESVG_CAPABILITIES;

  private width = 0;
  private height = 0;
  private fontBuffers: Uint8Array[] = [];
  private readonly wasm?: WasmSource | Promise<WasmSource>;
  private readonly background?: string;
  private readonly defaultFontFamily?: string;

  constructor(opts?: {
    wasm?: WasmSource | Promise<WasmSource>;
    background?: string;
    defaultFontFamily?: string;
  }) {
    if (opts?.wasm !== undefined) this.wasm = opts.wasm;
    if (opts?.background !== undefined) this.background = opts.background;
    if (opts?.defaultFontFamily !== undefined) this.defaultFontFamily = opts.defaultFontFamily;
  }

  accepts(medium: Medium): boolean {
    return medium === "svg";
  }

  async init(config: RasterizerConfig): Promise<void> {
    this.width = config.width;
    this.height = config.height;
    this.fontBuffers = config.fontBuffers ?? [];
    await ensureInit(this.wasm);
  }

  async rasterize(markup: string): Promise<Uint8Array> {
    return rasterizeSvgSync(markup, {
      width: this.width,
      height: this.height,
      fontBuffers: this.fontBuffers,
      ...(this.background !== undefined ? { background: this.background } : {}),
      ...(this.defaultFontFamily !== undefined
        ? { defaultFontFamily: this.defaultFontFamily }
        : {}),
    });
  }

  async dispose(): Promise<void> {
    // Per-render Resvg instances are freed in rasterizeSvgSync; nothing to hold.
  }
}
