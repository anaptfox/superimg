import sharp from "sharp";
import { expect, it } from "vitest";
import { createRuntime, exportMedia } from "@superimg/core/runtime";
import { Pixels } from "@superimg/stdlib/pixel";
import { Frame } from "@superimg/stdlib/tree";
import { video } from "@superimg/types";
import { openMovie } from "../library/open-movie.js";
import { createNodeRuntimeAdapter } from "./adapter.js";

it.each([true, false])("preserves exact cells during export with transparent overlays (shared grid %s)", async shared => {
  const size = { width: 32, height: 16 };
  const film = video({
    size, duration: "2f", fps: 24,
    render(ctx) {
      const director = ctx.director({ lead: "50%", hold: "50%" });
      return Frame(size,
        Pixels(ctx, {
          id: "world", width: shared ? 4 : 2, height: shared ? 2 : 1, scale: shared ? 8 : 16,
          palette: ["#f00", "#00f"], director,
          render({ draw, frame, width, height }) { draw.rect(frame * width / 2, 0, width / 2, height, 1); },
        }),
        Pixels(ctx, {
          id: "caption", width: 4, height: 2, scale: 8, palette: ["transparent", "#0f0"],
          render({ draw }) { draw.pixel(3, 0, 1); },
        }),
      );
    },
  });
  const runtime = createRuntime(createNodeRuntimeAdapter({ defaultFonts: false }));
  try {
    const bundle = await exportMedia(runtime, film, { for: [{ ...size, id: "sample", format: "png" }], at: "1f" });
    try {
      const png = await new Response(bundle.artifacts[0]!.stream()).arrayBuffer();
      const bytes = await sharp(Buffer.from(png)).removeAlpha().raw().toBuffer();
      const expected = Buffer.alloc(size.width * size.height * 3);
      for (let i = 0; i < 512; i++) {
        const x = i % 32, y = Math.floor(i / 32);
        expected[i * 3 + (x < 16 ? 0 : x >= 24 && y < 8 ? 1 : 2)] = 255;
      }
      expect(bytes.equals(expected)).toBe(true);
    } finally { await bundle.dispose(); }
  } finally { await runtime.dispose(); }
});

it("round-trips a palette-only change through MP4 without a browser or external encoder", async () => {
  const size = { width: 64, height: 32 };
  const film = video({
    size, duration: "3f", fps: 24,
    render: ctx => Pixels(ctx, {
      width: 2, height: 1, scale: 32,
      palette: ["#000", ctx.time.frame === 1 ? "#fff" : "#f00"],
      render({ data }) { data[0] = 1; },
    }),
  });
  const runtime = createRuntime(createNodeRuntimeAdapter({ renderer: "native", defaultFonts: false }));
  try {
    const bundle = await exportMedia(runtime, film, { for: [{ ...size, id: "movie", format: "mp4" }] });
    try {
      const bytes = new Uint8Array(await new Response(bundle.artifacts[0]!.stream()).arrayBuffer());
      const movie = await openMovie({ kind: "bytes", bytes, clock: { ...size, fps: 24, totalFrames: 3 } });
      try {
        const { frames } = await movie.window({ from: 0, until: 3 });
        expect(frames).toHaveLength(3);
        for (const { png, frame } of frames) {
          const rgb = await sharp(png).removeAlpha().raw().toBuffer();
          const left = 3 * (16 * 64 + 16), right = left + 32 * 3;
          expect(rgb[left]!).toBeGreaterThan(220);
          expect(rgb[left + 1]! > 220).toBe(frame === 1);
          expect(rgb[right]!).toBeLessThan(30);
        }
      } finally { await movie.dispose(); }
    } finally { await bundle.dispose(); }
  } finally { await runtime.dispose(); }
}, 30_000);
