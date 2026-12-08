import { describe, expect, it } from "vitest";
import { Frame, Image, Stack, Text, Fill, Vector, vector, walkMediaTree } from "@superimg/stdlib/tree";
import { scanTreeLayoutIssues, type SemanticTreeNode } from "./tree.js";

const exact = { measure: (text: string) => ({ width: text.length * 10, ascent: 16, descent: 4, exact: true }) };
const walk = (tree: Parameters<typeof walkMediaTree>[0]) =>
  walkMediaTree(tree, { width: 1200, height: 560, measurer: exact }) as SemanticTreeNode[];
const zeroBoxes = (nodes: readonly SemanticTreeNode[]) =>
  scanTreeLayoutIssues(nodes, { frame: 0, progress: 0 }).filter((issue) => issue.code === "ZERO_BOX");
const stage = (...children: Parameters<typeof Frame>[1][]) =>
  Frame({ width: 1200, height: 560 }, Fill({ color: "#0B0E12" }), ...children);
const art = (...children: Parameters<typeof Vector>[1][]) =>
  stage(Vector({ id: "art", width: 1200, height: 560, viewBox: { x: 0, y: 0, width: 1200, height: 560 } }, ...children));

describe("ZERO_BOX on HTML containers", () => {
  it("accepts a font-measured, unpainted wrapper that collapses while its children still paint", () => {
    // Site shape: a positioned Frame hugging a centred row. The centred Stack
    // implies height "fill", so the hugging Frame resolves to 0px tall.
    const nodes = walk(stage(
      Frame({ id: "row", x: 58, y: 190 },
        Stack({ direction: "row", gap: 18, align: "center" },
          Text({ size: 23, color: "#ffffff" }, "ADMISSION ="),
          Frame({ width: 208, height: 68, fill: "#1d2a35" }))),
    ));
    const row = nodes.find((node) => node.id === "row")!;
    expect(row.layout?.height).toBe(0);
    expect((row.layout as { estimated?: boolean } | undefined)?.estimated).toBeUndefined();
    expect(zeroBoxes(nodes)).toEqual([]);
  });

  it("accepts a collapsed wrapper whose only children are layered fills", () => {
    const nodes: SemanticTreeNode[] = [
      { tag: "Stack", path: "0", childCount: 2, layout: { x: 0, y: 0, width: 1200, height: 560 } },
      { tag: "Stack", path: "0.0", parentPath: "0", childCount: 2, layout: { x: 0, y: 0, width: 1200, height: 0 } },
      { tag: "Fill", path: "0.0.0", parentPath: "0.0", childCount: 0, layout: { x: 0, y: 0, width: 1200, height: 0 }, paint: { fill: "#0B0E12" } },
      { tag: "Fill", path: "0.0.1", parentPath: "0.0", childCount: 0, layout: { x: 0, y: 0, width: 1200, height: 0 }, paint: { complex: true } },
    ];
    expect(zeroBoxes(nodes)).toEqual([]);
  });

  it("still fails a painted zero box, including a painted bar inside a clipping track", () => {
    const nodes = walk(stage(
      Frame({ x: 300, y: 228, width: 400, height: 8, fill: "#3A4A56", overflow: "hidden" },
        Frame({ id: "bar", width: 0, height: 8, fill: "#A8B4BE" })),
    ));
    expect(zeroBoxes(nodes)).toEqual([
      expect.objectContaining({ severity: "error", nodeId: "bar", message: "#bar is 0×8", details: expect.objectContaining({ reason: "painted" }) }),
    ]);
  });

  it("fails an unpainted zero wrapper that clips its children", () => {
    const nodes = walk(stage(
      Frame({ id: "window", x: 40, y: 40, width: 0, height: 120, overflow: "hidden" },
        Text({ size: 20, color: "#ffffff" }, "hidden copy")),
    ));
    const issues = zeroBoxes(nodes);
    expect(issues).toContainEqual(expect.objectContaining({
      severity: "error",
      nodeId: "window",
      message: "#window is 0×120 and clips its children",
      details: expect.objectContaining({ reason: "clips-children" }),
    }));
    // The clip is attributed to the wrapper, not repeated on clipped descendants.
    expect(issues.filter((issue) => issue.details?.reason === "clips-children")).toHaveLength(1);
  });

  it("does not report a clipping zero wrapper with nothing inside or a hidden painted box", () => {
    const nodes = walk(stage(
      Frame({ x: 40, y: 40, width: 0, height: 120, overflow: "hidden" }),
      Frame({ id: "faded", x: 40, y: 40, width: 0, height: 20, fill: "#ffffff", style: { opacity: 0 } }),
    ));
    expect(zeroBoxes(nodes)).toEqual([]);
  });

  it("keeps zero-size leaf content as an error", () => {
    const nodes = walk(stage(Frame({ x: 10, y: 10 }, Image({ id: "logo", src: "https://example.com/logo.png", width: 0, height: 40 }))));
    expect(zeroBoxes(nodes)).toEqual([
      expect.objectContaining({ severity: "error", nodeId: "logo", details: expect.objectContaining({ reason: "content" }) }),
    ]);
  });
});

