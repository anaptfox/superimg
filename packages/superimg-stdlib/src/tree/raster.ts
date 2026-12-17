import { checkSize } from "../pixel-size.js";
import { colord } from "colord";
import { zlibSync } from "fflate";
import { bytesToBase64 } from "../code/audio/wav.js";
import { Image, type ImageProps } from "./primitives.js";

export interface RasterSurfaceProps extends Omit<ImageProps, "src" | "width" | "height" | "pixelArt" | "fit" | "kenBurns" | "overlay"> {
  /** Key in the host's image resource table. */
  source: string;
  /** Source dimensions in cells. */
  width: number;
  height: number;
  /** Authored pixels per cell. */
  cell?: number;
}

/** One nearest-neighbor image. The host binds the current asset under source. */
export function RasterSurface({ source, width, height, cell = 1, ...box }: RasterSurfaceProps) {
  checkSize(width, height);
  if (!source.trim()) throw new TypeError("RasterSurface needs a nonempty source key");
  if (!Number.isSafeInteger(cell) || cell < 1 ||
      !Number.isSafeInteger(width * cell) || !Number.isSafeInteger(height * cell)) {
    throw new RangeError("Expected a positive integer cell size and safe output dimensions");
  }
  const props = { ...box, rasterWidth: width, rasterHeight: height, src: source, width: width * cell, height: height * cell, pixelArt: true, fit: "fill" as const };
  return Image(props);
}

export type RasterFormat = "indexed" | "rgba";

export interface RgbaRasterSnapshot {
  readonly width: number;
  readonly height: number;
  readonly cell: number;
  readonly format: "rgba";
  readonly data: Uint8Array;
}

const rgbaSnapshotKey = Symbol.for("superimg.rgbaRasterSnapshot");

/** Extract the raw straight-RGBA8 snapshot attached by `Raster({ format: "rgba", ... })`. */
export function rgbaRasterSnapshot(element: unknown): RgbaRasterSnapshot | undefined {
  if (!element || typeof element !== "object") return undefined;
  const direct = (element as { [rgbaSnapshotKey]?: RgbaRasterSnapshot })[rgbaSnapshotKey];
  if (direct) return direct;
  const props = (element as { props?: unknown }).props;
  if (props && typeof props === "object") {
    return (props as { [rgbaSnapshotKey]?: RgbaRasterSnapshot })[rgbaSnapshotKey];
  }
  return undefined;
}

export interface RasterProps extends Omit<ImageProps, "width" | "height" | "src" | "fit" | "kenBurns" | "overlay" | "pixelArt"> {
  /** Dimensions in cells. */
  width: number;
  height: number;
  /** Size of a cell in authored pixels. */
  cell: number;
  /** Pixel buffer format: `"indexed"` (default) or `"rgba"` (straight RGBA8). */
  format?: RasterFormat;
  /** Sample the source image with nearest-neighbor scaling (default `true`). */
  pixelArt?: boolean;
  /** Row-major grayscale/palette indices (`"indexed"`), or straight RGBA8 bytes (`"rgba"`). */
  data: Uint8Array | Uint8ClampedArray | readonly number[];
  palette?: readonly string[];
}

function crc32(bytes: Uint8Array): number {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc;
}

function chunk(tag: string, data: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(data.length + 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  bytes.set(new TextEncoder().encode(tag), 4);
  bytes.set(data, 8);
  view.setUint32(bytes.length - 4, crc32(bytes.subarray(4, -4)));
  return bytes;
}

function png(width: number, height: number, rows: Uint8Array): Uint8Array {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 6], 8); // 8 bits per RGBA channel
  const chunks = [
    Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
    chunk("IHDR", header),
    chunk("IDAT", zlibSync(rows)),
    chunk("IEND", new Uint8Array()),
  ];
  const output = new Uint8Array(chunks.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of chunks) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

/** A one-image pixel grid (indexed or direct straight RGBA8). */
export function Raster({ width, height, cell, data, palette, format = "indexed", pixelArt = true, ...box }: RasterProps) {
  if (format !== "indexed" && format !== "rgba") {
    throw new RangeError(`Invalid Raster format: ${String(format)}`);
  }
  const validDims = [width, height, cell, width * cell, height * cell].every(n => Number.isSafeInteger(n) && n > 0) &&
    width <= 0x7fffffff && height <= 0x7fffffff;
  if (format === "rgba") {
    if (!validDims) {
      throw new RangeError("Raster needs positive integer dimensions and cell size");
    }
    if (palette !== undefined) {
      throw new RangeError('Raster with format "rgba" does not accept a palette');
    }
    if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray) || data.length !== width * height * 4) {
      throw new RangeError('Raster with format "rgba" needs a Uint8Array or Uint8ClampedArray of width * height * 4 bytes');
    }
    const rowBytes = width * 4;
    const stride = 1 + rowBytes;
    const rows = new Uint8Array(stride * height);
    const owned = new Uint8Array(data);
    for (let y = 0; y < height; y++) {
      const srcOffset = y * rowBytes;
      rows.set(owned.subarray(srcOffset, srcOffset + rowBytes), y * stride + 1);
    }
    const src = `data:image/png;base64,${bytesToBase64(png(width, height, rows))}`;
    const image = Image({ ...box, width: width * cell, height: height * cell, src, fit: "fill", pixelArt });
    const snapshot: RgbaRasterSnapshot = { width, height, cell, format: "rgba", data: owned };
    Object.defineProperty(image, rgbaSnapshotKey, { value: snapshot, enumerable: false, configurable: true });
    Object.defineProperty(image.props, rgbaSnapshotKey, { value: snapshot, enumerable: false, configurable: true });
    return image;
  }
  if (!validDims || data.length !== width * height) {
    throw new RangeError("Raster needs positive integer dimensions and cell size, and one byte per cell");
  }
  if (palette && (palette.length === 0 || palette.length > 256)) {
    throw new RangeError("Raster palette needs 1 to 256 colors");
  }
  const colors = Array.from({ length: palette?.length ?? 256 }, (_, index) => {
    if (!palette) return [index, index, index, 255];
    const color = colord(palette[index]!);
    if (!color.isValid()) throw new TypeError(`Invalid Raster palette color at index ${index}`);
    const { r, g, b, a } = color.toRgb();
    return [r, g, b, Math.round(a * 255)];
  });
  const stride = 1 + width * 4;
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = data[y * width + x]!;
      const rgba = Number.isInteger(value) ? colors[value] : undefined;
      if (!rgba) throw new RangeError(`Raster cell (${x}, ${y}) has an invalid byte or palette index`);
      rows.set(rgba, y * stride + 1 + x * 4);
    }
  }
  const src = `data:image/png;base64,${bytesToBase64(png(width, height, rows))}`;
  return Image({ ...box, width: width * cell, height: height * cell, src, fit: "fill", pixelArt });
}
