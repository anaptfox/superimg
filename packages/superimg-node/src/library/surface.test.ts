import { describe, expect, it, vi } from "vitest";
import { Fill, Frame, Raster, Text, Vector, vector } from "@superimg/stdlib/tree";
import { Pixels } from "@superimg/stdlib/pixel";
import { defineStateMachine } from "@superimg/stdlib/state-machine";
import { defineInteractive, keyframesFromEvents, recordPath } from "@superimg/interactive/define";
import { createPreparedRenderContext } from "@superimg/core";
import {
  createInteractiveSurface,
  createSurface,
  MAX_SURFACE_BYTES,
  MAX_SURFACE_DIMENSION,
  type InteractiveSurfaceBackend,
} from "./surface.js";

describe("createInteractiveSurface (@foxworth/superimg-node/surface)", () => {
  const widgetMachine = defineStateMachine({
    id: "widget",
    initial: "idle",
    states: {
      idle: { glow: 0.2 },
      active: { glow: 1.0 },
    },
    transitions: [
      { from: "idle", to: "active", trigger: "poke", easing: { duration: 0.2, bounce: 0.2 } },
      { from: "active", to: "idle", trigger: "settle", easing: { duration: 0.2, bounce: 0 } },
    ],
  });

  const rig = defineInteractive<{ label: string; glow?: number }>({
    size: { width: 200, height: 100 },
    sample: { label: "Lab" },
    stateMachine: widgetMachine,
    render(ctx) {
      // Exercises ctx.director() out of the box without manual stdlib prep.
      const d = ctx.director({ in: "20%", hold: "80%" });
      const glow = typeof ctx.data.glow === "number" ? ctx.data.glow : 0.2;
      const radius = 12 + glow * 16 + d.tween(0, 4, { during: "in" });
      return Frame(
        { width: ctx.width, height: ctx.height },
        Fill({ color: "#0f172a" }),
        Frame(
          { id: "orb-box", entity: "orb", x: 20, y: 20, width: 60, height: 60 },
          Vector(
            { width: 60, height: 60, viewBox: { x: 0, y: 0, width: 60, height: 60 } },
            vector.circle({ cx: 30, cy: 30, r: radius, fill: "#f59e0b" }),
          ),
        ),
        Frame(
          { id: "label-box", x: 96, y: 36, width: 88, height: 28, ...({ "data-si-node": "status-label", "data-si-actions": "poke" } as Record<string, string>) },
          Text({ size: 18, color: "#f8fafc" }, ctx.data.label),
        ),
      );
    },
  });

  it("renders @2x RGBA buffers directly with prepared director, dirty-SVG skip, and hitTest", async () => {
    const surface = await createInteractiveSurface(rig, { dpr: 2 });
    try {
      expect(surface.width).toBe(200);
      expect(surface.height).toBe(100);
      expect(surface.physicalWidth).toBe(400);
      expect(surface.physicalHeight).toBe(200);
      expect(["resvg-native", "worker-resvg-wasm", "resvg-wasm"]).toContain(surface.backendName);

      const f0 = surface.renderFrame(2.0);
      expect(f0.changed).toBe(true);
      expect(f0.width).toBe(400);
      expect(f0.height).toBe(200);
      expect(f0.rgba.byteLength).toBe(400 * 200 * 4);
      // Non-zero pixels (background #0f172a -> r=15, g=23, b=42, a=255)
      expect(f0.rgba[0]).toBe(15);
      expect(f0.rgba[1]).toBe(23);
      expect(f0.rgba[2]).toBe(42);
      expect(f0.rgba[3]).toBe(255);

      // Identical SVG frame short-circuits resvg
      const f1 = surface.renderFrame(2.0);
      expect(f1.changed).toBe(false);
      expect(f1.rgba).toBe(f0.rgba);

      // Hit-test logical coordinates (top-most first)
      const orbHits = surface.hitTest(50, 50);
      expect(orbHits[0]?.id).toBe("orb-box");
      expect(orbHits[0]?.entity).toBe("orb");

      const labelHits = surface.hitTest(120, 48);
      expect(labelHits[0]?.nodeId).toBe("status-label");
      expect(labelHits[0]?.actions).toEqual(["poke"]);

      // Outside any named element
      expect(surface.hitTest(5, 5)).toEqual([]);

      // Dispatch state machine trigger + live data patch
      surface.dispatch("poke", { label: "Poked" }, 2.0);
      const f2 = surface.renderFrame(2.5);
      expect(f2.changed).toBe(true);
      expect(f2.stateMachine?.state).toBe("active");
      expect(f2.svg).toContain("Poked");

      // Export live session trace -> deterministic VideoDefinition via recordPath
      const trace = surface.exportTrace();
      expect(trace).toEqual([{ atSeconds: 2.0, trigger: "poke", data: { label: "Poked" } }]);
      const video = recordPath(rig, trace, { durationSeconds: 4, fps: 30 });
      const ctxAt3s = createPreparedRenderContext<{ label: string; glow?: number }>({
        width: 200,
        height: 100,
        fps: 30,
        timeSeconds: 3,
        durationSeconds: 4,
        data: { label: "Lab" },
      });
      const replayed = video.render(ctxAt3s);
      expect(replayed).toBeTruthy();
    } finally {
      surface.dispose();
    }
  });

  it("supports a pluggable custom RGBA backend", async () => {
    const rasterizeRgba = vi.fn(() => ({
      rgba: new Uint8Array(64 * 64 * 4),
      width: 64,
      height: 64,
      stride: 64 * 4,
      format: "rgba8-straight" as const,
    }));
    const backend: InteractiveSurfaceBackend = {
      name: "mock-native",
      rasterizeRgba,
    };
    const surface = await createInteractiveSurface(
      (ctx) => Frame({ width: ctx.width, height: ctx.height }, Fill({ color: "#000000" })),
      { width: 32, height: 32, dpr: 2, backend, defaultFonts: false },
    );
    const frame = surface.renderFrame(0);
    expect(surface.backendName).toBe("mock-native");
    expect(frame.width).toBe(64);
    expect(rasterizeRgba).toHaveBeenCalledTimes(1);
    surface.dispose();
  });

  it("fails loud if a renderer returns a raw HTML/SVG string", async () => {
    const surface = await createInteractiveSurface(
      (() => "<svg></svg>") as never,
      { width: 64, height: 64, defaultFonts: false },
    );
    expect(() => surface.renderFrame(0)).toThrow(/raw SVG string instead of a portable MediaElement/);
    surface.dispose();
  });

  it("renders off-main-thread with renderFrameAsync() on both native and worker-wasm backends", async () => {
    for (const backend of ["native", "worker-wasm"] as const) {
      const surface = await createInteractiveSurface(rig, { dpr: 2, backend });
      try {
        const frame = await surface.renderFrameAsync(1.0);
        expect(frame.changed).toBe(true);
        expect(frame.width).toBe(400);
        expect(frame.height).toBe(200);
        expect(frame.rgba.byteLength).toBe(400 * 200 * 4);
        expect(frame.rgba[0]).toBe(15);
        expect(frame.rgba[1]).toBe(23);
        expect(frame.rgba[2]).toBe(42);
        expect(frame.rgba[3]).toBe(255);
        expect(surface.rendering).toBe(false);
      } finally {
        surface.dispose();
      }
    }
  });

  it("maps Canon-style external event traces with keyframesFromEvents()", () => {
    const canonEvents = [
      { tsMs: 2500, kind: "fox.sleep" },
      { tsMs: 0, kind: "ignore" },
      { tsMs: 1200, kind: "fox.poke", payload: { label: "Alert" } },
    ];
    const keyframes = keyframesFromEvents(canonEvents, (ev) => {
      if (ev.kind === "fox.poke") {
        return {
          atSeconds: ev.tsMs / 1000,
          trigger: "poke",
          ...(ev.payload ? { data: ev.payload } : {}),
        };
      }
      if (ev.kind === "fox.sleep") {
        return { atSeconds: ev.tsMs / 1000, trigger: "settle" };
      }
      return null;
    });
    expect(keyframes).toEqual([
      { atSeconds: 1.2, trigger: "poke", data: { label: "Alert" } },
      { atSeconds: 2.5, trigger: "settle" },
    ]);
  });

  it("renders translucent vector content accurately across pixelFormat and all backends", async () => {
    const translucentRig = () =>
      Frame(
        { width: 16, height: 16 },
        Vector(
          { width: 16, height: 16, viewBox: { x: 0, y: 0, width: 16, height: 16 } },
          vector.rect({ x: 0, y: 0, width: 16, height: 16, fill: "rgb(200, 100, 50)", opacity: 0.5 }),
        ),
      );

    for (const backend of ["native", "wasm", "worker-wasm"] as const) {
      const straightSurface = await createInteractiveSurface(translucentRig, {
        width: 16,
        height: 16,
        backend,
        defaultFonts: false,
        pixelFormat: "rgba8-straight",
      });
      const premulSurface = await createInteractiveSurface(translucentRig, {
        width: 16,
        height: 16,
        backend,
        defaultFonts: false,
        pixelFormat: "rgba8-premultiplied",
      });
      const bgraSurface = await createInteractiveSurface(translucentRig, {
        width: 16,
        height: 16,
        backend,
        defaultFonts: false,
        pixelFormat: "bgra8-premultiplied",
      });

      try {
        const sFrame =
          backend === "worker-wasm"
            ? await straightSurface.renderFrameAsync(0)
            : straightSurface.renderFrame(0);
        const pFrame =
          backend === "worker-wasm"
            ? await premulSurface.renderFrameAsync(0)
            : premulSurface.renderFrame(0);
        const bFrame =
          backend === "worker-wasm"
            ? await bgraSurface.renderFrameAsync(0)
            : bgraSurface.renderFrame(0);

        expect(sFrame.format).toBe("rgba8-straight");
        expect(sFrame.stride).toBe(16 * 4);
        // Center pixel (8, 8): straight unpremultiplied ~(200, 100, 50, 128)
        const off = (8 * 16 + 8) * 4;
        expect(Math.abs(sFrame.rgba[off]! - 200)).toBeLessThanOrEqual(3);
        expect(Math.abs(sFrame.rgba[off + 1]! - 100)).toBeLessThanOrEqual(3);
        expect(Math.abs(sFrame.rgba[off + 2]! - 50)).toBeLessThanOrEqual(3);
        expect(Math.abs(sFrame.rgba[off + 3]! - 128)).toBeLessThanOrEqual(2);

        // Premultiplied RGBA8: ~(100, 50, 25, 128)
        expect(pFrame.format).toBe("rgba8-premultiplied");
        expect(Math.abs(pFrame.rgba[off]! - 100)).toBeLessThanOrEqual(2);
        expect(Math.abs(pFrame.rgba[off + 1]! - 50)).toBeLessThanOrEqual(2);
        expect(Math.abs(pFrame.rgba[off + 2]! - 25)).toBeLessThanOrEqual(2);
        expect(Math.abs(pFrame.rgba[off + 3]! - 128)).toBeLessThanOrEqual(2);

        // Premultiplied BGRA8: ~(25, 50, 100, 128)
        expect(bFrame.format).toBe("bgra8-premultiplied");
        expect(Math.abs(bFrame.rgba[off]! - 25)).toBeLessThanOrEqual(2);
        expect(Math.abs(bFrame.rgba[off + 1]! - 50)).toBeLessThanOrEqual(2);
        expect(Math.abs(bFrame.rgba[off + 2]! - 100)).toBeLessThanOrEqual(2);
        expect(Math.abs(bFrame.rgba[off + 3]! - 128)).toBeLessThanOrEqual(2);
      } finally {
        straightSurface.dispose();
        premulSurface.dispose();
        bgraSurface.dispose();
      }
    }
  });

  it("supports caller-owned zero-copy renderInto(), handles changed:false, and validates buffer size", async () => {
    const surface = await createInteractiveSurface(rig, { dpr: 2, pixelFormat: "bgra8-premultiplied" });
    try {
      const byteLength = surface.physicalWidth * surface.physicalHeight * 4;
      const outA = new Uint8Array(byteLength);
      const outB = new Uint8Array(byteLength);

      const f0 = surface.renderInto(2.0, outA);
      expect(f0.changed).toBe(true);
      expect(f0.rgba).toBe(outA);
      expect(f0.format).toBe("bgra8-premultiplied");
      expect(f0.stride).toBe(surface.physicalWidth * 4);
      // Background #0f172a -> B=42, G=23, R=15, A=255
      expect([outA[0], outA[1], outA[2], outA[3]]).toEqual([42, 23, 15, 255]);

      // Same buffer on unchanged frame -> zero copy, still returns outA
      const f1 = surface.renderInto(2.0, outA);
      expect(f1.changed).toBe(false);
      expect(f1.rgba).toBe(outA);

      // Different caller buffer on unchanged frame -> copies cached pixels into outB
      const f2 = surface.renderInto(2.0, outB);
      expect(f2.changed).toBe(false);
      expect(f2.rgba).toBe(outB);
      expect([outB[0], outB[1], outB[2], outB[3]]).toEqual([42, 23, 15, 255]);

      // Wrong buffer size throws RangeError
      expect(() => surface.renderInto(2.0, new Uint8Array(byteLength - 4))).toThrow(RangeError);
      expect(() => surface.renderInto(2.0, new Uint8Array(byteLength + 4))).toThrow(RangeError);
    } finally {
      surface.dispose();
    }
  });

  it("bypasses SVG lowering and resvg completely for full-surface RGBA Pixels/Raster at @2x", async () => {
    const rasterizeRgba = vi.fn(() => {
      throw new Error("should not invoke resvg on fast path");
    });
    const rasterizeRgbaAsync = vi.fn(async () => {
      throw new Error("should not invoke async resvg on fast path");
    });
    const spyBackend: InteractiveSurfaceBackend = {
      name: "spy-backend",
      rasterizeRgba,
      rasterizeRgbaAsync,
    };

    const pixelRig = defineInteractive<{ shade: number }>({
      size: { width: 8, height: 8 },
      sample: { shade: 200 },
      render(ctx) {
        return Pixels(ctx, {
          id: "pixel-canvas",
          width: 4,
          height: 4,
          scale: 2,
          format: "rgba",
          render({ draw, width, height }) {
            draw.clear([ctx.data.shade, 100, 50, 128]);
            // Bottom-right pixel distinct
            draw.set(width - 1, height - 1, 10, 20, 30, 255);
          },
        });
      },
    });

    // Straight RGBA8 @2x (physical 16x16 from 4x4 source -> 4x integer scale)
    const straightSurface = await createSurface(pixelRig, {
      dpr: 2,
      backend: spyBackend,
      defaultFonts: false,
      pixelFormat: "rgba8-straight",
    });
    // Premultiplied BGRA8 @2x
    const bgraSurface = await createSurface(pixelRig, {
      dpr: 2,
      backend: spyBackend,
      defaultFonts: false,
      pixelFormat: "bgra8-premultiplied",
    });

    try {
      const sf0 = straightSurface.renderFrame(0);
      expect(sf0.changed).toBe(true);
      expect(sf0.svg).toBe("");
      expect(sf0.width).toBe(16);
      expect(sf0.height).toBe(16);
      expect(sf0.stride).toBe(64);
      expect(sf0.format).toBe("rgba8-straight");
      expect([sf0.rgba[0], sf0.rgba[1], sf0.rgba[2], sf0.rgba[3]]).toEqual([200, 100, 50, 128]);
      // Scaled @2x (4x4 block per source pixel): (3, 3) is still source pixel (0, 0)
      const blockOff = (3 * 16 + 3) * 4;
      expect([sf0.rgba[blockOff], sf0.rgba[blockOff + 1], sf0.rgba[blockOff + 2], sf0.rgba[blockOff + 3]]).toEqual([
        200, 100, 50, 128,
      ]);
      // Bottom-right corner (15, 15) matches source pixel (3, 3)
      const endOff = (15 * 16 + 15) * 4;
      expect([sf0.rgba[endOff], sf0.rgba[endOff + 1], sf0.rgba[endOff + 2], sf0.rgba[endOff + 3]]).toEqual([
        10, 20, 30, 255,
      ]);

      // Dirty-skip on identical fast-path frame
      const sf1 = straightSurface.renderFrame(0.1);
      expect(sf1.changed).toBe(false);
      expect(sf1.rgba).toBe(sf0.rgba);

      // hitTest still works on fast path
      expect(straightSurface.hitTest(4, 4)[0]?.id).toBe("pixel-canvas");

      // Changing data triggers re-render on fast path
      straightSurface.setData({ shade: 160 });
      const sf2 = straightSurface.renderFrame(0.2);
      expect(sf2.changed).toBe(true);
      expect(sf2.rgba[0]).toBe(160);

      // renderFrameAsync also uses fast path without calling backend
      const sfAsync = await straightSurface.renderFrameAsync(0.2);
      expect(sfAsync.changed).toBe(false);

      // bgra8-premultiplied with renderInto
      const bgraOut = new Uint8Array(16 * 16 * 4);
      const bf0 = bgraSurface.renderInto(0, bgraOut);
      expect(bf0.rgba).toBe(bgraOut);
      expect(bf0.format).toBe("bgra8-premultiplied");
      // straight [200, 100, 50, 128] -> premul R=100, G=50, B=25, A=128 -> BGRA [25, 50, 100, 128]
      expect([bgraOut[0], bgraOut[1], bgraOut[2], bgraOut[3]]).toEqual([25, 50, 100, 128]);
      expect([bgraOut[endOff], bgraOut[endOff + 1], bgraOut[endOff + 2], bgraOut[endOff + 3]]).toEqual([
        30, 20, 10, 255,
      ]);

      // Direct Raster({ format: "rgba" }) also uses fast path
      const directRasterBuf = new Uint8Array([11, 22, 33, 255, 44, 55, 66, 255, 77, 88, 99, 255, 1, 2, 3, 255]);
      const directSurface = await createSurface(
        () => Raster({ width: 2, height: 2, cell: 4, format: "rgba", data: directRasterBuf }),
        { width: 8, height: 8, dpr: 1, backend: spyBackend, defaultFonts: false },
      );
      const df0 = directSurface.renderFrame(0);
      expect(df0.svg).toBe("");
      expect([df0.rgba[0], df0.rgba[1], df0.rgba[2], df0.rgba[3]]).toEqual([11, 22, 33, 255]);
      directSurface.dispose();

      expect(rasterizeRgba).toHaveBeenCalledTimes(0);
      expect(rasterizeRgbaAsync).toHaveBeenCalledTimes(0);
    } finally {
      straightSurface.dispose();
      bgraSurface.dispose();
    }
  });

  it("enforces Quark hard dimension limits and tracks monotonic revision", async () => {
    expect(MAX_SURFACE_DIMENSION).toBe(4096);
    expect(MAX_SURFACE_BYTES).toBe(64 * 1024 * 1024);

    await expect(
      createSurface(rig, { width: 2049, height: 100, dpr: 2, defaultFonts: false }),
    ).rejects.toThrow(RangeError);

    await expect(
      createSurface(rig, { width: 100, height: 2049, dpr: 2, defaultFonts: false }),
    ).rejects.toThrow(RangeError);

    const surface = await createSurface(rig, { defaultFonts: false });
    try {
      expect(surface.revision).toBe(0);
      expect(surface.renderFrame(0).revision).toBe(0);

      surface.setData({ label: "One" });
      expect(surface.revision).toBe(1);
      expect(surface.renderFrame(0).revision).toBe(1);

      surface.dispatch("poke", { label: "Two" }, 1.0);
      expect(surface.revision).toBe(2);
      expect(surface.renderFrame(1.0).revision).toBe(2);

      surface.reset();
      expect(surface.revision).toBe(3);
      expect(surface.renderFrame(0).revision).toBe(3);
    } finally {
      surface.dispose();
    }
  });
});
