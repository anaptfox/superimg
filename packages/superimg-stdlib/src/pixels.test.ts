import { describe, expect, it } from "vitest";
import { createDirector } from "./director.js";
import { Pixels, pixelFrameSnapshot } from "./pixel.js";
import { lowerDisplayList } from "./tree/index.js";

function context(frame: number) {
  const progress = frame / 29;
  const timeline = { frame, fps: 10, seconds: progress * 3, progress, durationSeconds: 3, totalFrames: 30 };
  const ctx = { timeline, fps: 10 };
  return {
    director: () => createDirector(ctx),
    phases: createDirector(ctx, { start: "1s", freeze: "1s", end: "1s" }),
    time: { frame, fps: 10, seconds: frame / 10, progress, total: 30, dt: 0.1, loop: false, prev: Math.max(0, frame - 1), next: Math.min(29, frame + 1) },
  };
}

describe("Pixels", () => {
  it("samples a paused frame clock independently of the display clock across random seeks", () => {
    for (const [frame, expected] of [[20, 10], [21, 11], [0, 0], [12, 10], [10, 10], [9, 9], [29, 19]] as const) {
      const ctx = context(frame);
      const result = Pixels(ctx, {
        id: "wave", width: 2, height: 1, scale: 4, director: ctx.phases,
        names: { glow: 1 }, palette: ["#000", "#fff"],
        render({ time, data, director, draw }) {
          expect(director).toBe(ctx.phases);
          expect(time.frame).toBe(frame);
          const clock = time.pauseDuring("freeze");
          expect(clock).toMatchObject({ frame: expected, seconds: expected / 10, total: 20 });
          data[0] = clock.frame % 2;
          draw.pixel(1, 0, 1);
        },
      });
      expect(pixelFrameSnapshot(result)).toMatchObject({
        width: 2, height: 1, scale: 4, names: { glow: 1 }, data: new Uint8Array([expected % 2, 1]),
      });
      expect(lowerDisplayList(result).ops).toMatchObject([
        { id: "wave", kind: "image", pixelArt: true, bounds: { width: 8, height: 4 } },
      ]);
      expect(JSON.stringify(result)).not.toContain("glow");
    }
  });

  it("keeps inspection bytes independent of mutable callback buffers and author palette", () => {
    const palette = new Uint8Array([1, 2, 3, 255, 4, 5, 6, 255]);
    let leaked: Uint8Array | undefined;
    const image = Pixels(context(8), { width: 1, height: 1, palette, render({ data }) { leaked = data; data[0] = 1; } });
    palette.fill(0);
    leaked!.fill(0);
    expect(pixelFrameSnapshot(image)?.data[0]).toBe(1);
    expect(pixelFrameSnapshot(image)?.palette[4]).toBe(4);
  });

  it("rejects invalid scales, palette names, out-of-range bytes and async rendering", () => {
    const base = { width: 1, height: 1, palette: ["#000"], render() {} };
    const ctx = context(0);
    expect(() => Pixels(ctx, { ...base, scale: 1.5 })).toThrow(/positive integer/);
    expect(() => Pixels(ctx, { ...base, names: { glow: 1 } })).toThrow(/glow/);
    expect(() => Pixels(ctx, { ...base, render({ data }) { data[0] = 2; } })).toThrow(/palette index/);
    expect(() => Pixels(ctx, { ...base, async render() {} })).toThrow(/synchronous/);
  });
});
