//! Headless interactive RGBA surface host for desktop/native shells (e.g. Quark).
//!
//! Renders a pure-vector SuperImg rig (`defineInteractive(...)` or a plain
//! `(ctx) => MediaElement` renderer) directly to RGBA8 pixel buffers with
//! zero DOM, zero SuperWindow, pluggable raster backends (native `@resvg/resvg-js`
//! with off-thread libuv `renderAsync`, `worker_threads` WASM fallback, or sync
//! WASM), dirty-SVG caching, pointer `hitTest(x, y)`, and live-to-offline `exportTrace()`.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import {
  createPreparedRenderContext,
  type StaticStdlib,
} from "@superimg/core";
import {
  countSvgTextElements,
  loadBundledInter,
  MAX_SURFACE_BYTES,
  MAX_SURFACE_DIMENSION,
  nodeEnsureInit,
  rasterizeRgba,
  rasterizeSvgRgbaSync,
  type RgbaPixelFormat,
  type RgbaRasterResult,
  type RasterizeSvgOptions,
} from "@superimg/core/engine";
import { rgbaRasterSnapshot, type RgbaRasterSnapshot } from "@superimg/stdlib/pixel";
import {
  assertMediaElement,
  isMediaElement,
  layoutTree,
  lowerSvg,
  type MediaChild,
  type MediaElement,
} from "@superimg/stdlib/tree";
import {
  evaluateStateMachine,
  type StateMachineDefinition,
  type StateMachineEvaluation,
  type StateMachineEvent,
} from "@superimg/stdlib/state-machine";
import {
  isInteractiveDefinition,
  type InteractiveDefinition,
  type InteractivePathKeyframe,
  type InteractiveRenderContext,
} from "@superimg/interactive/define";
import type {
  AssetMeta,
  MediaLayout,
  RenderContext,
  RenderOutput,
} from "@superimg/types";

export {
  MAX_SURFACE_BYTES,
  MAX_SURFACE_DIMENSION,
  rasterizeRgba,
  rasterizeSvgRgbaSync,
  type RgbaPixelFormat,
  type RgbaRasterResult,
  type RasterizeSvgOptions,
};

export interface SurfaceRasterRequest {
  readonly tree: MediaElement;
  readonly svg: string;
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly fontBuffers: readonly Uint8Array[];
  readonly background?: string;
  readonly defaultFontFamily?: string;
  readonly pixelFormat?: RgbaPixelFormat;
  readonly out?: Uint8Array;
}

/**
 * Pluggable RGBA rasterizer backend for `createInteractiveSurface()`.
 * Defaults to auto-detecting native `@resvg/resvg-js` (Rust + SIMD + libuv
 * threadpool) and falling back to `@resvg/resvg-wasm` (or a `worker_threads`
 * WASM worker).
 */
export interface InteractiveSurfaceBackend {
  readonly name: string;
  init?(): Promise<void> | void;
  rasterizeRgba(request: SurfaceRasterRequest): RgbaRasterResult;
  /** Optional off-main-thread rasterization used by `surface.renderFrameAsync()`. */
  rasterizeRgbaAsync?(request: SurfaceRasterRequest): Promise<RgbaRasterResult>;
  dispose?(): void;
}

interface NativeResvgImage {
  readonly width: number;
  readonly height: number;
  readonly pixels: Buffer;
}

interface NativeResvgOptions {
  readonly fitTo?: { readonly mode: "width"; readonly value: number };
  readonly background?: string;
  readonly shapeRendering?: 0 | 1 | 2;
  readonly textRendering?: 0 | 1 | 2;
  readonly imageRendering?: 0 | 1;
  readonly font?: {
    readonly loadSystemFonts?: boolean;
    readonly fontFiles?: string[];
    readonly defaultFontFamily?: string;
  };
}

interface NativeResvgModule {
  readonly Resvg: new (svg: string | Buffer, options?: NativeResvgOptions | null) => {
    render(): NativeResvgImage;
  };
  readonly renderAsync: (
    svg: string | Buffer,
    options?: NativeResvgOptions | null,
  ) => Promise<NativeResvgImage>;
}

async function tryLoadNativeResvg(): Promise<NativeResvgModule | null> {
  try {
    const spec = "@resvg/resvg-js";
    const mod = (await import(spec)) as Partial<NativeResvgModule>;
    if (typeof mod.Resvg === "function" && typeof mod.renderAsync === "function") {
      return mod as NativeResvgModule;
    }
    return null;
  } catch {
    return null;
  }
}

function normalizePixelatedAttr(svg: string): string {
  return svg.includes('image-rendering="pixelated"')
    ? svg.replace(/<image\s[^>]*>/g, (tag) =>
        tag.replace(' image-rendering="pixelated"', ' image-rendering="optimizeSpeed"'),
      )
    : svg;
}

function assertSurfaceDimensions(width: number, height: number): void {
  if (!Number.isFinite(width) || width <= 0 || width > MAX_SURFACE_DIMENSION) {
    throw new RangeError(
      `Surface physical width ${width} exceeds Quark limit (must be 1..${MAX_SURFACE_DIMENSION}px)`,
    );
  }
  if (!Number.isFinite(height) || height <= 0 || height > MAX_SURFACE_DIMENSION) {
    throw new RangeError(
      `Surface physical height ${height} exceeds Quark limit (must be 1..${MAX_SURFACE_DIMENSION}px)`,
    );
  }
  const bytes = width * height * 4;
  if (!Number.isFinite(bytes) || bytes > MAX_SURFACE_BYTES) {
    throw new RangeError(
      `Surface byte size ${bytes} (${width}x${height}x4) exceeds Quark limit (${MAX_SURFACE_BYTES} bytes)`,
    );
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
  assertSurfaceDimensions(width, height);
  assertPixelFormat(format);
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
  }
}

/**
 * Native Rust + SIMD SVG → RGBA8 backend backed by optional `@resvg/resvg-js`.
 * Supports both fast synchronous `rasterizeRgba()` (~0.5–2 ms at @2x) and
 * off-main-thread `rasterizeRgbaAsync()` on libuv's thread pool.
 */
