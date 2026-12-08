import { describe, expect, it } from "vitest";
import { blendGhost, changedImage, measurePixels, modalBackground, parseBackground, type PixelFrame } from "./inspect-pixels.js";

function square(x: number): PixelFrame {
  const width = 8;
  const height = 4;
  const rgba = Buffer.alloc(width * height * 4, 255);
  for (let y = 1; y < 3; y++) {
    for (let col = x; col < x + 2; col++) {
      rgba.writeUInt32LE(0xff000000, (y * width + col) * 4);
    }
  }
  return { width, height, rgba };
}

describe("pixel inspection", () => {
  const previous = square(1);
  const current = square(2);
  const white = modalBackground(current);

  it("counts old and new edges of a moving square and measures regions at native resolution", () => {
    expect(white).toBe(0xffffffff);
    expect(measurePixels(current, previous, 0, white)).toEqual({
      changedPixels: 4, changedPercent: 12.5, inkPixels: 4, inkMovedPercent: 100,
    });
    expect(measurePixels(current, previous, 0, white, { x: 1, y: 1, width: 1, height: 2 })).toEqual({
      changedPixels: 2, changedPercent: 100, inkPixels: 0, inkMovedPercent: null,
    });
  });

  it("uses a strict channel threshold, including alpha, and ignores hidden RGB", () => {
    const before = { width: 3, height: 1, rgba: Buffer.from([7, 8, 9, 0, 0, 0, 0, 255, 5, 5, 5, 255]) };
    const after = { ...before, rgba: Buffer.from([99, 99, 99, 0, 3, 5, 1, 255, 5, 5, 5, 249]) };
    expect(measurePixels(after, before, 5, 0).changedPixels).toBe(1);
    expect(measurePixels(after, before, 6, 0).changedPixels).toBe(0);
    expect(measurePixels(after, before, 4, 0).changedPixels).toBe(2);
  });

  it("leaves comparison fields null on the first frame", () => {
    expect(measurePixels(current, undefined, 0, white)).toEqual({
      changedPixels: null, changedPercent: null, inkPixels: 4, inkMovedPercent: null,
    });
  });

  it("makes changed pixels red and preserves a faint current frame everywhere else", () => {
    const { image, changedPixels, changedPercent } = changedImage(current, previous, 0);
    expect({ changedPixels, changedPercent }).toEqual({ changedPixels: 4, changedPercent: 12.5 });
    expect([...image.rgba.subarray(36, 40)]).toEqual([255, 0, 0, 255]);
    expect([...image.rgba.subarray(40, 44)]).toEqual([0, 0, 0, 56]);
    expect(current.rgba[39]).toBe(255);
  });

  it("blends ghosts behind opaque and transparent poses", () => {
    const base = { width: 2, height: 1, rgba: Buffer.from([255, 255, 255, 255, 0, 0, 0, 0]) };
    blendGhost(base, { ...base, rgba: Buffer.from([0, 0, 0, 255, 255, 0, 0, 255]) }, 0.25);
    expect([...base.rgba]).toEqual([191, 191, 191, 255, 255, 0, 0, 64]);
  });

  it("breaks modal ties in scan order and accepts explicit background colors", async () => {
    const rgba = Buffer.from([255, 0, 0, 255, 0, 0, 255, 255]);
    expect(modalBackground({ width: 2, height: 1, rgba })).toBe(await parseBackground("#f00"));
    expect(await parseBackground("transparent")).toBe(0);
  });
});
