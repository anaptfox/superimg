import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { createRuntime, exportMedia } from "@superimg/core/runtime";
import { Frame, Fill, Text } from "@superimg/stdlib/tree";
import { video } from "@superimg/types";
import { createNodeRuntimeAdapter } from "./adapter.js";
import {
  cropRgbaFrame,
  isNativeResvgAvailable,
  rasterizeNodeSvgToPng,
  rasterizeNodeSvgToRgba,
} from "./native-rasterizer.js";

const requireStdlib = createRequire(new URL("../../../superimg-stdlib/package.json", import.meta.url));
const katexFontPath = requireStdlib.resolve("katex/dist/fonts/KaTeX_Main-Regular.ttf");
const katexFontBytes = new Uint8Array(readFileSync(katexFontPath));

describe("native-rasterizer", () => {
  it("matches @resvg/resvg-wasm pixels bit-for-bit on shapes, alpha and text", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="96" viewBox="0 0 240 96">
      <rect width="240" height="96" fill="#0f172a"/>
      <rect x="16" y="16" width="96" height="64" rx="10" fill="rgba(99,179,237,0.55)"/>
      <text x="28" y="58" font-family="KaTeX_Main" font-size="28" fill="#f8fafc">SuperImg</text>
    </svg>`;

    const prev = process.env.SUPERIMG_RESVG_BACKEND;
    try {
      delete process.env.SUPERIMG_RESVG_BACKEND;
      const nativeAvailable = await isNativeResvgAvailable();
      const nativeFrame = await rasterizeNodeSvgToRgba(svg, {
        width: 240,
        height: 96,
        fontBuffers: [katexFontBytes],
        defaultFontFamily: "Inter",
      });

      process.env.SUPERIMG_RESVG_BACKEND = "wasm";
      const wasmFrame = await rasterizeNodeSvgToRgba(svg, {
        width: 240,
        height: 96,
        fontBuffers: [katexFontBytes],
        defaultFontFamily: "Inter",
      });

      expect(nativeAvailable).toBe(true);
      expect(nativeFrame.width).toBe(240);
      expect(nativeFrame.height).toBe(96);
      expect(Buffer.compare(Buffer.from(nativeFrame.data), Buffer.from(wasmFrame.data))).toBe(0);

      delete process.env.SUPERIMG_RESVG_BACKEND;
      const png = await rasterizeNodeSvgToPng(svg, {
        width: 240,
        height: 96,
        fontBuffers: [katexFontBytes],
        defaultFontFamily: "Inter",
      });
      const decoded = await sharp(png).ensureAlpha().raw().toBuffer();
      expect(Buffer.compare(decoded, Buffer.from(nativeFrame.data))).toBe(0);
    } finally {
      if (prev === undefined) delete process.env.SUPERIMG_RESVG_BACKEND;
      else process.env.SUPERIMG_RESVG_BACKEND = prev;
    }
  });

  it("crops tightly packed RGBA frames without invoking Sharp and rejects out-of-bounds regions", () => {
    const width = 4;
    const height = 4;
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        data[i] = x * 40;
        data[i + 1] = y * 40;
        data[i + 2] = 200;
        data[i + 3] = 255;
      }
    }
    const cropped = cropRgbaFrame(
      { kind: "rgba", data, width, height },
      { x: 1, y: 2, width: 2, height: 2 },
    );
    expect(cropped.width).toBe(2);
    expect(cropped.height).toBe(2);
    expect([...cropped.data.subarray(0, 4)]).toEqual([40, 80, 200, 255]);
    expect([...cropped.data.subarray(4, 8)]).toEqual([80, 80, 200, 255]);
    expect([...cropped.data.subarray(8, 12)]).toEqual([40, 120, 200, 255]);
    expect([...cropped.data.subarray(12, 16)]).toEqual([80, 120, 200, 255]);

    expect(() =>
      cropRgbaFrame({ kind: "rgba", data, width, height }, { x: 3, y: 0, width: 2, height: 2 }),
    ).toThrow(RangeError);
  });

  it("exports multi-frame MP4 deterministically through the direct parallel RGBA pipeline", async () => {
    const size = { width: 160, height: 90 };
    const clip = video({
      size,
      fps: 15,
      duration: "12f",
      render: (ctx) =>
        Frame(
          size,
          Fill({ color: ctx.timeline.frame % 2 === 0 ? "#1e293b" : "#0f766e" }),
          Frame({ x: 16, y: 32, width: 120, height: 32 }, Text({ size: 18, color: "#ffffff" }, `F${ctx.timeline.frame}`)),
        ),
    });

    const runtime = createRuntime(createNodeRuntimeAdapter());
    try {
      const b1 = await exportMedia(runtime, clip, { for: [{ id: "fast", format: "mp4", ...size }] });
      const b2 = await exportMedia(runtime, clip, { for: [{ id: "fast", format: "mp4", ...size }] });
      try {
        const bytes1 = await b1.artifacts[0]!.bytes();
        const bytes2 = await b2.artifacts[0]!.bytes();
        expect(bytes1.byteLength).toBeGreaterThan(200);
        expect(Buffer.compare(Buffer.from(bytes1), Buffer.from(bytes2))).toBe(0);
      } finally {
        await b1.dispose();
        await b2.dispose();
      }
    } finally {
      await runtime.dispose();
    }
  }, 30000);
});
