import { describe, expect, it } from "vitest";
import { Fill, Frame, Text, video } from "../index.js";
import { checkLoopSeam } from "../index.inspection.js";

describe("inspection checkLoopSeam", () => {
  it("verifies a periodic loop across editions without snapping preWrap to start", () => {
    const media = video({
      duration: "4s",
      fps: 30,
      size: { width: 320, height: 180 },
      temporal: "loop",
      editions: {
        square: {
          size: { width: 200, height: 200 },
          render: (ctx) => {
            const x = 40 + 20 * Math.sin(2 * Math.PI * ctx.timeline.progress);
            return Frame({ id: "dot", x, y: 40, width: 20, height: 20 }, Fill({ color: "#3b82f6" }));
          },
        },
      },
      render: (ctx) => {
        const x = 20 + ctx.std.oscillate(ctx.timeline.seconds, { period: "4s", min: 0, max: 60 });
        return Frame({ id: "orb", x, y: 20, width: 20, height: 20 }, Fill({ color: "#10b981" }));
      },
    });

    const report = checkLoopSeam(media, { editions: "all" });
    expect(report.ok).toBe(true);
    expect(report.temporal).toBe("loop");
    expect(report.issues).toEqual([]);
    expect(report.editions).toHaveLength(2);
    for (const ed of report.editions) {
      expect(ed.ok).toBe(true);
      expect(ed.start.seconds).toBe(0);
      expect(ed.boundary.seconds).toBe(4);
      expect(ed.boundary.progress).toBe(1);
      expect(ed.preWrap.seconds).toBeCloseTo(4 - 1 / 30, 5);
      expect(ed.preWrap.progress).toBeLessThan(1);
      expect(ed.preWrapMatchesStart).toBe(false);
    }
  });

  it("flags seam discontinuity when a non-periodic motion or edition does not close", () => {
    const media = video({
      duration: "2s",
      fps: 30,
      size: { width: 200, height: 100 },
      temporal: "loop",
      editions: {
        broken: {
          size: { width: 100, height: 100 },
          render: (ctx) =>
            Frame(
              { id: "drift", x: ctx.timeline.seconds * 30, y: 10, width: 20, height: 20 },
              Text({ color: "#fff", size: 12 }, ctx.timeline.progress >= 1 ? "End" : "Start"),
            ),
        },
      },
      render: (ctx) =>
        Frame(
          { id: "closed", x: 10 + 10 * Math.cos(2 * Math.PI * ctx.timeline.progress), y: 10, width: 20, height: 20 },
          Fill({ color: "#fff" }),
        ),
    });

    const report = checkLoopSeam(media, { editions: ["default", "broken"] });
    expect(report.ok).toBe(false);
    expect(report.editions[0]?.ok).toBe(true);
    expect(report.editions[1]?.ok).toBe(false);
    expect(report.issues.some((issue) => issue.code === "LOOP_SEAM_BROKEN" && issue.edition === "broken")).toBe(true);
  });
});