export function createNativeResvgBackend(): InteractiveSurfaceBackend {
  let mod: NativeResvgModule | null = null;
  let fontDir: string | null = null;
  const materialized = new WeakMap<Uint8Array, string>();
  let seq = 0;

  const ensureFontFiles = (buffers: readonly Uint8Array[]): string[] => {
    if (buffers.length === 0) return [];
    if (!fontDir) {
      fontDir = mkdtempSync(join(tmpdir(), "superimg-resvg-fonts-"));
    }
    const paths: string[] = [];
    for (const buf of buffers) {
      let filePath = materialized.get(buf);
      if (!filePath) {
        const isOtf = buf[0] === 0x4f && buf[1] === 0x54 && buf[2] === 0x54 && buf[3] === 0x4f;
        filePath = join(fontDir, `font-${seq++}.${isOtf ? "otf" : "ttf"}`);
        writeFileSync(filePath, buf);
        materialized.set(buf, filePath);
      }
      paths.push(filePath);
    }
    return paths;
  };

  const buildOpts = (request: SurfaceRasterRequest): { source: string; opts: NativeResvgOptions } => {
    const dpr = Number.isFinite(request.dpr) && request.dpr > 0 ? request.dpr : 1;
    const targetWidth = Math.max(1, Math.round(request.width * dpr));
    const hasText = countSvgTextElements(request.svg) > 0;
    const fontFiles = hasText ? ensureFontFiles(request.fontBuffers) : [];
    const source = normalizePixelatedAttr(request.svg);
    const opts: NativeResvgOptions = {
      fitTo: { mode: "width", value: targetWidth },
      shapeRendering: 2,
      textRendering: 1,
      imageRendering: 0,
      ...(request.background !== undefined ? { background: request.background } : {}),
      font: {
        loadSystemFonts: false,
        ...(fontFiles.length > 0 ? { fontFiles } : {}),
        ...(request.defaultFontFamily !== undefined
          ? { defaultFontFamily: request.defaultFontFamily }
          : {}),
      },
    };
    return { source, opts };
  };

  return {
    name: "resvg-native",
    async init() {
      mod = await tryLoadNativeResvg();
      if (!mod) {
        throw new Error(
          'createNativeResvgBackend() requires optional dependency "@resvg/resvg-js" to be installed.',
        );
      }
    },
    rasterizeRgba(request: SurfaceRasterRequest): RgbaRasterResult {
      if (!mod) throw new Error("resvg-native backend was not initialized");
      const format: RgbaPixelFormat = request.pixelFormat ?? "rgba8-straight";
      assertPixelFormat(format);
      const { source, opts } = buildOpts(request);
      const rendered = new mod.Resvg(source, opts).render();
      const px = rendered.pixels;
      const src = new Uint8Array(px.buffer, px.byteOffset, px.byteLength);
      const rgba = convertResvgPixels(src, rendered.width, rendered.height, format, request.out);
      return {
        rgba,
        width: rendered.width,
        height: rendered.height,
        stride: rendered.width * 4,
        format,
      };
    },
    async rasterizeRgbaAsync(request: SurfaceRasterRequest): Promise<RgbaRasterResult> {
      if (!mod) throw new Error("resvg-native backend was not initialized");
      const format: RgbaPixelFormat = request.pixelFormat ?? "rgba8-straight";
      assertPixelFormat(format);
      const { source, opts } = buildOpts(request);
      const rendered = await mod.renderAsync(source, opts);
      const px = rendered.pixels;
      const src = new Uint8Array(px.buffer, px.byteOffset, px.byteLength);
      const rgba = convertResvgPixels(src, rendered.width, rendered.height, format, request.out);
      return {
        rgba,
        width: rendered.width,
        height: rendered.height,
        stride: rendered.width * 4,
        format,
      };
    },
    dispose() {
      if (fontDir) {
        try {
          rmSync(fontDir, { recursive: true, force: true });
        } catch {
          // Best-effort cleanup of temp font cache
        }
        fontDir = null;
      }
    },
  };
}

/** CPU/WASM SVG → RGBA8 backend powered by `@resvg/resvg-wasm` on the calling thread. */
export function createResvgWasmBackend(): InteractiveSurfaceBackend {
  return {
    name: "resvg-wasm",
    async init() {
      await nodeEnsureInit();
    },
    rasterizeRgba(request: SurfaceRasterRequest): RgbaRasterResult {
      return rasterizeSvgRgbaSync(request.svg, {
        width: request.width,
        height: request.height,
        dpr: request.dpr,
        fontBuffers: [...request.fontBuffers],
        ...(request.background !== undefined ? { background: request.background } : {}),
        ...(request.defaultFontFamily !== undefined
          ? { defaultFontFamily: request.defaultFontFamily }
          : {}),
        ...(request.pixelFormat !== undefined ? { pixelFormat: request.pixelFormat } : {}),
        ...(request.out !== undefined ? { out: request.out } : {}),
      });
    },
  };
}

const WASM_WORKER_SCRIPT = `
const { parentPort, workerData } = require("node:worker_threads");
const { readFileSync } = require("node:fs");
const { Resvg, initWasm } = require(workerData.resvgEntry);

let ready = initWasm(readFileSync(workerData.wasmPath));
let cachedFonts = [];

parentPort.on("message", async (msg) => {
  try {
    await ready;
    if (msg.type === "fonts") {
      cachedFonts = msg.buffers.map((ab) => new Uint8Array(ab));
      parentPort.postMessage({ id: msg.id, ok: true });
      return;
    }
    const source = msg.svg.includes('image-rendering="pixelated"')
      ? msg.svg.replace(/<image\\s[^>]*>/g, (tag) => tag.replace(' image-rendering="pixelated"', ' image-rendering="optimizeSpeed"'))
      : msg.svg;
    const hasText = /<(?:[a-zA-Z0-9_-]+:)?(?:text|tspan|textPath)\\b/.test(source);
    const dpr = Number.isFinite(msg.dpr) && msg.dpr > 0 ? msg.dpr : 1;
    const targetWidth = Math.max(1, Math.round(msg.width * dpr));
    const resvg = new Resvg(source, {
      dpi: 96,
      fitTo: { mode: "width", value: targetWidth },
      shapeRendering: 2,
      textRendering: 1,
      imageRendering: 0,
      ...(msg.background !== undefined ? { background: msg.background } : {}),
      font: {
        loadSystemFonts: false,
        fontBuffers: hasText ? cachedFonts : [],
        ...(msg.defaultFontFamily !== undefined ? { defaultFontFamily: msg.defaultFontFamily } : {}),
      },
    });
    const rendered = resvg.render();
    try {
      const format = msg.pixelFormat || "rgba8-straight";
      const w = rendered.width;
      const h = rendered.height;
      const expectedBytes = w * h * 4;
      const src = rendered.pixels;
      const out = new Uint8Array(expectedBytes);
      if (format === "rgba8-premultiplied") {
        out.set(src);
      } else if (format === "bgra8-premultiplied") {
        for (let i = 0; i < expectedBytes; i += 4) {
          out[i] = src[i + 2];
          out[i + 1] = src[i + 1];
          out[i + 2] = src[i];
          out[i + 3] = src[i + 3];
        }
      } else if (format === "rgba8-straight") {
        for (let i = 0; i < expectedBytes; i += 4) {
          const a = src[i + 3];
          if (a === 0) {
            out[i] = 0;
            out[i + 1] = 0;
            out[i + 2] = 0;
            out[i + 3] = 0;
          } else if (a === 255) {
            out[i] = src[i];
            out[i + 1] = src[i + 1];
            out[i + 2] = src[i + 2];
            out[i + 3] = 255;
          } else {
            out[i] = Math.min(255, Math.round((src[i] * 255) / a));
            out[i + 1] = Math.min(255, Math.round((src[i + 1] * 255) / a));
            out[i + 2] = Math.min(255, Math.round((src[i + 2] * 255) / a));
            out[i + 3] = a;
          }
        }
      } else {
        throw new RangeError("Unsupported pixelFormat: " + String(format));
      }
      parentPort.postMessage(
        { id: msg.id, ok: true, width: w, height: h, format, buffer: out.buffer },
        [out.buffer],
      );
    } finally {
      rendered.free();
      resvg.free();
    }
  } catch (err) {
    parentPort.postMessage({ id: msg.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});
`;

