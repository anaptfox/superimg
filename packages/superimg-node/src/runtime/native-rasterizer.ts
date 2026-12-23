//! Fast Node SVG rasterization backed by optional native `@resvg/resvg-js`
//! (N-API Rust + libuv thread pool) with automatic fallback to `@resvg/resvg-wasm`.
//!
//! Video export uses `rasterizeNodeSvgToRgba` so frames flow straight into
//! `NodeVideoEncoder` as tightly packed straight-RGBA8 buffers with zero PNG
//! compression or Sharp decompression overhead.

import { createHash } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  countSvgTextElements,
  MAX_SURFACE_BYTES,
  MAX_SURFACE_DIMENSION,
  nodeEnsureInit,
  rasterizeSvgRgbaSync,
  rasterizeSvgSync,
} from "@superimg/core/rendering/resvg-rasterizer.node";
import type { RawRgbaFrame } from "@superimg/encode";
import { SuperImgError } from "@superimg/types";

interface ResvgJsRenderedImage {
  readonly width: number;
  readonly height: number;
  readonly pixels: Buffer;
  asPng(): Buffer;
}

interface ResvgJsModule {
  renderAsync(
    svg: string | Buffer,
    options?: {
      dpi?: number;
      fitTo?: { mode: "width"; value: number };
      shapeRendering?: 0 | 1 | 2;
      textRendering?: 0 | 1 | 2;
      imageRendering?: 0 | 1;
      background?: string;
      font?: {
        loadSystemFonts?: boolean;
        fontFiles?: string[];
        defaultFontFamily?: string;
      };
    } | null,
    signal?: AbortSignal | null,
  ): Promise<ResvgJsRenderedImage>;
}

export interface NodeSvgRasterOptions {
  readonly width: number;
  readonly height: number;
  readonly fontBuffers?: Uint8Array[];
  readonly background?: string;
  readonly defaultFontFamily?: string;
  readonly signal?: AbortSignal;
}

let resvgJsPromise: Promise<ResvgJsModule | null> | undefined;
const optionalImport = (specifier: string) => import(/* webpackIgnore: true */ /* @vite-ignore */ specifier);

function loadResvgJs(): Promise<ResvgJsModule | null> {
  if (process.env.SUPERIMG_RESVG_BACKEND === "wasm") return Promise.resolve(null);
  if (!resvgJsPromise) {
    resvgJsPromise = optionalImport("@resvg/resvg-js")
      .then((mod) => (typeof mod?.renderAsync === "function" ? (mod as unknown as ResvgJsModule) : null))
      .catch(() => null);
  }
  return resvgJsPromise;
}

/** Reports whether the optional native `@resvg/resvg-js` accelerator is active. */
export async function isNativeResvgAvailable(): Promise<boolean> {
  return (await loadResvgJs()) !== null;
}

const validatedFonts = new WeakSet<Uint8Array>();

function assertSfntFontOnce(data: Uint8Array): void {
  if (validatedFonts.has(data)) return;
  const sig = data.length >= 4
    ? new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0)
    : 0;
  if (
    data.length >= 12 &&
    (sig === 0x00010000 || sig === 0x4f54544f || sig === 0x74727565 || sig === 0x74746366)
  ) {
    validatedFonts.add(data);
    return;
  }
  const format = sig === 0x774f4646 ? "WOFF" : sig === 0x774f4632 ? "WOFF2" : "unrecognized font data";
  throw new TypeError(`Native SVG rendering requires TrueType/OpenType font bytes; received ${format}.`);
}

let fontCacheDir: string | undefined;
let fontCacheCleanupRegistered = false;
const fontBufferHashes = new WeakMap<Uint8Array, string>();
const cachedFontFiles = new Map<string, string>();
let fontWriteCounter = 0;

function ensureFontCacheDir(): string {
  if (!fontCacheDir) {
    fontCacheDir = join(tmpdir(), `superimg-resvg-fonts-${process.pid}`);
    mkdirSync(fontCacheDir, { recursive: true });
    if (!fontCacheCleanupRegistered) {
      fontCacheCleanupRegistered = true;
      process.once("exit", () => {
        if (!fontCacheDir) return;
        try {
          rmSync(fontCacheDir, { recursive: true, force: true });
        } catch {
          // Best-effort temp cleanup on process exit.
        }
      });
    }
  }
  return fontCacheDir;
}

