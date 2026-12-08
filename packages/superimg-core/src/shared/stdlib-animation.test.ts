import { describe, expect, it } from "vitest";
import { video } from "@superimg/types";
import { Html } from "@superimg/stdlib/tree";
import { createRenderContext } from "../rendering/create-render-context.js";
import { createPreparedStdlibForTemplate } from "./stdlib-capabilities.js";
import { getEdgeStdlib } from "./stdlib-edge.js";

describe("animation helpers in ctx.std", () => {
  const media = video({
    fps: 24,
    duration: "1s",
    render(ctx) {
      const { std, timeline } = ctx;
      const hold = std.onN(timeline.frame, 2);
      const drawing = std.exposure("AABBCC", { loop: true }).at(hold).key;
      const value = std.noise.fbm(0.5, { seed: 7 });
      const [dx, dy] = std.boil({ every: 2, size: 1, seed: 7 })(hold, 0, 0);
      const exact = std.spring.exact({ k: 100, c: 10, from: 0, to: 1 });
      const stepped = std.spring.stepped(
        { k: 100, c: 10, from: 0, to: 1 },
        { dt: 1 / 24, method: "semi-implicit-euler" },
      );
      return Html({
        width: "fill", height: "fill",
        html: [drawing, value, dx, dy, exact(hold / 24), stepped(hold)].join(","),
      });
    },
  });

  it("produces identical output through capability preparation and the sync edge pack", async () => {
    const prepared = await createPreparedStdlibForTemplate(media);
    const sample = (frame: number, stdlib: typeof prepared) =>
      media.render(createRenderContext(frame, 24, 24, 1920, 1080,
        {}, {}, undefined, undefined, undefined, undefined, stdlib));
    const edge = getEdgeStdlib();
    expect(sample(3, prepared)).toEqual(sample(3, edge));
    expect(sample(3, edge)).toEqual(sample(2, edge));
    expect(sample(3, edge)).not.toEqual(sample(4, edge));
  });
});
