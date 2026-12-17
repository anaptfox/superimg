//! Lossless 8-bit indexed PNG (`PLTE` + optional `tRNS`) encoder for palette-sparse frames.
//!
//! Pixel art, crisp SVG/vector scenes, and UI/text cards frequently contain <= 256 unique
//! RGBA colors. Encoding them as 8-bit indexed PNG (color type 3, filter 0) preserves
//! bit-for-bit RGBA equality while shrinking files by 10x-100x over 32-bit truecolor PNG.
//! Photographic or high-color frames exit early in microseconds and fall back to truecolor.

import { deflateSync, crc32 as nodeCrc32 } from "node:zlib";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IEND_CHUNK = Buffer.from([
  0x00, 0x00, 0x00, 0x00,
  0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

let crcTable: Uint32Array | undefined;

function crc32Fallback(buffer: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : c >>> 1;
      }
      crcTable[n] = c;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = crcTable[(crc ^ buffer[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function computeCrc32(buffer: Uint8Array): number {
  if (typeof nodeCrc32 === "function") {
    return nodeCrc32(buffer) >>> 0;
  }
  return crc32Fallback(buffer);
}

function writeChunk(type: string, data: Uint8Array): Buffer {
  const length = data.byteLength;
  const chunk = Buffer.allocUnsafe(12 + length);
  chunk.writeUInt32BE(length, 0);
  chunk.write(type, 4, 4, "ascii");
  if (length > 0) {
    chunk.set(data, 8);
  }
  const crc = computeCrc32(chunk.subarray(4, 8 + length));
  chunk.writeUInt32BE(crc, 8 + length);
  return chunk;
}

function clampCompression(level: number | undefined, fallback: number): number {
  if (typeof level !== "number" || !Number.isFinite(level)) return fallback;
  return Math.max(0, Math.min(9, Math.round(level)));
}

export interface IndexedPngOptions {
  /** zlib deflate level (0-9). Default: 4. */
  readonly compressionLevel?: number;
  /** Maximum unique RGBA colors allowed for indexed encoding (1-256). Default: 256. */
  readonly maxColors?: number;
}

/** True when `bytes` starts with a PNG signature + IHDR declaring indexed color (type 3). */
export function isIndexedPng(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 29) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  // Bytes 12..15 = "IHDR", byte 24 = bitDepth, byte 25 = colorType (3 = indexed)
  return (
    bytes[12] === 0x49 &&
    bytes[13] === 0x48 &&
    bytes[14] === 0x44 &&
    bytes[15] === 0x52 &&
    bytes[25] === 3
  );
}

/**
 * Attempt to encode raw 8-bit RGBA pixels as an exact, bit-for-bit lossless 8-bit indexed
 * PNG (`color_type = 3`, `PLTE` + optional `tRNS`).
 *
 * Returns `null` immediately once more than `maxColors` (default 256) unique RGBA colors
 * are observed, allowing callers to fall back to truecolor PNG with negligible overhead.
 */
export function encodeIndexedPngIfSmallPalette(
  rgba: Uint8Array,
  width: number,
  height: number,
  options: IndexedPngOptions = {},
): Buffer | null {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    return null;
  }
  const pixelCount = width * height;
  if (rgba.byteLength !== pixelCount * 4) {
    return null;
  }
  const maxColors = Math.max(1, Math.min(256, Math.floor(options.maxColors ?? 256)));
  const compressionLevel = clampCompression(options.compressionLevel, 4);

  const alignedU32 =
    (rgba.byteOffset & 3) === 0
      ? new Uint32Array(rgba.buffer, rgba.byteOffset, pixelCount)
      : null;

  // Fast strided pre-probe on larger frames: photographic/gradient frames exit in microseconds
  // without allocating the full scanlines buffer.
  if (pixelCount > 4096) {
    const probeColors = new Set<number>();
    const stride = Math.max(1, Math.floor(pixelCount / 1024));
    let lastProbeKey = -1;
    for (let p = 0; p < pixelCount; p += stride) {
      let key: number;
      if (alignedU32 !== null) {
        key = alignedU32[p]!;
      } else {
        const off = p * 4;
        key =
          ((rgba[off]! << 24) |
            (rgba[off + 1]! << 16) |
            (rgba[off + 2]! << 8) |
            rgba[off + 3]!) >>>
          0;
      }
      if (key !== lastProbeKey) {
        lastProbeKey = key;
        probeColors.add(key);
        if (probeColors.size > maxColors) return null;
      }
    }
  }

  const paletteMap = new Map<number, number>();
  const paletteRgb = new Uint8Array(maxColors * 3);
  const paletteAlpha = new Uint8Array(maxColors);
  let paletteCount = 0;
  let lastNonOpaqueIndex = -1;

  // Each scanline has 1 filter byte + `width` 8-bit palette indices.
  // Keep two tiny L1-resident row buffers so each scanline can pick Filter 0 (None)
  // vs Filter 2 (Up) — turning vertically repeating pixel-art/UI rows into all-zero runs.
  const strideBytes = width + 1;
  const scanlines = Buffer.allocUnsafe(height * strideBytes);
  let curRow = new Uint8Array(width);
  let prevRow = new Uint8Array(width);

  let lastKey = -1;
  let lastIdx = 0;
  let pixelIndex = 0;

  for (let y = 0; y < height; y++) {
    let sameLeft = 0;
    let sameUp = 0;
    let prevXIdx = -1;

    for (let x = 0; x < width; x++) {
      const p = pixelIndex++;
      let key: number;
      if (alignedU32 !== null) {
        key = alignedU32[p]!;
      } else {
        const off = p * 4;
        key =
          ((rgba[off]! << 24) |
            (rgba[off + 1]! << 16) |
            (rgba[off + 2]! << 8) |
            rgba[off + 3]!) >>>
          0;
      }

      let idx: number;
      if (key === lastKey) {
        idx = lastIdx;
      } else {
        const existing = paletteMap.get(key);
        if (existing !== undefined) {
          idx = existing;
        } else {
          if (paletteCount >= maxColors) return null;
          idx = paletteCount++;
          paletteMap.set(key, idx);
          const off = p * 4;
          const pOff = idx * 3;
          paletteRgb[pOff] = rgba[off]!;
          paletteRgb[pOff + 1] = rgba[off + 1]!;
          paletteRgb[pOff + 2] = rgba[off + 2]!;
          const a = rgba[off + 3]!;
          paletteAlpha[idx] = a;
          if (a < 255) lastNonOpaqueIndex = idx;
        }
        lastKey = key;
        lastIdx = idx;
      }
      curRow[x] = idx;
      if (idx === prevXIdx) sameLeft++;
      if (y > 0 && idx === prevRow[x]) sameUp++;
      prevXIdx = idx;
    }

    const rowOut = y * strideBytes;
    if (y > 0 && sameUp > sameLeft) {
      scanlines[rowOut] = 2; // Filter type 2 (Up)
      for (let x = 0; x < width; x++) {
        scanlines[rowOut + 1 + x] = (curRow[x]! - prevRow[x]!) & 0xff;
      }
    } else {
      scanlines[rowOut] = 0; // Filter type 0 (None)
      scanlines.set(curRow, rowOut + 1);
    }

    const swap = prevRow;
    prevRow = curRow;
    curRow = swap;
  }

  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth = 8
  ihdr[9] = 3; // color type = 3 (indexed)
  ihdr[10] = 0; // compression = deflate
  ihdr[11] = 0; // filter = adaptive (standard)
  ihdr[12] = 0; // interlace = none

  const plte = paletteRgb.subarray(0, paletteCount * 3);
  const idat = deflateSync(scanlines, { level: compressionLevel });

  const chunks: Buffer[] = [
    PNG_SIGNATURE,
    writeChunk("IHDR", ihdr),
    writeChunk("PLTE", plte),
  ];
  if (lastNonOpaqueIndex >= 0) {
    chunks.push(writeChunk("tRNS", paletteAlpha.subarray(0, lastNonOpaqueIndex + 1)));
  }
  chunks.push(writeChunk("IDAT", idat), IEND_CHUNK);

  return Buffer.concat(chunks);
}

/**
 * Encode raw 8-bit RGBA pixels to the most compact lossless PNG:
 * uses 8-bit indexed `PLTE` (+ `tRNS`) when <= 256 unique RGBA colors are present,
 * falling back to sharp truecolor PNG otherwise.
 */
export async function encodeCompactPng(
  rgba: Uint8Array,
  width: number,
  height: number,
  options: IndexedPngOptions = {},
): Promise<Buffer> {
  const compressionLevel = clampCompression(options.compressionLevel, 4);
  const indexed = encodeIndexedPngIfSmallPalette(rgba, width, height, {
    ...options,
    compressionLevel,
  });
  if (indexed !== null) return indexed;

  const { default: sharp } = await import("sharp");
  return sharp(rgba, { raw: { width, height, channels: 4 } })
    .png({ compressionLevel, adaptiveFiltering: true })
    .toBuffer();
}

/**
 * Losslessly shrink an already-encoded PNG buffer to 8-bit indexed `PLTE` (+ `tRNS`)
 * if it contains <= 256 unique RGBA colors and the indexed encoding is strictly smaller.
 *
 * Already-indexed PNGs and > 256-color images are returned unchanged.
 */
export async function optimizePngBuffer(
  png: Uint8Array,
  options: IndexedPngOptions = {},
): Promise<Uint8Array> {
  if (isIndexedPng(png)) return png;
  const { default: sharp } = await import("sharp");
  const { data, info } = await sharp(png)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const indexed = encodeIndexedPngIfSmallPalette(data, info.width, info.height, options);
  if (indexed !== null && indexed.byteLength < png.byteLength) {
    return indexed;
  }
  return png;
}