/**
 * Off-main-thread WASM backend using Node `worker_threads` with zero-copy
 * `ArrayBuffer` transfer, keeping UI/AppKit main threads responsive even
 * without `@resvg/resvg-js`.
 */
export function createWorkerResvgWasmBackend(): InteractiveSurfaceBackend {
  let worker: Worker | null = null;
  let nextId = 1;
  let syncedFonts: readonly Uint8Array[] | null = null;
  const pending = new Map<
    number,
    { resolve: (v: RgbaRasterResult) => void; reject: (err: Error) => void }
  >();

  const postToWorker = (payload: Record<string, unknown>, transfer?: ArrayBuffer[]): Promise<RgbaRasterResult> => {
    if (!worker) return Promise.reject(new Error("worker-resvg-wasm backend is not initialized"));
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker!.postMessage({ ...payload, id }, transfer ?? []);
    });
  };

  return {
    name: "worker-resvg-wasm",
    async init() {
      await nodeEnsureInit();
      const req = createRequire(import.meta.url);
      const resvgEntry = req.resolve("@resvg/resvg-wasm");
      const wasmPath = req.resolve("@resvg/resvg-wasm/index_bg.wasm");
      worker = new Worker(WASM_WORKER_SCRIPT, {
        eval: true,
        workerData: { resvgEntry, wasmPath },
      });
      worker.unref();
      worker.on("message", (msg: { id: number; ok: boolean; width?: number; height?: number; format?: RgbaPixelFormat; buffer?: ArrayBuffer; error?: string }) => {
        const waiter = pending.get(msg.id);
        if (!waiter) return;
        pending.delete(msg.id);
        if (!msg.ok) {
          waiter.reject(new Error(msg.error ?? "worker-resvg-wasm failed"));
          return;
        }
        const width = msg.width ?? 0;
        const height = msg.height ?? 0;
        const format: RgbaPixelFormat = msg.format ?? "rgba8-straight";
        waiter.resolve({
          rgba: msg.buffer ? new Uint8Array(msg.buffer) : new Uint8Array(0),
          width,
          height,
          stride: width * 4,
          format,
        });
      });
      worker.on("error", (err) => {
        const error = err instanceof Error ? err : new Error(String(err));
        for (const waiter of pending.values()) waiter.reject(error);
        pending.clear();
      });
    },
    rasterizeRgba(request: SurfaceRasterRequest): RgbaRasterResult {
      // Synchronous fallback when caller invokes sync `renderFrame()`.
      return rasterizeSvgRgbaSync(request.svg, {
        width: request.width,
        height: request.height,
        dpr: request.dpr,
        fontBuffers: [...request.fontBuffers],
        ...(request.background !== undefined ? { background: request.background } : {}),
        ...(request.defaultFontFamily !== undefined
          ? { defaultFontFamily: request.defaultFontFamily }
          : {}),
        ...(request.pixelFormat !== undefined ? { pixelFormat: request.pixelFormat } : {}),
        ...(request.out !== undefined ? { out: request.out } : {}),
      });
    },
    async rasterizeRgbaAsync(request: SurfaceRasterRequest): Promise<RgbaRasterResult> {
      const format: RgbaPixelFormat = request.pixelFormat ?? "rgba8-straight";
      assertPixelFormat(format);
      if (syncedFonts !== request.fontBuffers) {
        const copies = request.fontBuffers.map((b) => {
          const copy = new Uint8Array(b.byteLength);
          copy.set(b);
          return copy.buffer;
        });
        await postToWorker({ type: "fonts", buffers: copies }, copies);
        syncedFonts = request.fontBuffers;
      }
      const res = await postToWorker({
        type: "render",
        svg: request.svg,
        width: request.width,
        height: request.height,
        dpr: request.dpr,
        pixelFormat: format,
        ...(request.background !== undefined ? { background: request.background } : {}),
        ...(request.defaultFontFamily !== undefined
          ? { defaultFontFamily: request.defaultFontFamily }
          : {}),
      });
      assertSurfaceDimensions(res.width, res.height);
      if (request.out !== undefined) {
        const expectedBytes = res.width * res.height * 4;
        if (request.out.byteLength !== expectedBytes) {
          throw new RangeError(
            `Output buffer byteLength ${request.out.byteLength} does not match expected ${expectedBytes} bytes (${res.width}x${res.height}x4)`,
          );
        }
        request.out.set(res.rgba);
        return {
          ...res,
          rgba: request.out,
        };
      }
      return res;
    },
    dispose() {
      for (const waiter of pending.values()) {
        waiter.reject(new Error("worker-resvg-wasm backend disposed"));
      }
      pending.clear();
      if (worker) {
        void worker.terminate();
        worker = null;
      }
    },
  };
}

export interface SurfaceHitTarget {
  readonly id?: string;
  readonly entity?: string;
  readonly nodeId?: string;
  readonly actions?: readonly string[];
  readonly type: string;
  readonly bounds: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
}

export interface SurfaceFrameResult extends RgbaRasterResult {
  /** Logical canvas width. */
  readonly logicalWidth: number;
  /** Logical canvas height. */
  readonly logicalHeight: number;
  /** Device pixel ratio applied to produce `width` × `height`. */
  readonly dpr: number;
  /** `false` when `skipUnchanged` reused the previous frame's RGBA buffer. */
  readonly changed: boolean;
  /** Time in seconds at which this frame was rendered. */
  readonly timeSeconds: number;
  /** Monotonic state revision incremented on `setData()`, `dispatch()`, and `reset()`. */
  readonly revision: number;
  /** Serialized SVG for the rendered frame (empty string when the direct RGBA fast path is used). */
  readonly svg: string;
  /** Latest state machine evaluation when a `stateMachine` is active. */
  readonly stateMachine?: StateMachineEvaluation;
}

export type InteractiveSurfaceTarget<TData = Record<string, unknown>> =
  | InteractiveDefinition<TData>
  | ((ctx: RenderContext<TData>) => RenderOutput);