function materializeFontFiles(fontBuffers: readonly Uint8Array[]): string[] {
  if (fontBuffers.length === 0) return [];
  const dir = ensureFontCacheDir();
  const files: string[] = [];
  for (const bytes of fontBuffers) {
    assertSfntFontOnce(bytes);
    let hash = fontBufferHashes.get(bytes);
    if (!hash) {
      hash = createHash("sha256").update(bytes).digest("hex").slice(0, 32);
      fontBufferHashes.set(bytes, hash);
    }
    let filePath = cachedFontFiles.get(hash);
    if (!filePath) {
      filePath = join(dir, `${hash}.ttf`);
      const tempPath = join(dir, `${hash}.${++fontWriteCounter}.tmp`);
      writeFileSync(tempPath, bytes);
      try {
        renameSync(tempPath, filePath);
      } catch {
        try { rmSync(tempPath, { force: true }); } catch { /* ignore */ }
      }
      cachedFontFiles.set(hash, filePath);
    }
    files.push(filePath);
  }
  return files;
}

function assertSurfaceBounds(width: number, height: number): void {
  if (!Number.isFinite(width) || width <= 0 || width > MAX_SURFACE_DIMENSION) {
    throw new RangeError(`Surface width ${width} exceeds limit (must be 1..${MAX_SURFACE_DIMENSION}px)`);
  }
  if (!Number.isFinite(height) || height <= 0 || height > MAX_SURFACE_DIMENSION) {
    throw new RangeError(`Surface height ${height} exceeds limit (must be 1..${MAX_SURFACE_DIMENSION}px)`);
  }
  const bytes = width * height * 4;
  if (!Number.isFinite(bytes) || bytes > MAX_SURFACE_BYTES) {
    throw new RangeError(`Surface byte size ${bytes} (${width}x${height}x4) exceeds limit (${MAX_SURFACE_BYTES} bytes)`);
  }
}

function normalizeSvgForResvg(svg: string): string {
  return svg.includes('image-rendering="pixelated"')
    ? svg.replace(/<image\s[^>]*>/g, (tag) => tag.replace(' image-rendering="pixelated"', ' image-rendering="optimizeSpeed"'))
    : svg;
}

function assertSvgFontsPresent(svg: string, fontBuffers: readonly Uint8Array[]): number {
  const textElements = countSvgTextElements(svg);
  if (textElements > 0 && fontBuffers.length === 0) {
    throw new SuperImgError(
      `SVG contains ${textElements} text element${textElements === 1 ? "" : "s"} but no font buffers were provided, so resvg would drop every glyph`,
      "SVG_TEXT_NO_FONT",
      { textElements },
      "Pass font bytes (fontBuffers) or declare fonts on the media definition.",
    );
  }
  return textElements;
}

/**
 * Unpremultiply premultiplied RGBA8 pixels in place into straight RGBA8.
 * Fast-paths opaque (`a === 255`) pixels which make up the vast majority of
 * video frames, and matches `@superimg/core`'s `convertResvgPixels` rounding.
 */
function premultipliedToStraightInPlace(pixels: Uint8Array): Uint8Array {
  const len = pixels.byteLength;
  for (let i = 0; i < len; i += 4) {
    const a = pixels[i + 3]!;
    if (a === 255) continue;
    if (a === 0) {
      pixels[i] = 0;
      pixels[i + 1] = 0;
      pixels[i + 2] = 0;
      continue;
    }
    const r = Math.round((pixels[i]! * 255) / a);
    const g = Math.round((pixels[i + 1]! * 255) / a);
    const b = Math.round((pixels[i + 2]! * 255) / a);
    pixels[i] = r > 255 ? 255 : r;
    pixels[i + 1] = g > 255 ? 255 : g;
    pixels[i + 2] = b > 255 ? 255 : b;
  }
  return pixels;
}

