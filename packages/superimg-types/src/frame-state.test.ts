import { describe, expect, it, vi } from "vitest";
import { define, video } from "./define.js";
import { createFrameTime } from "./frame-time.js";
import type { RenderOutput } from "./media-node.js";
import type { RenderContext } from "./types.js";

function context(frame: number, total = 8, loop = false): RenderContext {
  return { time: createFrameTime(frame, 4, total, loop) } as RenderContext;
}

describe("declared frame state", () => {
  it("starts at frame zero and reuses checkpoints and the latest forward state", () => {
    const seen: number[] = [];
    const init = vi.fn(() => ({ sum: 0 }));
    const step = vi.fn((state: { sum: number }, time: ReturnType<typeof createFrameTime>) => ({
      sum: state.sum + time.frame,
    }));
    const media = video({
      duration: 2, fps: 4, checkpointEvery: 2,
      state: { init, step },
      render(ctx) {
        seen.push(ctx.state.sum);
        return {} as RenderOutput;
      },
    });
    for (const frame of [5, 2, 3, 0, 6, 7, 5]) media.render(context(frame));
    expect(seen).toEqual([15, 3, 6, 0, 21, 28, 15]);
    expect(init).toHaveBeenCalledTimes(1);
    expect(step.mock.calls.map(([, time]) => time.frame)).toEqual([1, 2, 3, 4, 5, 3, 6, 7, 5]);
  });

  it("binds the same state replay to editions and wraps history within the same cycle", () => {
    const seen: number[] = [];
    const media = define({
      config: { fps: 4, duration: 2 },
      loop: true,
      state: { init: () => 0, step: (value, time) => value + time.dt },
      editions: {
        square: { size: { width: 400, height: 400 }, render(ctx) {
          seen.push(ctx.state, ctx.history(-1), ctx.history(-9));
          expect(() => ctx.history(1)).toThrow(/history offset/);
          expect(() => ctx.history(-0.5)).toThrow(/history offset/);
          return {} as RenderOutput;
        } },
      },
      render(ctx) {
        seen.push(ctx.state, ctx.history(-100));
        return {} as RenderOutput;
      },
    });
    media.editions!.square!.render!(context(0, 8, true));
    media.render(context(4));
    expect(seen).toEqual([0, 1.75, 1.75, 1, 0]);
  });

  it("rejects invalid checkpoint intervals", () => {
    expect(() => video({
      duration: 1,
      state: { init: () => 0, step: value => value },
      checkpointEvery: 0,
      render: () => { throw new Error("unreachable"); },
    })).toThrow(/checkpointEvery/);
  });
});