export type InteractiveSurfaceBackendChoice =
  | InteractiveSurfaceBackend
  | "auto"
  | "native"
  | "worker-wasm"
  | "wasm";

export interface InteractiveSurfaceOptions<TData = Record<string, unknown>> {
  /** Logical canvas width (defaults to `rig.size.width` or `640`). */
  readonly width?: number;
  /** Logical canvas height (defaults to `rig.size.height` or `640`). */
  readonly height?: number;
  /** Device pixel ratio multiplier (e.g. `2` for `@2x` Retina RGBA; default `1`). */
  readonly dpr?: number;
  /** Logical frame rate for `ctx.fps` and frame index rounding (default `30`). */
  readonly fps?: number;
  /** Nominal duration in seconds for `ctx.director()` phase ratios (default `8`). */
  readonly durationSeconds?: number;
  /** Initial data merged on top of `rig.sample` / `rig.inputs.defaults()`. */
  readonly data?: Partial<TData>;
  /** Override or supply a deterministic state machine (`defineStateMachine(...)`). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly stateMachine?: StateMachineDefinition<any, any>;
  /** Property key under `ctx.data` where `StateMachineEvaluation` is attached (default `"stateMachine"`). */
  readonly stateKey?: string;
  /** Explicit TTF/OTF font buffers for text rendering. */
  readonly fontBuffers?: readonly Uint8Array[];
  /** Load bundled Inter TTF faces automatically when `fontBuffers` is omitted (default `true`). */
  readonly defaultFonts?: boolean;
  /** Fallback font family when a `Text` node specifies none (default `"Inter"`). */
  readonly defaultFontFamily?: string;
  /** Plain CSS color for the SVG canvas floor (default transparent). */
  readonly background?: string;
  /** Output pixel format (default `"rgba8-straight"`). */
  readonly pixelFormat?: RgbaPixelFormat;
  /**
   * Pluggable RGBA raster backend or preset (default `"auto"`):
   * - `"auto"`: prefers native `@resvg/resvg-js` when installed, else `"worker-wasm"` (if `worker: true`) or `"wasm"`.
   * - `"native"`: `@resvg/resvg-js` (Rust SIMD + libuv off-thread `renderAsync`).
   * - `"worker-wasm"`: `@resvg/resvg-wasm` inside a Node `worker_threads` worker.
   * - `"wasm"`: synchronous `@resvg/resvg-wasm` on the calling thread.
   */
  readonly backend?: InteractiveSurfaceBackendChoice;
  /** When `backend` is `"auto"` and `@resvg/resvg-js` is absent, offload WASM raster to `worker_threads` (default `true`). */
  readonly worker?: boolean;
  /** Skip re-rasterizing when the lowered SVG string is byte-identical to the prior frame (default `true`). */
  readonly skipUnchanged?: boolean;
  readonly loop?: boolean;
  readonly reducedMotion?: boolean;
  readonly assets?: Record<string, AssetMeta>;
  readonly assetResolver?: (filename: string) => string;
  readonly preparedStdlib?: StaticStdlib;
}

export type CreateInteractiveSurfaceOptions<TData = Record<string, unknown>> =
  InteractiveSurfaceOptions<TData>;

export interface InteractiveSurface<TData = Record<string, unknown>> {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly physicalWidth: number;
  readonly physicalHeight: number;
  readonly pixelFormat: RgbaPixelFormat;
  readonly revision: number;
  readonly backendName: string;
  /** `true` while an off-main-thread `renderFrameAsync()` call is in flight (useful for non-blocking backpressure). */
  readonly rendering: boolean;
  /** Synchronously render one frame at `atSeconds` into an RGBA8 buffer. */
  renderFrame(atSeconds: number, overrides?: Partial<TData>): SurfaceFrameResult;
  /** Synchronously render one frame directly into a caller-owned `out` buffer (`physicalWidth * physicalHeight * 4` bytes). */
  renderInto(atSeconds: number, out: Uint8Array, overrides?: Partial<TData>): SurfaceFrameResult;
  /**
   * Non-blocking frame render: builds SVG on the calling thread (< 2 ms) and
   * dispatches RGBA rasterization off the main thread (`renderAsync` / `worker_threads`).
   */
  renderFrameAsync(atSeconds: number, overrides?: Partial<TData>): Promise<SurfaceFrameResult>;
  /** Merge a live data patch and record a trace keyframe. */
  setData(patch: Partial<TData>, atSeconds?: number): void;
  /** Fire a state machine trigger (with optional data patch) and record a trace keyframe. */
  dispatch(trigger: string, patch?: Partial<TData>, atSeconds?: number): void;
  /** Hit-test logical `(x, y)` coordinates against the most recently rendered frame (top-most first). */
  hitTest(x: number, y: number): readonly SurfaceHitTarget[];
  /** Export the live session's recorded keyframes for deterministic `recordPath()` MP4/GIF replay. */
  exportTrace(): readonly InteractivePathKeyframe<TData>[];
  /** Clear recorded state machine events and reset live data. */
  reset(data?: Partial<TData>): void;
  /** Release backend resources and cached buffers. */
  dispose(): void;
}

function collectHitTargets(
  node: MediaElement,
  x: number,
  y: number,
  offsetX: number,
  offsetY: number,
  out: SurfaceHitTarget[],
): void {
  const motion = node.props.motion as { x?: unknown; y?: unknown } | undefined;
  const mx = typeof motion?.x === "number" && Number.isFinite(motion.x) ? motion.x : 0;
  const my = typeof motion?.y === "number" && Number.isFinite(motion.y) ? motion.y : 0;
  const nextOffsetX = offsetX + mx;
  const nextOffsetY = offsetY + my;

  const box: MediaLayout | undefined = node.layout;
  const bounds = box
    ? {
        x: box.x + nextOffsetX,
        y: box.y + nextOffsetY,
        width: box.width,
        height: box.height,
      }
    : undefined;

  const walkChildren = (children: readonly MediaChild[]): void => {
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i];
      if (Array.isArray(child)) {
        walkChildren(child);
      } else if (isMediaElement(child)) {
        collectHitTargets(child, x, y, nextOffsetX, nextOffsetY, out);
      }
    }
  };
  walkChildren(node.children);

  if (!bounds || bounds.width <= 0 || bounds.height <= 0) return;
  if (
    x < bounds.x ||
    x > bounds.x + bounds.width ||
    y < bounds.y ||
    y > bounds.y + bounds.height
  ) {
    return;
  }

  const id = typeof node.props.id === "string" && node.props.id ? node.props.id : undefined;
  const entity =
    typeof node.props.entity === "string" && node.props.entity ? node.props.entity : undefined;
  const nodeId =
    typeof node.props["data-si-node"] === "string" && node.props["data-si-node"]
      ? (node.props["data-si-node"] as string)
      : undefined;
  const rawActions =
    typeof node.props["data-si-actions"] === "string"
      ? (node.props["data-si-actions"] as string).trim().split(/\s+/).filter(Boolean)
      : undefined;
  const actions = rawActions && rawActions.length > 0 ? rawActions : undefined;

  if (id !== undefined || entity !== undefined || nodeId !== undefined || actions !== undefined) {
    out.push({
      ...(id !== undefined ? { id } : {}),
      ...(entity !== undefined ? { entity } : {}),
      ...(nodeId !== undefined ? { nodeId } : {}),
      ...(actions !== undefined ? { actions } : {}),
      type: node.type,
      bounds,
    });
  }
}