async function renderNativeResvg(
  resvgJs: ResvgJsModule,
  svg: string,
  opts: NodeSvgRasterOptions,
): Promise<ResvgJsRenderedImage> {
  opts.signal?.throwIfAborted();
  const width = Math.max(1, Math.round(opts.width));
  const height = Math.max(1, Math.round(opts.height));
  assertSurfaceBounds(width, height);
  const fontBuffers = opts.fontBuffers ?? [];
  const textElements = assertSvgFontsPresent(svg, fontBuffers);
  const fontFiles = textElements > 0 ? materializeFontFiles(fontBuffers) : [];
  const source = normalizeSvgForResvg(svg);
  const rendered = await resvgJs.renderAsync(
    source,
    {
      dpi: 96,
      fitTo: { mode: "width", value: width },
      shapeRendering: 2,
      textRendering: 1,
      imageRendering: 0,
      ...(opts.background !== undefined ? { background: opts.background } : {}),
      font: {
        loadSystemFonts: false,
        ...(fontFiles.length > 0 ? { fontFiles } : {}),
        ...(opts.defaultFontFamily !== undefined ? { defaultFontFamily: opts.defaultFontFamily } : {}),
      },
    },
  );
  opts.signal?.throwIfAborted();
  assertSurfaceBounds(rendered.width, rendered.height);
  return rendered;
}

/** Rasterize SVG to PNG bytes using native `@resvg/resvg-js` when available, else `@resvg/resvg-wasm`. */
export async function rasterizeNodeSvgToPng(svg: string, opts: NodeSvgRasterOptions): Promise<Uint8Array> {
  opts.signal?.throwIfAborted();
  const resvgJs = await loadResvgJs();
  if (resvgJs) {
    const rendered = await renderNativeResvg(resvgJs, svg, opts);
    return rendered.asPng();
  }
  await nodeEnsureInit();
  opts.signal?.throwIfAborted();
  return rasterizeSvgSync(svg, {
    width: opts.width,
    height: opts.height,
    ...(opts.fontBuffers !== undefined ? { fontBuffers: opts.fontBuffers } : {}),
    ...(opts.background !== undefined ? { background: opts.background } : {}),
    ...(opts.defaultFontFamily !== undefined ? { defaultFontFamily: opts.defaultFontFamily } : {}),
  });
}

/**
 * Rasterize SVG directly to tightly packed straight RGBA8 pixels (`RawRgbaFrame`)
 * with zero PNG compression or Sharp decode overhead.
 */
export async function rasterizeNodeSvgToRgba(svg: string, opts: NodeSvgRasterOptions): Promise<RawRgbaFrame> {
  opts.signal?.throwIfAborted();
  const resvgJs = await loadResvgJs();
  if (resvgJs) {
    const rendered = await renderNativeResvg(resvgJs, svg, opts);
    const data = premultipliedToStraightInPlace(rendered.pixels);
    return { kind: "rgba", data, width: rendered.width, height: rendered.height };
  }
  await nodeEnsureInit();
  opts.signal?.throwIfAborted();
  const result = rasterizeSvgRgbaSync(svg, {
    width: opts.width,
    height: opts.height,
    pixelFormat: "rgba8-straight",
    ...(opts.fontBuffers !== undefined ? { fontBuffers: opts.fontBuffers } : {}),
    ...(opts.background !== undefined ? { background: opts.background } : {}),
    ...(opts.defaultFontFamily !== undefined ? { defaultFontFamily: opts.defaultFontFamily } : {}),
  });
  return { kind: "rgba", data: result.rgba, width: result.width, height: result.height };
}

/** Crop a tightly packed RGBA8 frame in-memory without spawning Sharp. */
export function cropRgbaFrame(
  frame: RawRgbaFrame,
  region: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): RawRgbaFrame {
  const left = Math.floor(region.x);
  const top = Math.floor(region.y);
  const outWidth = Math.round(region.width);
  const outHeight = Math.round(region.height);
  if (left === 0 && top === 0 && outWidth === frame.width && outHeight === frame.height) {
    return frame;
  }
  if (
    left < 0 ||
    top < 0 ||
    outWidth <= 0 ||
    outHeight <= 0 ||
    left + outWidth > frame.width ||
    top + outHeight > frame.height
  ) {
    throw new RangeError(
      `Crop region (${left},${top} ${outWidth}x${outHeight}) exceeds RGBA frame (${frame.width}x${frame.height})`,
    );
  }
  const srcStride = frame.stride ?? frame.width * 4;
  const dstRowBytes = outWidth * 4;
  const out = Buffer.allocUnsafe(dstRowBytes * outHeight);
  const src = Buffer.from(frame.data.buffer, frame.data.byteOffset, frame.data.byteLength);
  for (let row = 0; row < outHeight; row += 1) {
    const srcStart = (top + row) * srcStride + left * 4;
    src.copy(out, row * dstRowBytes, srcStart, srcStart + dstRowBytes);
  }
  return { kind: "rgba", data: out, width: outWidth, height: outHeight };
}
