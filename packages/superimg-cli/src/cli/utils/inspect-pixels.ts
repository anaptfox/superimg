import sharp from "sharp";
import { encodeCompactPng } from "@superimg/node/internal";

export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PixelFrame {
  width: number;
  height: number;
  rgba: Buffer;
}

export interface PixelMetrics {
  changedPixels: number | null;
  changedPercent: number | null;
  inkPixels: number;
  inkMovedPercent: number | null;
}

export async function decodeFrame(png: Uint8Array): Promise<PixelFrame> {
  const { data, info } = await sharp(png).toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, rgba: data };
}

export function encodeFrame({ rgba, width, height }: PixelFrame): Promise<Buffer> {
  return encodeCompactPng(rgba, width, height);
}

function packedColor(rgba: Buffer, pixel: number): number {
  // Transparent pixels may carry arbitrary hidden RGB values.
  return rgba[pixel + 3] === 0 ? 0 : rgba.readUInt32LE(pixel);
}

export async function parseBackground(color: string): Promise<number> {
  const rgba = await sharp({ create: { width: 1, height: 1, channels: 4, background: color } }).raw().toBuffer();
  return packedColor(rgba, 0);
}

export function modalBackground(
  { rgba, width, height }: PixelFrame,
  region: PixelRect = { x: 0, y: 0, width, height },
): number {
  const counts = new Map<number, number>();
  for (let y = region.y; y < region.y + region.height; y++) {
    let pixel = (y * width + region.x) * 4;
    const end = pixel + region.width * 4;
    for (; pixel < end; pixel += 4) {
      const color = packedColor(rgba, pixel);
      counts.set(color, (counts.get(color) ?? 0) + 1);
    }
  }
  let mode = 0;
  let highest = 0;
  for (const [color, count] of counts) {
    // Map insertion order breaks ties in row-major order.
    if (count > highest) {
      mode = color;
      highest = count;
    }
  }
  return mode;
}

function pixelChanged(current: Buffer, previous: Buffer, pixel: number, threshold: number): boolean {
  const alpha = current[pixel + 3]!;
  const previousAlpha = previous[pixel + 3]!;
  if (Math.abs(alpha - previousAlpha) > threshold) return true;
  for (let channel = 0; channel < 3; channel++) {
    const value = alpha === 0 ? 0 : current[pixel + channel]!;
    const prior = previousAlpha === 0 ? 0 : previous[pixel + channel]!;
    if (Math.abs(value - prior) > threshold) return true;
  }
  return false;
}

export function measurePixels(
  current: PixelFrame,
  previous: PixelFrame | undefined,
  threshold: number,
  background: number,
  region: PixelRect = { x: 0, y: 0, width: current.width, height: current.height },
): PixelMetrics {
  let inkPixels = 0;
  let changes = 0;
  for (let y = region.y; y < region.y + region.height; y++) {
    let pixel = (y * current.width + region.x) * 4;
    const end = pixel + region.width * 4;
    for (; pixel < end; pixel += 4) {
      if (packedColor(current.rgba, pixel) !== background) inkPixels++;
      if (previous && pixelChanged(current.rgba, previous.rgba, pixel, threshold)) changes++;
    }
  }
  return {
    changedPixels: previous ? changes : null,
    changedPercent: previous ? 100 * changes / (region.width * region.height) : null,
    inkPixels,
    inkMovedPercent: previous && inkPixels > 0 ? 100 * changes / inkPixels : null,
  };
}

export function changedImage(current: PixelFrame, previous: PixelFrame | undefined, threshold: number) {
  const rgba = Buffer.from(current.rgba);
  let changedPixels = 0;
  for (let pixel = 0; pixel < rgba.length; pixel += 4) {
    if (previous && pixelChanged(current.rgba, previous.rgba, pixel, threshold)) {
      changedPixels++;
      rgba.writeUInt32LE(0xff0000ff, pixel); // RGBA red
    } else {
      rgba[pixel + 3] = Math.round(rgba[pixel + 3]! * 0.22);
    }
  }
  return {
    image: { ...current, rgba },
    changedPixels: previous ? changedPixels : null,
    changedPercent: previous ? 100 * changedPixels / (current.width * current.height) : null,
  };
}

/** Blend a progressively fainter pose behind the current frame, including opaque canvases. */
export function blendGhost(current: PixelFrame, ghost: PixelFrame, weight: number): void {
  const { rgba } = current;
  for (let pixel = 0; pixel < rgba.length; pixel += 4) {
    const foreground = rgba[pixel + 3]! * (1 - weight);
    const background = ghost.rgba[pixel + 3]! * weight;
    const alpha = foreground + background;
    for (let channel = 0; channel < 3; channel++) {
      rgba[pixel + channel] = alpha === 0 ? 0 : Math.round(
        (rgba[pixel + channel]! * foreground + ghost.rgba[pixel + channel]! * background) / alpha,
      );
    }
    rgba[pixel + 3] = Math.round(alpha);
  }
}