async function resolveBackend(
  choice: InteractiveSurfaceBackendChoice | undefined,
  useWorkerFallback: boolean,
): Promise<InteractiveSurfaceBackend> {
  if (choice && typeof choice === "object") {
    await choice.init?.();
    return choice;
  }
  if (choice === "native") {
    const backend = createNativeResvgBackend();
    await backend.init?.();
    return backend;
  }
  if (choice === "worker-wasm") {
    const backend = createWorkerResvgWasmBackend();
    await backend.init?.();
    return backend;
  }
  if (choice === "wasm") {
    const backend = createResvgWasmBackend();
    await backend.init?.();
    return backend;
  }
  // "auto": try native @resvg/resvg-js first, then worker-wasm / sync wasm.
  if (await tryLoadNativeResvg()) {
    const backend = createNativeResvgBackend();
    await backend.init?.();
    return backend;
  }
  const fallback = useWorkerFallback ? createWorkerResvgWasmBackend() : createResvgWasmBackend();
  await fallback.init?.();
  return fallback;
}

type BackgroundFloor =
  | { readonly kind: "none" }
  | { readonly kind: "opaque"; readonly rgb: readonly [number, number, number] }
  | { readonly kind: "unsupported" };

function resolveBackgroundFloor(background: string | undefined): BackgroundFloor {
  if (background === undefined) return { kind: "none" };
  const raw = background.trim().toLowerCase();
  if (raw === "" || raw === "transparent") return { kind: "none" };
  if (raw === "black") return { kind: "opaque", rgb: [0, 0, 0] };
  if (raw === "white") return { kind: "opaque", rgb: [255, 255, 255] };
  const hex3 = /^#([0-9a-f]{3})$/.exec(raw);
  if (hex3?.[1]) {
    const [r, g, b] = hex3[1].split("");
    return {
      kind: "opaque",
      rgb: [parseInt(r! + r, 16), parseInt(g! + g, 16), parseInt(b! + b, 16)],
    };
  }
  const hex6 = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(raw);
  if (hex6?.[1]) {
    const rgb: readonly [number, number, number] = [
      parseInt(hex6[1].slice(0, 2), 16),
      parseInt(hex6[1].slice(2, 4), 16),
      parseInt(hex6[1].slice(4, 6), 16),
    ];
    if (!hex6[2]) return { kind: "opaque", rgb };
    const a = parseInt(hex6[2], 16);
    if (a === 255) return { kind: "opaque", rgb };
    if (a === 0) return { kind: "none" };
    return { kind: "unsupported" };
  }
  const rgbMatch = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(raw);
  if (rgbMatch) {
    return {
      kind: "opaque",
      rgb: [
        Math.min(255, Number(rgbMatch[1])),
        Math.min(255, Number(rgbMatch[2])),
        Math.min(255, Number(rgbMatch[3])),
      ],
    };
  }
  const rgbaMatch =
    /^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(0|1|0?\.\d+|1\.0+)\s*\)$/.exec(
      raw,
    );
  if (rgbaMatch) {
    const a = Number(rgbaMatch[4]);
    if (a === 0) return { kind: "none" };
    if (a === 1) {
      return {
        kind: "opaque",
        rgb: [
          Math.min(255, Number(rgbaMatch[1])),
          Math.min(255, Number(rgbaMatch[2])),
          Math.min(255, Number(rgbaMatch[3])),
        ],
      };
    }
    return { kind: "unsupported" };
  }
  return { kind: "unsupported" };
}

function isEligibleFastRaster(
  rawTree: MediaElement,
  snap: RgbaRasterSnapshot | undefined,
  logicalWidth: number,
  logicalHeight: number,
  physicalWidth: number,
  physicalHeight: number,
  bgFloor: BackgroundFloor,
): snap is RgbaRasterSnapshot {
  if (!snap || snap.format !== "rgba") return false;
  if (bgFloor.kind === "unsupported") return false;
  if (snap.width * snap.cell !== logicalWidth || snap.height * snap.cell !== logicalHeight) {
    return false;
  }
  if (snap.data.byteLength !== snap.width * snap.height * 4) return false;
  if (rawTree.children.length > 0) return false;
  const p = rawTree.props as Record<string, unknown>;
  if ((p.x !== undefined && p.x !== 0) || (p.y !== undefined && p.y !== 0)) return false;
  if (p.opacity !== undefined && p.opacity !== 1) return false;
  if (p.motion !== undefined) return false;
  if (p.blendMode !== undefined && p.blendMode !== "normal") return false;
  if (p.radius !== undefined && p.radius !== 0) return false;
  if (
    p.mask !== undefined ||
    p.shadow !== undefined ||
    p.style !== undefined ||
    p.filter !== undefined ||
    p.transform !== undefined ||
    p.clipPath !== undefined
  ) {
    return false;
  }
  if (p.pixelArt === false && (physicalWidth !== snap.width || physicalHeight !== snap.height)) {
    return false;
  }
  return true;
}

