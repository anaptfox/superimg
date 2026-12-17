import { describe, expect, it } from "vitest";
import { video } from "@superimg/types";
import { Frame } from "@superimg/stdlib/tree";
import { Pixels } from "@superimg/stdlib/pixel";
import { inspectPixels } from "./craft-review.js";
import { planOutputs, verify } from "../runtime/outputs.js";

const id = "ocean";
const film = video({
  size: { width: 96, height: 54 }, fps: 6, duration: "1s",
  sample: { fault: "none" },
  variants: { steady: {}, blink: { fault: "indices" } },
  editions: { square: { size: { width: 54, height: 54 } } },
  render(ctx) {
    const fault = ctx.time.frame === 3 ? ctx.data.fault : "none";
    if (fault === "throw") throw new Error("no drawing");
    const image = Pixels(ctx, {
      id, width: 4, height: 3, scale: 4, names: { glint: 1 },
      palette: ["#010203", ctx.time.frame >= 2 ? "#ffc800" : "#fff"],
      render({ draw, camera }) {
        draw.pixel(1, 1, 1, { id: "eye" });
        draw.pixel(2, 2, 1, { id: "mast" });
        draw.region("sea", 0, 1, 4, 2);
        if (fault === "indices") draw.pixel(3, 1, 1);
        if (fault === "region") draw.anchor("hidden", 2, 0);
        if (fault === "camera") camera.focus({ x: 2, y: 1 }, { zoom: 2 });
      },
    });
    return Frame({ width: ctx.width, height: ctx.height },
      Frame({ x: fault === "move" ? 11 : 10, y: 5, width: 32, height: 32 },
        fault === "missing" ? null : image, fault === "duplicate" ? image : null));
  },
});

describe("authored indexed raster review", () => {
  it("exposes grid-local semantic colors and canvas placement, detached from future frames", () => {
    const result = inspectPixels(film, { id, frame: 3 });
    expect(result).toMatchObject({ id, frame: 3, scale: 4, width: 4, height: 3, names: { glint: 1 },
      bounds: { x: 10, y: 5, width: 16, height: 12 } });
    expect(result.colors[1]).toEqual({ index: 1, count: 2, rgba: [255, 200, 0, 255], regions: ["eye", "mast", "sea"] });
    expect(result.colors[0]?.regions).toEqual(["sea"]);
    result.data.fill(1);
    expect(inspectPixels(film, { id, frame: 3 }).data[0]).toBe(0);
    expect(() => inspectPixels(film, { id, frame: 6 })).toThrow(/clock/);
    expect(() => inspectPixels(film, { id: "lost", frame: 0 })).toThrow(/Missing/);
  });

  it("checks every selected frame for each planned target even when craft checks sample only the beginning", () => {
    const plan = planOutputs(film, { editions: ["root", "square"], variants: ["steady", "blink"] });
    const report = verify(plan, { pixels: { id, frames: { from: 1, until: 5 } }, times: [0] });
    expect(report.ok).toBe(false);
    expect(report.results).toHaveLength(4);
    for (const row of report.results) {
      const blink = row.target.variantId === "blink";
      expect(row.report.pixels).toMatchObject({ observed: 4, planned: 4, ok: !blink, paletteChanges: 1, baselineFrame: 1 });
      if (!blink) continue;
      expect(row.report.pixels?.firstMismatch).toMatchObject({ frame: 3, invariant: "indices", expected: 0, actual: 1, x: 3, y: 1 });
      expect(row.report.findings).toContainEqual(expect.objectContaining({ code: "PIXEL_INVARIANT_CHANGED" }));
    }
  });

  it("lets the author explicitly lock colors or choose sparse frames", () => {
    const frozen = verify(film, { pixels: { id, unchanged: ["palette"] } });
    expect(frozen.pixels).toMatchObject({ ok: false, planned: 6, observed: 6, firstMismatch: { invariant: "palette", frame: 2 } });
    const sparse = verify(film, { data: { fault: "indices" }, pixels: { id, frames: [0, 2, 4] } });
    expect(sparse.pixels).toMatchObject({ ok: true, observed: 3 });
    expect(verify(film).pixels).toBeUndefined();
  });

  it.each(["region", "camera", "move"])("checks %s changes even without checking the index buffer", (fault) => {
    const report = verify(film, { data: { fault }, pixels: { id, unchanged: ["geometry"] } });
    expect(report.pixels).toMatchObject({ ok: false, observed: 6, firstMismatch: { invariant: "geometry", frame: 3 } });
  });

  it.each(["duplicate", "missing", "throw"])("reports a %s gap rather than passing a partial observation", (fault) => {
    const report = verify(film, { data: { fault }, times: [0], pixels: { id } });
    expect(report.pixels).toMatchObject({ ok: false, observed: 5, planned: 6, firstGap: { frame: 3 } });
    expect(report.findings).toContainEqual(expect.objectContaining({ code: "PIXEL_OBSERVATION_GAP" }));
    expect(report.ok).toBe(false);
  });

  it("counts changing pixels and used colors as motion while still catching a real freeze", () => {
    function review(change: "cell" | "color" | "unused" | "none") {
      const drawing = video({
        size: { width: 96, height: 54 }, fps: 4, duration: "6s",
        render: ctx => Pixels(ctx, {
          id, width: 16, height: 9, scale: 6,
          palette: ["#000", change === "color" && ctx.time.frame % 8 ? "#f00" : "#fff",
            change === "unused" && ctx.time.frame % 8 ? "#ff0" : "#fff"],
          render({ draw, frame }) { draw.pixel(change === "cell" ? frame % 16 : 1, 1, 1); },
        }),
      });
      return verify(drawing, { times: [0, 1, 2, 3, 4, 5] }).findings.some(f => f.code === "TEMPORAL_DEAD_AIR");
    }
    expect(review("cell")).toBe(false);
    expect(review("color")).toBe(false);
    expect(review("unused")).toBe(true);
    expect(review("none")).toBe(true);
  });

  it("never substitutes an entire film for a planned still", () => {
    const still = planOutputs(film, { variants: ["steady"], format: "png", at: "2f" });
    expect(() => verify(still, { pixels: { id } })).toThrow(/inspectPixels/);
  });

  it("rejects invalid or vacuous frame selections", () => {
    for (const frames of [[], [0], [1, 1], [0, 6], [0, 1.25], { from: -1, until: 3 }, { from: 0, until: 7 }]) {
      expect(() => verify(film, { pixels: { id, frames } })).toThrow(/frames/);
    }
  });
});
