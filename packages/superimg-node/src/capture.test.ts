import { describe, expect, it, vi } from "vitest";
import { captureSeekableHtmlDiagnostics } from "./capture.js";

describe("captureSeekableHtmlDiagnostics", () => {
  it("sets the requested viewport and seeks every frame before screenshots", async () => {
    const calls: unknown[] = [];
    const page = {
      setViewportSize: vi.fn(async (size) => { calls.push(["viewport", size]); }),
      async evaluate<T>(_fn: unknown, arg?: {time:number}) { calls.push(["seek", arg]); return (arg ? {ready:true,entities:[],features:[]} : { unsupported: [], animations: 1 }) as T; },
    };
    const screenshot = vi.fn(async (_page, frame, time) => { calls.push(["shot", frame, time]); });
    const result = await captureSeekableHtmlDiagnostics({ page, fps: 2, duration: 1, width: 640, height: 360, screenshot });
    expect(result).toEqual({ frames: 2, unsupportedCss: [], gaps: [], observations: [
      { frame: 0, entities: [], features: [] }, { frame: 1, entities: [], features: [] },
    ], ambiguousEntities: [] });
    expect(screenshot.mock.calls.map((call) => call.slice(1))).toEqual([[0, 0], [1, 0.5]]);
    expect(calls[0]).toEqual(["viewport", { width: 640, height: 360 }]);
  });

  it("rejects invalid timing", async () => {
    await expect(captureSeekableHtmlDiagnostics({ page: {} as never, fps: 0, duration: 1, width: 10, height: 10, screenshot: vi.fn() })).rejects.toThrow(RangeError);
  });
});