function writeConvertedPixel(
  dst: Uint8Array,
  dstOffset: number,
  r: number,
  g: number,
  b: number,
  a: number,
  format: RgbaPixelFormat,
  bg: readonly [number, number, number] | null,
): void {
  let cr = r;
  let cg = g;
  let cb = b;
  let ca = a;
  if (bg !== null && ca < 255) {
    if (ca === 0) {
      cr = bg[0];
      cg = bg[1];
      cb = bg[2];
    } else {
      const invA = 255 - ca;
      cr = Math.round((r * ca + bg[0] * invA) / 255);
      cg = Math.round((g * ca + bg[1] * invA) / 255);
      cb = Math.round((b * ca + bg[2] * invA) / 255);
    }
    ca = 255;
  }
  switch (format) {
    case "rgba8-straight":
      dst[dstOffset] = cr;
      dst[dstOffset + 1] = cg;
      dst[dstOffset + 2] = cb;
      dst[dstOffset + 3] = ca;
      break;
    case "rgba8-premultiplied":
      if (ca === 0) {
        dst[dstOffset] = 0;
        dst[dstOffset + 1] = 0;
        dst[dstOffset + 2] = 0;
        dst[dstOffset + 3] = 0;
      } else if (ca === 255) {
        dst[dstOffset] = cr;
        dst[dstOffset + 1] = cg;
        dst[dstOffset + 2] = cb;
        dst[dstOffset + 3] = 255;
      } else {
        dst[dstOffset] = Math.round((cr * ca) / 255);
        dst[dstOffset + 1] = Math.round((cg * ca) / 255);
        dst[dstOffset + 2] = Math.round((cb * ca) / 255);
        dst[dstOffset + 3] = ca;
      }
      break;
    case "bgra8-premultiplied":
      if (ca === 0) {
        dst[dstOffset] = 0;
        dst[dstOffset + 1] = 0;
        dst[dstOffset + 2] = 0;
        dst[dstOffset + 3] = 0;
      } else if (ca === 255) {
        dst[dstOffset] = cb;
        dst[dstOffset + 1] = cg;
        dst[dstOffset + 2] = cr;
        dst[dstOffset + 3] = 255;
      } else {
        dst[dstOffset] = Math.round((cb * ca) / 255);
        dst[dstOffset + 1] = Math.round((cg * ca) / 255);
        dst[dstOffset + 2] = Math.round((cr * ca) / 255);
        dst[dstOffset + 3] = ca;
      }
      break;
  }
}

function rasterizeFastSnapshot(
  snap: RgbaRasterSnapshot,
  dstW: number,
  dstH: number,
  format: RgbaPixelFormat,
  bg: readonly [number, number, number] | null,
  out?: Uint8Array,
): RgbaRasterResult {
  const expectedBytes = dstW * dstH * 4;
  if (out !== undefined && out.byteLength !== expectedBytes) {
    throw new RangeError(
      `Output buffer byteLength ${out.byteLength} does not match expected ${expectedBytes} bytes (${dstW}x${dstH}x4)`,
    );
  }
  const dst = out ?? new Uint8Array(expectedBytes);
  const src = snap.data;
  const srcW = snap.width;
  const srcH = snap.height;

  if (srcW === dstW && srcH === dstH) {
    if (format === "rgba8-straight" && bg === null) {
      dst.set(src);
    } else {
      for (let i = 0; i < expectedBytes; i += 4) {
        writeConvertedPixel(dst, i, src[i]!, src[i + 1]!, src[i + 2]!, src[i + 3]!, format, bg);
      }
    }
  } else {
    const scaleX = dstW / srcW;
    const scaleY = dstH / srcH;
    if (
      Number.isInteger(scaleX) &&
      scaleX >= 1 &&
      Number.isInteger(scaleY) &&
      scaleY >= 1
    ) {
      const dstRowBytes = dstW * 4;
      for (let sy = 0; sy < srcH; sy++) {
        const firstRowStart = sy * scaleY * dstRowBytes;
        let dstOff = firstRowStart;
        let srcOff = sy * srcW * 4;
        for (let sx = 0; sx < srcW; sx++, srcOff += 4) {
          writeConvertedPixel(
            dst,
            dstOff,
            src[srcOff]!,
            src[srcOff + 1]!,
            src[srcOff + 2]!,
            src[srcOff + 3]!,
            format,
            bg,
          );
          if (scaleX > 1) {
            const b0 = dst[dstOff]!;
            const b1 = dst[dstOff + 1]!;
            const b2 = dst[dstOff + 2]!;
            const b3 = dst[dstOff + 3]!;
            for (let rx = 1; rx < scaleX; rx++) {
              const rep = dstOff + rx * 4;
              dst[rep] = b0;
              dst[rep + 1] = b1;
              dst[rep + 2] = b2;
              dst[rep + 3] = b3;
            }
          }
          dstOff += scaleX * 4;
        }
        if (scaleY > 1) {
          const rowSlice = dst.subarray(firstRowStart, firstRowStart + dstRowBytes);
          for (let dy = 1; dy < scaleY; dy++) {
            dst.set(rowSlice, (sy * scaleY + dy) * dstRowBytes);
          }
        }
      }
    } else {
      for (let dy = 0; dy < dstH; dy++) {
        const sy = Math.min(srcH - 1, Math.floor((dy * srcH) / dstH));
        const srcRow = sy * srcW * 4;
        let dstOff = dy * dstW * 4;
        for (let dx = 0; dx < dstW; dx++, dstOff += 4) {
          const sx = Math.min(srcW - 1, Math.floor((dx * srcW) / dstW));
          const srcOff = srcRow + sx * 4;
          writeConvertedPixel(
            dst,
            dstOff,
            src[srcOff]!,
            src[srcOff + 1]!,
            src[srcOff + 2]!,
            src[srcOff + 3]!,
            format,
            bg,
          );
        }
      }
    }
  }

  return {
    rgba: dst,
    width: dstW,
    height: dstH,
    stride: dstW * 4,
    format,
  };
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  return (
    Buffer.compare(
      Buffer.from(a.buffer, a.byteOffset, a.byteLength),
      Buffer.from(b.buffer, b.byteOffset, b.byteLength),
    ) === 0
  );
}

/**
 * Create a direct, browser-free interactive RGBA surface for Quark or any
 * native desktop host. Initializes native/WASM rasterizer and fonts once, then
 * renders frames at 30–60fps without blocking AppKit / UI event loops.
 */
