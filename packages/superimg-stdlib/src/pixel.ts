//! Indexed and direct RGBA8 pixel resources. Only the stable image reference crosses DisplayList v1.
import { Raster, type RasterFormat, type RasterProps } from "./tree/raster.js";
import type { Director } from "./director.js";
import { createPixelTools, type PixelRegion, type PixelTools } from "./pixel-tools.js";
export * from "./pixel-tools.js";
import { createRgbaPen, type RgbaPen } from "./pixel-rgba.js";
export { createRgbaPen, type RgbaColor, type RgbaPen } from "./pixel-rgba.js";
import type { PixelSnapshot } from "./pixel-drawing.js";
export {
  RasterSurface,
  rgbaRasterSnapshot,
  type RasterSurfaceProps,
  type RgbaRasterSnapshot,
  type RasterFormat,
  type RasterProps,
} from "./tree/raster.js";
import { checkSize } from "./pixel-size.js";
import { paletteBytes } from "./pixel-drawing.js";
export {
  pixels, sprite, paletteBytes, diff,
  type PixelColor, type PixelDrawing, type PixelSnapshot, type PixelSprite, type PixelDiff, type StampOptions,
} from "./pixel-drawing.js";

export interface IndexedRasterFrame {
  data: Uint8Array;
  /** Row pitch in bytes. Padding after the final row is optional. */
  stride?: number;
  /** Straight sRGB RGBA8 bytes or one CSS color per entry. */
  palette: Uint8Array | readonly string[];
  width?: number;
  height?: number;
}

export interface RasterPlacement {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  cellAt(x: number, y: number): { x: number; y: number } | null;
}

function checkedPalette(input: IndexedRasterFrame["palette"]) {
  const bytes = Array.isArray(input) ? paletteBytes(input) : input;
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 1024 || bytes.length % 4) {
    throw new RangeError("Expected 1–256 RGBA8 palette entries");
  }
  return bytes;
}

function hexPalette(bytes: Uint8Array): string[] {
  const colors: string[] = [];
  for (let i = 0; i < bytes.length; i += 4) {
    colors.push("#" + Array.from(bytes.subarray(i, i + 4), byte => byte.toString(16).padStart(2, "0")).join(""));
  }
  return colors;
}

export interface PixelSampleContext {
  readonly width: number;
  readonly height: number;
  readonly frame: number;
  /** Tightly packed row-major indices. Write synchronously and never retain this view. */
  readonly data: Uint8Array;
}

export type PixelSpec<T = undefined> = {
  width: number;
  height: number;
  palette: IndexedRasterFrame["palette"];
  /** Create geometry or scratch once per sampler. */
  prepare?: () => T;
  /** Each frame must be independent of previous samples, including out-of-order seeks. */
  sampleInto: (context: PixelSampleContext, prepared: T) => void;
} & ([T] extends [undefined] ? unknown : { prepare: () => T });

export interface PixelSampler {
  /** Clear and fill exactly width × height caller-owned bytes. Discard the output on error. */
  sampleInto(frame: number, data: Uint8Array): void;
  /** An independent frame for Raster({ ...snapshot, cell: 1 }). */
  snapshot(frame: number): PixelSnapshot;
}

export interface PixelDefinition {
  readonly width: number;
  readonly height: number;
  /** An owned copy of the straight RGBA8 palette. Cache this once for playback. */
  readonly palette: Uint8Array;
  createSampler(): PixelSampler;
}

function checkSync(value: unknown, name: string) {
  if (typeof (value as { then?: unknown } | null)?.then === "function") {
    // Report the contract error synchronously even if the returned promise rejects.
    void Promise.resolve(value).catch(() => {});
    throw new TypeError(`definePixels ${name} must be synchronous`);
  }
}

/** Define an indexed pixel source. The host chooses frame rate, duration and playback order. */
export function definePixels<T = undefined>({ width, height, palette, prepare, sampleInto: render }: PixelSpec<T>): PixelDefinition {
  checkSize(width, height);
  if (typeof render !== "function" || (prepare !== undefined && typeof prepare !== "function")) {
    throw new TypeError("definePixels requires sampleInto and optional prepare functions");
  }
  const colors = new Uint8Array(checkedPalette(palette));
  const length = width * height;
  return Object.freeze({
    width, height,
    get palette() { return colors.slice(); },
    createSampler(): PixelSampler {
      const prepared = prepare?.();
      checkSync(prepared, "prepare");
      function sampleInto(frame: number, data: Uint8Array) {
        if (!Number.isSafeInteger(frame) || frame < 0) throw new RangeError("Expected a nonnegative safe integer frame");
        if (!(data instanceof Uint8Array) || data.length !== length) {
          throw new RangeError(`Expected a Uint8Array of exactly ${length} cells`);
        }
        data.fill(0);
        checkSync(render({ width, height, frame, data }, prepared as T), "sampleInto");
        if (colors.length === 1024) return;
        for (let i = 0; i < length; i++) {
          if (data[i]! * 4 >= colors.length) {
            throw new RangeError(`Invalid palette index ${data[i]} at (${i % width}, ${Math.floor(i / width)})`);
          }
        }
      }
      return {
        sampleInto,
        snapshot(frame) {
          const data = new Uint8Array(length);
          sampleInto(frame, data);
          return { width, height, data, palette: hexPalette(colors) };
        },
      };
    },
  });
}

