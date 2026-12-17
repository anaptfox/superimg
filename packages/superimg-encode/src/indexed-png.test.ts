import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  encodeCompactPng,
  encodeIndexedPngIfSmallPalette,
  isIndexedPng,
  optimizePngBuffer,
} from "./indexed-png.js";
import { copyFileAtomic, writeFileAtomic, writeFileAtomicSync } from "./atomic-fs.js";

function readChunkTypes(png: Uint8Array): string[] {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const types: string[] = [];
  let offset = 8;
  while (offset + 12 <= png.byteLength) {
    const length = view.getUint32(offset);
    const type = Buffer.from(png.subarray(offset + 4, offset + 8)).toString("ascii");
    types.push(type);
    offset += 12 + length;
  }
  return types;
}

describe("indexed-png lossless PLTE/tRNS fast path", () => {
  it("encodes <= 256 opaque RGBA colors with bit-for-bit parity and omits tRNS", async () => {
    const width = 64;
    const height = 48;
    const rgba = Buffer.alloc(width * height * 4);
    const palette: Array<[number, number, number]> = [
      [15, 23, 42],
      [248, 250, 252],
      [56, 189, 248],
      [251, 191, 36],
      [244, 63, 94],
    ];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = ((Math.floor(x / 8) + Math.floor(y / 8)) % palette.length);
        const [r, g, b] = palette[idx]!;
        const off = (y * width + x) * 4;
        rgba[off] = r;
        rgba[off + 1] = g;
        rgba[off + 2] = b;
        rgba[off + 3] = 255;
      }
    }

    const encoded = encodeIndexedPngIfSmallPalette(rgba, width, height);
    expect(encoded).not.toBeNull();
    expect(isIndexedPng(encoded!)).toBe(true);
    const chunks = readChunkTypes(encoded!);
    expect(chunks).toEqual(["IHDR", "PLTE", "IDAT", "IEND"]);

    const decoded = await sharp(encoded!).ensureAlpha().raw().toBuffer();
    expect(decoded.equals(rgba)).toBe(true);
  });

  it("encodes <= 256 RGBA colors with alpha via tRNS with bit-for-bit parity", async () => {
    const width = 32;
    const height = 32;
    const rgba = Buffer.alloc(width * height * 4);
    const colors: Array<[number, number, number, number]> = [
      [10, 20, 30, 255],
      [255, 0, 128, 0],
      [56, 189, 248, 128],
      [251, 191, 36, 200],
      [255, 255, 255, 255],
    ];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const c = colors[(x + y * 3) % colors.length]!;
        const off = (y * width + x) * 4;
        rgba[off] = c[0];
        rgba[off + 1] = c[1];
        rgba[off + 2] = c[2];
        rgba[off + 3] = c[3];
      }
    }

    const encoded = encodeIndexedPngIfSmallPalette(rgba, width, height);
    expect(encoded).not.toBeNull();
    expect(isIndexedPng(encoded!)).toBe(true);
    const chunks = readChunkTypes(encoded!);
    expect(chunks).toEqual(["IHDR", "PLTE", "tRNS", "IDAT", "IEND"]);

    const decoded = await sharp(encoded!).ensureAlpha().raw().toBuffer();
    expect(decoded.equals(rgba)).toBe(true);
  });

  it("accepts exactly 256 unique RGBA colors and rejects 257", async () => {
    const width = 32;
    const height = 16;
    const rgba256 = Buffer.alloc(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      const color = i % 256;
      const off = i * 4;
      rgba256[off] = color;
      rgba256[off + 1] = (color * 3) & 255;
      rgba256[off + 2] = (color * 7) & 255;
      rgba256[off + 3] = color < 16 ? color * 16 : 255;
    }

    const indexed = encodeIndexedPngIfSmallPalette(rgba256, width, height);
    expect(indexed).not.toBeNull();
    expect(isIndexedPng(indexed!)).toBe(true);
    expect((await sharp(indexed!).ensureAlpha().raw().toBuffer()).equals(rgba256)).toBe(true);

    // Change one pixel to a 257th unique RGBA color.
    const rgba257 = Buffer.from(rgba256);
    rgba257[256 * 4] = 1;
    rgba257[256 * 4 + 1] = 2;
    rgba257[256 * 4 + 2] = 3;
    rgba257[256 * 4 + 3] = 4;
    expect(encodeIndexedPngIfSmallPalette(rgba257, width, height)).toBeNull();

    // encodeCompactPng falls back to truecolor PNG with bit-for-bit parity.
    const fallback = await encodeCompactPng(rgba257, width, height);
    expect(isIndexedPng(fallback)).toBe(false);
    expect((await sharp(fallback).ensureAlpha().raw().toBuffer()).equals(rgba257)).toBe(true);
  });

  it("early-exits on large > 256-color gradients and optimizes truecolor palette-sparse PNGs", async () => {
    // Large gradient frame (> 4096 pixels, > 256 colors) hits pre-probe early exit.
    const gradW = 256;
    const gradH = 64;
    const grad = Buffer.alloc(gradW * gradH * 4);
    for (let y = 0; y < gradH; y++) {
      for (let x = 0; x < gradW; x++) {
        const off = (y * gradW + x) * 4;
        grad[off] = x;
        grad[off + 1] = y * 4;
        grad[off + 2] = (x + y) & 255;
        grad[off + 3] = 255;
      }
    }
    expect(encodeIndexedPngIfSmallPalette(grad, gradW, gradH)).toBeNull();

    // Crisp 6-color 512x512 truecolor PNG shrinks cleanly via optimizePngBuffer.
    const w = 512;
    const h = 512;
    const flat = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const band = ((x >> 5) ^ (y >> 5)) & 3;
        const off = (y * w + x) * 4;
        flat[off] = band * 60 + 20;
        flat[off + 1] = band * 40 + 40;
        flat[off + 2] = 220 - band * 50;
        flat[off + 3] = 255;
      }
    }
    const truecolorPng = await sharp(flat, { raw: { width: w, height: h, channels: 4 } })
      .png({ compressionLevel: 1 })
      .toBuffer();
    const optimized = await optimizePngBuffer(truecolorPng);
    expect(isIndexedPng(optimized)).toBe(true);
    expect(optimized.byteLength).toBeLessThan(truecolorPng.byteLength);
    expect((await sharp(optimized).ensureAlpha().raw().toBuffer()).equals(flat)).toBe(true);

    // Already-indexed PNG is returned verbatim without re-encoding.
    const secondPass = await optimizePngBuffer(optimized);
    expect(secondPass).toBe(optimized);
  });
});

describe("atomic-fs helpers", () => {
  it("atomically writes and copies files without leaving temporary siblings", async () => {
    const dir = await mkdtemp(join(tmpdir(), "superimg-atomic-fs-"));
    try {
      const asyncDest = join(dir, "nested", "a.bin");
      await writeFileAtomic(asyncDest, Buffer.from("first"));
      await writeFileAtomic(asyncDest, Buffer.from("second"));
      expect(await readFile(asyncDest, "utf8")).toBe("second");

      const syncDest = join(dir, "nested", "b.bin");
      writeFileAtomicSync(syncDest, "sync-data");
      expect(await readFile(syncDest, "utf8")).toBe("sync-data");

      const src = join(dir, "src.bin");
      const copyDest = join(dir, "nested", "c.bin");
      await writeFile(src, "copied-payload");
      await copyFileAtomic(src, copyDest);
      expect(await readFile(copyDest, "utf8")).toBe("copied-payload");

      const entries = await readdir(join(dir, "nested"));
      expect(entries.sort()).toEqual(["a.bin", "b.bin", "c.bin"]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