export async function createInteractiveSurface<TData extends Record<string, unknown> = Record<string, unknown>>(
  target: InteractiveSurfaceTarget<TData>,
  options: InteractiveSurfaceOptions<TData> = {},
): Promise<InteractiveSurface<TData>> {
  const isDef = isInteractiveDefinition<TData>(target);
  const renderFn: (ctx: RenderContext<TData>) => RenderOutput = isDef
    ? (ctx) => target.render(ctx as InteractiveRenderContext<TData>)
    : target;

  const width = options.width ?? (isDef ? target.size?.width : undefined) ?? 640;
  const height = options.height ?? (isDef ? target.size?.height : undefined) ?? 640;
  const dpr = options.dpr ?? 1;
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    throw new RangeError("createInteractiveSurface: width and height must be positive numbers");
  }
  if (!Number.isFinite(dpr) || dpr <= 0) {
    throw new RangeError("createInteractiveSurface: dpr must be a positive number");
  }

  const physicalWidth = Math.max(1, Math.round(width * dpr));
  const physicalHeight = Math.max(1, Math.round(height * dpr));
  assertSurfaceDimensions(physicalWidth, physicalHeight);
  const physicalBytes = physicalWidth * physicalHeight * 4;

  const pixelFormat: RgbaPixelFormat = options.pixelFormat ?? "rgba8-straight";
  assertPixelFormat(pixelFormat);
  const bgFloor = resolveBackgroundFloor(options.background);

  const fps = options.fps ?? 30;
  const durationSeconds = options.durationSeconds ?? 8;
  const stateMachine = options.stateMachine ?? (isDef ? target.stateMachine : undefined);
  const stateKey = options.stateKey ?? (isDef ? target.stateKey : undefined) ?? "stateMachine";
  const skipUnchanged = options.skipUnchanged ?? true;
  const backend = await resolveBackend(options.backend, options.worker ?? true);

  let fontBuffers: Uint8Array[] = options.fontBuffers ? [...options.fontBuffers] : [];
  if (fontBuffers.length === 0 && options.defaultFonts !== false) {
    const faces = await loadBundledInter();
    fontBuffers = faces.map((f) => f.data);
  }
  const defaultFontFamily = options.defaultFontFamily ?? (fontBuffers.length > 0 ? "Inter" : undefined);

  const initialBase: Record<string, unknown> = {
    ...(isDef && target.inputs ? (target.inputs.defaults() as Record<string, unknown>) : {}),
    ...(isDef && target.sample ? (target.sample as Record<string, unknown>) : {}),
    ...(options.data ? (options.data as Record<string, unknown>) : {}),
  };

  interface FastSnapCache {
    readonly width: number;
    readonly height: number;
    readonly cell: number;
    readonly format: RgbaPixelFormat;
    readonly background: string | undefined;
    readonly data: Uint8Array;
  }

  let liveData: Record<string, unknown> = { ...initialBase };
  let trace: InteractivePathKeyframe<TData>[] = [];
  let stateEvents: StateMachineEvent[] = [];
  let revision = 0;
  let lastTimeSeconds = 0;
  let lastSvg: string | undefined;
  let lastFastSnap: FastSnapCache | undefined;
  let lastRaster: RgbaRasterResult | undefined;
  let lastLaidOut: MediaElement | undefined;
  let inFlightCount = 0;
  let disposed = false;

  const assertAlive = () => {
    if (disposed) {
      throw new Error("InteractiveSurface has been disposed");
    }
  };

  const prepareFrame = (atSeconds: number, overrides?: Partial<TData>) => {
    assertAlive();
    const t = Math.max(0, atSeconds);
    lastTimeSeconds = t;
    const frameRevision = revision;

    let frameData: Record<string, unknown> = overrides
      ? { ...liveData, ...(overrides as Record<string, unknown>) }
      : { ...liveData };

    let smEval: StateMachineEvaluation | undefined;
    if (stateMachine) {
      smEval = evaluateStateMachine(stateMachine, stateEvents, t, frameData);
      frameData = {
        ...frameData,
        ...smEval.values,
        [stateKey]: smEval,
      };
    }

    const ctx = createPreparedRenderContext<TData>({
      width,
      height,
      fps,
      timeSeconds: t,
      durationSeconds,
      data: frameData as TData,
      ...(options.loop !== undefined ? { loop: options.loop } : {}),
      ...(options.reducedMotion !== undefined ? { reducedMotion: options.reducedMotion } : {}),
      ...(options.assets !== undefined ? { assets: options.assets } : {}),
      ...(options.assetResolver !== undefined ? { assetResolver: options.assetResolver } : {}),
      ...(options.preparedStdlib !== undefined ? { preparedStdlib: options.preparedStdlib } : {}),
    });

    const rawTree = renderFn(ctx);
    assertMediaElement(rawTree, "InteractiveSurface.render()");

    const snap = rgbaRasterSnapshot(rawTree);
    const laidOut = layoutTree(rawTree, { width, height });
    lastLaidOut = laidOut;

    if (
      isEligibleFastRaster(
        rawTree,
        snap,
        width,
        height,
        physicalWidth,
        physicalHeight,
        bgFloor,
      )
    ) {
      return { mode: "raster" as const, t, frameRevision, snap, smEval };
    }

    const svg = lowerSvg(laidOut, {
      width,
      height,
      ...(options.background !== undefined ? { background: options.background } : {}),
    });

    return { mode: "svg" as const, t, frameRevision, laidOut, svg, smEval };
  };

  const reuseCachedFrame = (
    t: number,
    frameRevision: number,
    svg: string,
    smEval: StateMachineEvaluation | undefined,
    out?: Uint8Array,
  ): SurfaceFrameResult => {
    const cached = lastRaster!;
    let rgba = cached.rgba;
    if (out !== undefined) {
      if (out !== cached.rgba) {
        if (out.byteLength !== cached.rgba.byteLength) {
          throw new RangeError(
            `Output buffer byteLength ${out.byteLength} does not match expected ${cached.rgba.byteLength} bytes`,
          );
        }
        out.set(cached.rgba);
        lastRaster = { ...cached, rgba: out };
      }
      rgba = out;
    }
    return {
      ...cached,
      rgba,
      logicalWidth: width,
      logicalHeight: height,
      dpr,
      changed: false,
      timeSeconds: t,
      revision: frameRevision,
      svg,
      ...(smEval !== undefined ? { stateMachine: smEval } : {}),
    };
  };

  const isFastSnapUnchanged = (snap: RgbaRasterSnapshot): boolean =>
    Boolean(
      skipUnchanged &&
        lastFastSnap &&
        lastRaster &&
        lastFastSnap.width === snap.width &&
        lastFastSnap.height === snap.height &&
        lastFastSnap.cell === snap.cell &&
        lastFastSnap.format === pixelFormat &&
        lastFastSnap.background === options.background &&
        bytesEqual(lastFastSnap.data, snap.data),
    );

  const runFastRaster = (
    snap: RgbaRasterSnapshot,
    t: number,
    frameRevision: number,
    smEval: StateMachineEvaluation | undefined,
    out?: Uint8Array,
  ): SurfaceFrameResult => {
    if (isFastSnapUnchanged(snap)) {
      return reuseCachedFrame(t, frameRevision, "", smEval, out);
    }
    const raster = rasterizeFastSnapshot(
      snap,
      physicalWidth,
      physicalHeight,
      pixelFormat,
      bgFloor.kind === "opaque" ? bgFloor.rgb : null,
      out,
    );
    lastSvg = undefined;
    lastFastSnap = {
      width: snap.width,
      height: snap.height,
      cell: snap.cell,
      format: pixelFormat,
      background: options.background,
      data: new Uint8Array(snap.data),
    };
    lastRaster = raster;
    return {
      ...raster,
      logicalWidth: width,
      logicalHeight: height,
      dpr,
      changed: true,
      timeSeconds: t,
      revision: frameRevision,
      svg: "",
      ...(smEval !== undefined ? { stateMachine: smEval } : {}),
    };
  };

  const normalizeBackendResult = (
    raster: RgbaRasterResult,
    out?: Uint8Array,
  ): RgbaRasterResult => {
    let rgba = raster.rgba;
    if (out !== undefined && rgba !== out) {
      if (rgba.byteLength !== out.byteLength) {
        throw new RangeError(
          `Rasterized buffer byteLength ${rgba.byteLength} does not match output buffer byteLength ${out.byteLength}`,
        );
      }
      out.set(rgba);
      rgba = out;
    }
    return {
      rgba,
      width: raster.width,
      height: raster.height,
      format: raster.format ?? pixelFormat,
      stride: raster.stride ?? raster.width * 4,
    };
  };

  const renderSync = (
    atSeconds: number,
    out: Uint8Array | undefined,
    overrides?: Partial<TData>,
  ): SurfaceFrameResult => {
    const prepared = prepareFrame(atSeconds, overrides);
    if (prepared.mode === "raster") {
      return runFastRaster(prepared.snap, prepared.t, prepared.frameRevision, prepared.smEval, out);
    }

    const { t, frameRevision, laidOut, svg, smEval } = prepared;
    if (skipUnchanged && lastSvg === svg && lastRaster) {
      return reuseCachedFrame(t, frameRevision, svg, smEval, out);
    }

    const rawRaster = backend.rasterizeRgba({
      tree: laidOut,
      svg,
      width,
      height,
      dpr,
      fontBuffers,
      pixelFormat,
      ...(out !== undefined ? { out } : {}),
      ...(options.background !== undefined ? { background: options.background } : {}),
      ...(defaultFontFamily !== undefined ? { defaultFontFamily } : {}),
    });
    const raster = normalizeBackendResult(rawRaster, out);

    lastSvg = svg;
    lastFastSnap = undefined;
    lastRaster = raster;

    return {
      ...raster,
      logicalWidth: width,
      logicalHeight: height,
      dpr,
      changed: true,
      timeSeconds: t,
      revision: frameRevision,
      svg,
      ...(smEval !== undefined ? { stateMachine: smEval } : {}),
    };
  };

  return {
    width,
    height,
    dpr,
    physicalWidth,
    physicalHeight,
    pixelFormat,
    get revision(): number {
      return revision;
    },
    backendName: backend.name,
    get rendering(): boolean {
      return inFlightCount > 0;
    },

    setData(patch: Partial<TData>, atSeconds?: number): void {
      assertAlive();
      revision += 1;
      const t = atSeconds ?? lastTimeSeconds;
      liveData = { ...liveData, ...(patch as Record<string, unknown>) };
      trace.push({ atSeconds: Math.max(0, t), data: { ...patch } });
      if (stateMachine) {
        stateEvents.push({
          atSeconds: Math.max(0, t),
          inputs: patch as Record<string, unknown>,
        });
      }
    },

    dispatch(trigger: string, patch?: Partial<TData>, atSeconds?: number): void {
      assertAlive();
      revision += 1;
      const t = atSeconds ?? lastTimeSeconds;
      if (patch) {
        liveData = { ...liveData, ...(patch as Record<string, unknown>) };
      }
      trace.push({
        atSeconds: Math.max(0, t),
        trigger,
        ...(patch ? { data: { ...patch } } : {}),
      });
      if (stateMachine) {
        stateEvents.push({
          atSeconds: Math.max(0, t),
          trigger,
          ...(patch ? { inputs: patch as Record<string, unknown> } : {}),
        });
      }
    },

    renderFrame(atSeconds: number, overrides?: Partial<TData>): SurfaceFrameResult {
      return renderSync(atSeconds, undefined, overrides);
    },

    renderInto(atSeconds: number, out: Uint8Array, overrides?: Partial<TData>): SurfaceFrameResult {
      assertAlive();
      if (!(out instanceof Uint8Array) || out.byteLength !== physicalBytes) {
        throw new RangeError(
          `renderInto output buffer byteLength ${out instanceof Uint8Array ? out.byteLength : "invalid"} does not match expected ${physicalBytes} bytes (${physicalWidth}x${physicalHeight}x4)`,
        );
      }
      return renderSync(atSeconds, out, overrides);
    },

    async renderFrameAsync(atSeconds: number, overrides?: Partial<TData>): Promise<SurfaceFrameResult> {
      const prepared = prepareFrame(atSeconds, overrides);
      if (prepared.mode === "raster") {
        return runFastRaster(prepared.snap, prepared.t, prepared.frameRevision, prepared.smEval);
      }

      const { t, frameRevision, laidOut, svg, smEval } = prepared;
      if (skipUnchanged && lastSvg === svg && lastRaster) {
        return reuseCachedFrame(t, frameRevision, svg, smEval);
      }

      const req: SurfaceRasterRequest = {
        tree: laidOut,
        svg,
        width,
        height,
        dpr,
        fontBuffers,
        pixelFormat,
        ...(options.background !== undefined ? { background: options.background } : {}),
        ...(defaultFontFamily !== undefined ? { defaultFontFamily } : {}),
      };

      inFlightCount += 1;
      try {
        const rawRaster = backend.rasterizeRgbaAsync
          ? await backend.rasterizeRgbaAsync(req)
          : backend.rasterizeRgba(req);
        const raster = normalizeBackendResult(rawRaster);
        if (!disposed) {
          lastSvg = svg;
          lastFastSnap = undefined;
          lastRaster = raster;
        }
        return {
          ...raster,
          logicalWidth: width,
          logicalHeight: height,
          dpr,
          changed: true,
          timeSeconds: t,
          revision: frameRevision,
          svg,
          ...(smEval !== undefined ? { stateMachine: smEval } : {}),
        };
      } finally {
        inFlightCount -= 1;
      }
    },

    hitTest(x: number, y: number): readonly SurfaceHitTarget[] {
      assertAlive();
      if (!lastLaidOut) return [];
      const hits: SurfaceHitTarget[] = [];
      collectHitTargets(lastLaidOut, x, y, 0, 0, hits);
      return hits;
    },

    exportTrace(): readonly InteractivePathKeyframe<TData>[] {
      return trace.map((kf) => ({
        atSeconds: kf.atSeconds,
        ...(kf.trigger !== undefined ? { trigger: kf.trigger } : {}),
        ...(kf.data !== undefined ? { data: { ...kf.data } } : {}),
        ...(kf.step !== undefined ? { step: kf.step } : {}),
        ...(kf.scene !== undefined ? { scene: kf.scene } : {}),
      }));
    },

    reset(data?: Partial<TData>): void {
      assertAlive();
      revision += 1;
      liveData = { ...initialBase, ...(data ? (data as Record<string, unknown>) : {}) };
      trace = [];
      stateEvents = [];
      lastTimeSeconds = 0;
      lastSvg = undefined;
      lastFastSnap = undefined;
      lastRaster = undefined;
      lastLaidOut = undefined;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      backend.dispose?.();
      lastSvg = undefined;
      lastFastSnap = undefined;
      lastRaster = undefined;
      lastLaidOut = undefined;
    },
  };
}

/** Ergonomic alias for `createInteractiveSurface()`. */
export const createSurface = createInteractiveSurface;
