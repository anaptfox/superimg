import { describe, expect, it } from "vitest";
import { video } from "@superimg/types";
import { Frame, Vector, vector, walkMediaTree, layoutTree } from "@superimg/stdlib/tree";
import { scanTreePaintIssues } from "../validation/tree-paint.js";
import { checkCraft } from "./craft-review.js";

describe("illustration-aware craft & contrast linters", () => {
  it("resolves VectorRect dark pill backdrop for WCAG text contrast on a light stage", () => {
    const tree = Frame(
      { width: 640, height: 360, fill: "#f8fafc" },
      Vector(
        { width: 640, height: 360, viewBox: { x: 0, y: 0, width: 640, height: 360 } },
        vector.rect({ x: 40, y: 40, width: 260, height: 60, rx: 30, fill: "#0f172a" }),
        vector.text({ id: "pill-label", x: 70, y: 78, size: 22, fill: "#ffffff" }, "Launch Now"),
      ),
    );
    const laidOut = layoutTree(tree, { width: 640, height: 360 });
    const nodes = walkMediaTree(laidOut);
    const issues = scanTreePaintIssues(nodes, {
      frame: 0,
      progress: 0,
      width: 640,
      height: 360,
      background: "#f8fafc",
    });
    expect(issues.some((i) => i.code === "LOW_CONTRAST_TEXT")).toBe(false);
  });

  it("groups dense Vector artwork paths as one focal unit and exempts enclosing backdrops & diegetic labels", () => {
    const mod = video({
      size: { width: 800, height: 450 },
      fps: 10,
      duration: 1,
      background: "#0f172a",
      render() {
        const waves = Array.from({ length: 40 }, (_, i) =>
          vector.path({ d: `M 0 ${200 + i * 5} L 800 ${200 + i * 5}`, stroke: "#38bdf8", strokeWidth: 2, fill: "none" }),
        );
        return Frame(
          { width: 800, height: 450, fill: "#0f172a" },
          Vector(
            { width: 800, height: 450, viewBox: { x: 0, y: 0, width: 800, height: 450 } },
            ...waves,
            vector.rect({ entity: "prop-card", x: 60, y: 60, width: 320, height: 120, fill: "#1e293b" }),
            vector.text(
              { entity: "diegetic-readout", semantic: { role: "diegetic" }, x: 80, y: 120, size: 12, fill: "#f8fafc" },
              "STATUS OK READY 01 02 03 04 05",
            ),
          ),
        );
      },
    });

    const report = checkCraft(mod, { times: [0, 0.3, 0.6, 0.9] });
    expect(report.findings.some((f) => f.code === "TEMPORAL_CLUTTER_SPIKE")).toBe(false);
    expect(report.findings.some((f) => f.code === "TEMPORAL_UNINTENDED_OVERLAP")).toBe(false);
    expect(report.findings.some((f) => f.code === "TEMPORAL_READING_TIME_SHORT")).toBe(false);
  });
});
