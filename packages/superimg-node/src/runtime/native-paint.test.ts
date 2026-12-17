import sharp from "sharp";
import { expect, it, vi } from "vitest";
import { createRuntime, render, exportMedia } from "@superimg/core/runtime";
import { Frame, Html, Fill, Video, Image } from "@superimg/stdlib/tree";
import { image, video } from "@superimg/types";
import { createNodeRuntimeAdapter } from "./adapter.js";

const size = { width: 80, height: 40 };
const scene = image({ size, render: () => Frame(size, Fill({ color: "#ff0000" })) });
const embed = image({ size, render: () => Frame(size, Html({ width: 20, height: 10, html: "<b>hi</b>" })) });
const blue = (width: number, height: number) => sharp({ create: { width, height, channels: 4, background: "#0000ff" } }).png().toBuffer();

it("paints typed frames and encodes video without constructing a browser", async () => {
  const createEngine = vi.fn(() => { throw new Error("browser started"); });
  const runtime = createRuntime(createNodeRuntimeAdapter({ renderer: "native", createEngine }));
  try {
    const result = await render(runtime, scene, { as: "png" });
    const pixels = await sharp(await new Response(result.stream()).arrayBuffer()).raw().toBuffer();
    expect([...pixels.subarray(0, 3)]).toEqual([255, 0, 0]);
    const clip = video({ size, fps: 10, duration: "3f", render: ctx =>
      Frame(size, Fill({ color: ctx.timeline.frame ? "#0000ff" : "#ff0000" })) });
    const bundle = await exportMedia(runtime, clip, { for: [{ id: "clip", format: "mp4", ...size }] });
    try { expect(bundle.manifest.artifacts[0]?.mimeType).toBe("video/mp4"); }
    finally { await bundle.dispose(); }
    expect(createEngine).not.toHaveBeenCalled();
  } finally { await runtime.dispose(); }
}, 30000);

it("fails closed on HTML unless a surface is configured", async () => {
  const runtime = createRuntime(createNodeRuntimeAdapter());
  try { await expect(render(runtime, embed, { as: "png" })).rejects.toThrow(/Html/); }
  finally { await runtime.dispose(); }
  const rasterize = vi.fn(async () => blue(20, 10));
  const native = createRuntime(createNodeRuntimeAdapter({ htmlSurface: { rasterize } }));
  try {
    const result = await render(native, embed, { as: "png" });
    expect(rasterize).toHaveBeenCalledWith(expect.objectContaining({ width: 20, height: 10, html: "<b>hi</b>" }));
    const pixels = await sharp(await new Response(result.stream()).arrayBuffer()).ensureAlpha().raw().toBuffer();
    expect([...pixels.subarray(0, 4)]).toEqual([0, 0, 255, 255]);
    expect(pixels[40 * 4 + 3]).toBe(0);
  } finally { await native.dispose(); }
});

it("delivers SIDL to a custom painter and checks the output size", async () => {
  const runtime = createRuntime(createNodeRuntimeAdapter({ renderer: {
    async paint({ displayList }) {
      expect(Buffer.from(displayList).subarray(0, 4).toString()).toBe("SIDL");
      return blue(1, 1);
    },
  } }));
  try { await expect(render(runtime, scene, { as: "png" })).rejects.toThrow(/160×80 PNG/); }
  finally { await runtime.dispose(); }
});

it("samples frozen video at the authored time and keeps the video box in the native export", async () => {
  const runtime = createRuntime(createNodeRuntimeAdapter());
  try {
    const clip = video({ size, fps: 4, duration: "4f", render: ctx =>
      Frame(size, Fill({ color: ctx.timeline.frame < 2 ? "#ff0000" : "#0000ff" })) });
    const source = await exportMedia(runtime, clip, { for: [{ id: "source", format: "mp4", ...size }] });
    try {
      const bytes = await source.artifacts[0]!.bytes();
      const embedded = video({
        size, fps: 4, duration: "4f",
        assets: { clip: { type: "video", bytes, mimeType: "video/mp4" } },
        render: ctx => Frame(size,
          Video({ src: ctx.asset("clip"), width: 40, height: 40, fit: "fill", at: 0.25, start: 0.25, playbackRate: 2 }),
          Frame({ x: 40, width: 40, height: 40 }, Video({ src: ctx.asset("clip"), fit: "fill" })),
        ),
      });
      const result = await render(runtime, embedded, { as: "png", at: "0.25s" });
      const pixels = await sharp(await new Response(result.stream()).arrayBuffer()).resize(80, 40).removeAlpha().raw().toBuffer();
      expect(pixels[3 * (80 * 20 + 20) + 2]).toBeGreaterThan(180);
      expect(pixels[3 * (80 * 20 + 60)]).toBeGreaterThan(180);
      const output = await exportMedia(runtime, embedded, { for: [{ id: "nested", format: "mp4", ...size }] });
      try { expect((await output.artifacts[0]!.bytes()).length).toBeGreaterThan(100); }
      finally { await output.dispose(); }
    } finally { await source.dispose(); }
  } finally { await runtime.dispose(); }
}, 30000);

it("keeps frozen WebP visible in the native still renderer", async () => {
  const runtime = createRuntime(createNodeRuntimeAdapter());
  try {
    const bytes = await sharp({ create: { width: 24, height: 24, channels: 3, background: "#14d26e" } }).webp().toBuffer();
    const media = image({
      size,
      assets: { green: { type: "image", bytes, mimeType: "image/webp" } },
      render: ctx => Frame(size, Fill({ color: "#101828" }), Image({ src: ctx.asset("green"), ...size, fit: "fill" })),
    });
    const result = await render(runtime, media, { as: "png" });
    const pixels = await sharp(await new Response(result.stream()).arrayBuffer()).removeAlpha().raw().toBuffer();
    expect(pixels[1]).toBeGreaterThan(150);
  } finally { await runtime.dispose(); }
});
