import { colord } from "colord";
import { zlibSync } from "fflate";
import { bytesToBase64 } from "../code/audio/wav.js";
import { Image, type ImageProps } from "./primitives.js";

export interface RasterProps extends Omit<ImageProps, "width" | "height" | "src" | "fit" | "kenBurns" | "overlay" | "pixelArt"> {
  /** Dimensions in cells. */
  width: number;
  height: number;
  /** Size of a cell in authored pixels. */
  cell: number;
  /** Row-major grayscale bytes, or palette indices when a palette is supplied. */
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

/** A one-image, nearest-neighbor pixel grid. */
export function Raster({ width, height, cell, data, palette, ...box }: RasterProps) {
  if (![width, height, cell, width * cell, height * cell].every(n => Number.isSafeInteger(n) && n > 0) ||
      width > 0x7fffffff || height > 0x7fffffff || data.length !== width * height) {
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
  return Image({ ...box, width: width * cell, height: height * cell, src, fit: "fill", pixelArt: true });
}