describe("ZERO_BOX on SVG geometry", () => {
  it("accepts horizontal and vertical strokes with one zero axis", () => {
    const nodes = walk(art(
      vector.path({ id: "rule", d: "M 52 580 L 1015 580", fill: "none", stroke: "#ffffff", strokeWidth: 2 }),
      vector.path({ id: "post", d: "M 475 378 V 466", fill: "none", stroke: "#ffffff", strokeWidth: 2 }),
    ));
    expect(zeroBoxes(nodes)).toEqual([]);
  });

  it("accepts a zero-length stroked path because its caps paint a dot", () => {
    // Draw-on at progress 0: `M 94 520 H ${94 + 966 * p}`.
    const nodes = walk(art(
      vector.path({ id: "underline", d: "M 94 520 H 94", fill: "none", stroke: "#65C7EA", strokeWidth: 13, strokeLinecap: "round" }),
      vector.path({ id: "tick", d: "M 956 449 L 956 449", fill: "none", stroke: "#B64F3E", strokeWidth: 4 }),
    ));
    expect(zeroBoxes(nodes)).toEqual([]);
  });

  it("measures a full-circle arc instead of collapsing it to a point", () => {
    const nodes = walk(art(
      vector.path({ id: "ring", d: "M 760 148 A 182 182 0 1 1 759.999 148", fill: "none", stroke: "#B64F3E", strokeWidth: 48 }),
    ));
    const ring = nodes.find((node) => node.id === "ring")!;
    expect(ring.bounds?.width).toBeGreaterThan(300);
    expect(ring.bounds?.height).toBeGreaterThan(300);
    expect(zeroBoxes(nodes)).toEqual([]);
  });

  it("warns, without failing, on degenerate geometry that paints nothing at this instant", () => {
    const nodes = walk(art(
      vector.path({ id: "blob", d: "M 5 5 L 5 5 Z", fill: "#ffffff" }),
      vector.circle({ id: "pop", cx: 300, cy: 200, r: 0, fill: "#ffffff" }),
      vector.rect({ id: "grow", x: 10, y: 10, width: 0, height: 0, fill: "#ffffff" }),
    ));
    const issues = zeroBoxes(nodes);
    expect(issues.map((issue) => [issue.nodeId, issue.severity])).toEqual([
      ["blob", "warning"],
      ["pop", "warning"],
      ["grow", "warning"],
    ]);
    expect(issues[0]?.message).toBe("#blob is 0×0 and paints nothing at this frame");
    expect(issues.every((issue) => issue.details?.reason === "degenerate-vector-geometry")).toBe(true);
  });

  it("reports degenerate children once, not again on the group, defs, or mask that contains them", () => {
    const nodes = walk(art(
      vector.defs(vector.mask({ id: "reveal" }, vector.circle({ id: "mask-dot", cx: 10, cy: 10, r: 0, fill: "#ffffff" }))),
      vector.group({ id: "cluster" }, vector.circle({ id: "a", cx: 20, cy: 20, r: 0, fill: "#ffffff" })),
    ));
    expect(zeroBoxes(nodes).map((issue) => issue.nodeId)).toEqual(["mask-dot", "a"]);
  });

  it("still fails a zero-size Vector viewport", () => {
    const nodes: SemanticTreeNode[] = [
      { tag: "Vector", id: "art", path: "0", namespace: "svg", childCount: 1, bounds: { x: 0, y: 0, width: 0, height: 0 } },
    ];
    expect(zeroBoxes(nodes)).toEqual([expect.objectContaining({ severity: "error", nodeId: "art" })]);
  });
});