/** One host-owned surface. Input buffers can be reused as soon as update returns. */
export class IndexedRaster {
  readonly width: number;
  readonly height: number;
  #indices?: Uint8Array;
  #palette = new Uint8Array(0);
  #listeners = new Set<() => void>();
  #indexRevision = 0;
  #paletteRevision = 0;
  #scratch?: { context: CanvasRenderingContext2D; image: ImageData; dirty: boolean };

  constructor(width: number, height: number) {
    checkSize(width, height);
    this.width = width;
    this.height = height;
  }

  get ready() { return this.#indices !== undefined; }

  /** Notify after a complete change. Unchanged frames and rejected updates are silent. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  }

  /** Freeze an independent, tightly packed frame for portable Raster authoring. */
  snapshot(): PixelSnapshot {
    if (!this.#indices) throw new Error("Update the raster before taking a snapshot");
    return { width: this.width, height: this.height, data: this.#indices.slice(), palette: hexPalette(this.#palette) };
  }

  /** Encode at source resolution only when a portable image is requested. */
  toDataURL(): string {
    return Raster({ ...this.snapshot(), cell: 1 }).props.src;
  }

  get indexRevision() { return this.#indexRevision; }
  get paletteRevision() { return this.#paletteRevision; }

  /** Validate the entire update before publishing either revision. */
  update({ data, palette, stride = this.width, width = this.width, height = this.height }: IndexedRasterFrame): void {
    if (width !== this.width || height !== this.height) throw new RangeError("Raster dimensions differ from surface");
    if (!(data instanceof Uint8Array) || !Number.isSafeInteger(stride) || stride < width ||
        (height - 1) * stride + width > data.length) {
      throw new RangeError("Invalid raster stride or incomplete rows");
    }
    const colors = checkedPalette(palette);
    let changed = !this.#indices;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const value = data[y * stride + x]!;
        if (value * 4 >= colors.length) throw new RangeError(`Invalid palette index ${value} at (${x}, ${y})`);
        if (!changed && this.#indices![y * width + x] !== value) changed = true;
      }
    }
    if (changed) {
      const owned = this.#indices ??= new Uint8Array(width * height);
      if (stride === width) owned.set(data.subarray(0, owned.length));
      else for (let y = 0; y < height; y++) {
        owned.set(data.subarray(y * stride, y * stride + width), y * width);
      }
      this.#indexRevision++;
      if (this.#scratch) this.#scratch.dirty = true;
    }
    const recolored = colors.length !== this.#palette.length || colors.some((v, i) => this.#palette[i] !== v);
    if (recolored) {
      this.#palette = new Uint8Array(colors);
      this.#paletteRevision++;
      if (this.#scratch) this.#scratch.dirty = true;
    }
    if (changed || recolored) {
      for (const listener of [...this.#listeners]) listener();
    }
  }

  updatePalette(palette: IndexedRasterFrame["palette"]): void {
    if (!this.#indices) throw new Error("Update the raster before changing its palette");
    this.update({ data: this.#indices, palette });
  }

  /** Expand to straight RGBA8, reusing a caller-owned output buffer if supplied. */
  rgba<T extends Uint8Array | Uint8ClampedArray>(out: T): T;
  rgba(): Uint8Array;
  rgba(out: Uint8Array | Uint8ClampedArray = new Uint8Array(this.width * this.height * 4)) {
    if (!this.#indices) throw new Error("Update the raster before drawing");
    if (out.length !== this.#indices.length * 4) throw new RangeError("Expected four output bytes per cell");
    const colors = this.#palette;
    for (let i = 0; i < this.#indices.length; i++) {
      const c = this.#indices[i]! * 4;
      out[i * 4] = colors[c]!;
      out[i * 4 + 1] = colors[c + 1]!;
      out[i * 4 + 2] = colors[c + 2]!;
      out[i * 4 + 3] = colors[c + 3]!;
    }
    return out;
  }

  /** Center in physical pixels. A viewport smaller than 1× has no integer fit. */
  integerFit(viewWidth: number, viewHeight: number): RasterPlacement | null {
    if (![viewWidth, viewHeight].every(Number.isSafeInteger)) return null;
    const scale = Math.floor(Math.min(viewWidth / this.width, viewHeight / this.height));
    if (scale < 1) return null;
    const width = this.width * scale, height = this.height * scale;
    const x = Math.floor((viewWidth - width) / 2), y = Math.floor((viewHeight - height) / 2);
    return {
      x, y, width, height, scale,
      cellAt(px, py) {
        return px >= x && px < x + width && py >= y && py < y + height
          ? { x: Math.floor((px - x) / scale), y: Math.floor((py - y) / scale) }
          : null;
      },
    };
  }

  /** Composite over a browser canvas in backing pixels. The host clears the target. */
  draw(target: CanvasRenderingContext2D): RasterPlacement | null {
    const placement = this.integerFit(target.canvas.width, target.canvas.height);
    if (!placement) return null;
    if (!this.#scratch) {
      const canvas = target.canvas.ownerDocument.createElement("canvas");
      canvas.width = this.width;
      canvas.height = this.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas 2D is unavailable");
      this.#scratch = { context, image: context.createImageData(this.width, this.height), dirty: true };
    }
    const scratch = this.#scratch;
    if (scratch.dirty) {
      this.rgba(scratch.image.data);
      scratch.context.putImageData(scratch.image, 0, 0);
      scratch.dirty = false;
    }
    target.save();
    try {
      target.resetTransform();
      target.imageSmoothingEnabled = false;
      target.drawImage(scratch.context.canvas, placement.x, placement.y, placement.width, placement.height);
    } finally {
      target.restore();
    }
    return placement;
  }
}

/** Inspection data stays local to the tree. DisplayList and HTML get one portable image. */
export interface PixelFrameSnapshot {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly data: Uint8Array;
  readonly palette: Uint8Array;
  readonly regions: readonly PixelRegion[];
  readonly camera: { readonly x: number; readonly y: number; readonly zoom: number };
  readonly names?: Readonly<Record<string, number>>;
}

const snapshotKey = Symbol.for("superimg.pixelSnapshot");

export function pixelFrameSnapshot(element: { props: object }): PixelFrameSnapshot | undefined {
  return (element.props as { [snapshotKey]?: PixelFrameSnapshot })[snapshotKey];
}

/** Discrete scene time. A paused world samples the same frame for the whole named phase. */
interface PixelClock {
  readonly frame: number;
  readonly fps: number;
  readonly seconds: number;
  readonly total: number;
  readonly progress: number;
  readonly loop: boolean;
  readonly dt: number;
  readonly prev: number;
  readonly next: number;
}
export interface PixelTime<P extends string = string> extends PixelClock {
  pauseDuring(phase: P): PixelClock;
}

export interface PixelRenderContext<P extends string = string> extends PixelTools, PixelSampleContext {
  readonly director: [P] extends [never] ? undefined : Director<P>;
  readonly time: PixelTime<P>;
}

export interface RgbaPixelRenderContext<P extends string = string> {
  readonly draw: RgbaPen;
  readonly regions: PixelRegion[];
  readonly frame: number;
  readonly time: PixelTime<P>;
  readonly director: [P] extends [never] ? undefined : Director<P>;
  readonly width: number;
  readonly height: number;
  /** Tightly packed row-major straight RGBA8 bytes (`width * height * 4`). Write synchronously and never retain this view. */
  readonly data: Uint8Array;
}

interface PixelLayerProps<P extends string> extends Omit<RasterProps, "palette" | "data" | "cell" | "format"> {
  format?: "indexed";
  /** Whole output pixels per grid cell. */
  scale?: number;
  palette: IndexedRasterFrame["palette"];
  names?: Readonly<Record<string, number>>;
  render(ctx: PixelRenderContext<P>): void;
}

interface RgbaPixelLayerProps<P extends string> extends Omit<RasterProps, "palette" | "data" | "cell" | "format"> {
  format: "rgba";
  /** Whole output pixels per grid cell. */
  scale?: number;
  palette?: never;
  names?: never;
  render(ctx: RgbaPixelRenderContext<P>): void;
}

/** Pass ctx.director(phases) to enable typed pauseDuring() windows. */
export type IndexedPixelsProps<P extends string = never> = PixelLayerProps<P> & (
  [P] extends [never] ? { director?: never } : { director: Director<P> }
);

/** Direct 32-bit straight RGBA8 pixel layer props. */
export type RgbaPixelsProps<P extends string = never> = RgbaPixelLayerProps<P> & (
  [P] extends [never] ? { director?: never } : { director: Director<P> }
);

/** Pass ctx.director(phases) to enable typed pauseDuring() windows. */
export type PixelsProps<P extends string = never> = (PixelLayerProps<P> | RgbaPixelLayerProps<P>) & (
  [P] extends [never] ? { director?: never } : { director: Director<P> }
);

function pauseTime(clock: PixelClock, start: number, end: number): PixelClock {
  const { fps, loop } = clock;
  const first = Math.round(start * fps);
  const length = Math.round(end * fps) - first;
  const total = Math.max(1, clock.total - length);
  const frame = Math.min(total - 1, Math.max(first, clock.frame - length), clock.frame);
  return {
    frame, fps, loop, total, seconds: frame / fps, dt: 1 / fps,
    progress: total > 1 ? frame / (total - 1) : 0,
    prev: frame > 0 ? frame - 1 : loop ? total - 1 : 0,
    next: frame < total - 1 ? frame + 1 : loop ? 0 : total - 1,
  };
}

/** Sample a seekable indexed or direct RGBA8 pixel image inside the normal video render and export path. */
export function Pixels<P extends string = never>(
  ctx: { time: PixelClock },
  props: RgbaPixelsProps<P>,
): ReturnType<typeof Raster>;
export function Pixels<P extends string = never>(
  ctx: { time: PixelClock },
  props: IndexedPixelsProps<P>,
): ReturnType<typeof Raster>;
export function Pixels<P extends string = never>(
  ctx: { time: PixelClock },
  props: PixelsProps<P>,
): ReturnType<typeof Raster>;
export function Pixels<P extends string>(
  ctx: { time: PixelClock },
  {
    width,
    height,
    scale = 1,
    format = "indexed",
    pixelArt,
    palette,
    names,
    director,
    render,
    ...box
  }: Omit<RasterProps, "palette" | "data" | "cell" | "format"> & {
    format?: RasterFormat;
    scale?: number;
    palette?: IndexedRasterFrame["palette"];
    names?: Readonly<Record<string, number>>;
    director?: Director<P>;
    render: ((ctx: PixelRenderContext<P>) => void) | ((ctx: RgbaPixelRenderContext<P>) => void);
  },
): ReturnType<typeof Raster> {
  checkSize(width, height);
  if (!Number.isSafeInteger(scale) || scale < 1 || !Number.isSafeInteger(scale * width) || !Number.isSafeInteger(scale * height)) {
    throw new RangeError("Pixels scale must be a positive integer with safe output dimensions");
  }
  if (format !== "indexed" && format !== "rgba") {
    throw new RangeError(`Invalid Pixels format: ${String(format)}`);
  }
  const time: PixelTime<P> = {
    ...ctx.time,
    pauseDuring(phase) {
      const span = director?.phases.find(item => item.name === phase);
      if (!span) throw new RangeError("Unknown pixel pause phase: " + phase);
      return pauseTime(ctx.time, span.startSec, span.endSec);
    },
  };
  if (format === "rgba") {
    if (palette !== undefined) {
      throw new RangeError('Pixels with format "rgba" does not accept a palette');
    }
    if (names !== undefined) {
      throw new RangeError('Pixels with format "rgba" does not accept palette names');
    }
    const data = new Uint8Array(width * height * 4);
    const draw = createRgbaPen(data, width, height);
    const result = (render as (ctx: RgbaPixelRenderContext<P>) => void)({
      draw,
      regions: draw.regions,
      frame: time.frame,
      time,
      director: director as RgbaPixelRenderContext<P>["director"],
      width,
      height,
      data,
    });
    checkSync(result, "render");
    return Raster({
      ...box,
      width,
      height,
      cell: scale,
      format: "rgba",
      data,
      ...(pixelArt !== undefined ? { pixelArt } : {}),
    });
  }
  const colors = new Uint8Array(checkedPalette(palette!));
  for (const [name, index] of Object.entries(names ?? {})) {
    if (!name.trim() || !Number.isInteger(index) || index < 0 || index >= colors.length / 4) {
      throw new RangeError("Invalid named pixel color: " + name);
    }
  }
  const data = new Uint8Array(width * height);
  const tools = createPixelTools({ width, height, data });
  const result = (render as (ctx: PixelRenderContext<P>) => void)({
    ...tools,
    frame: time.frame,
    time,
    director: director as PixelRenderContext<P>["director"],
    width,
    height,
    data,
  });
  checkSync(result, "render");
  const snapshot: PixelFrameSnapshot = {
    width, height, scale, data: data.slice(), palette: colors,
    regions: tools.regions.map(region => ({ ...region })), camera: { ...tools.camera.transform },
    ...(names ? { names: { ...names } } : {}),
  };
  const image = Raster({
    ...box,
    width,
    height,
    cell: scale,
    data,
    palette: hexPalette(colors),
    ...(pixelArt !== undefined ? { pixelArt } : {}),
  });
  Object.assign(image.props, { [snapshotKey]: snapshot });
  return image;
}
