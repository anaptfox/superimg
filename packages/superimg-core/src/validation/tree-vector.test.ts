import { describe, expect, it } from "vitest";
import { Frame, Html, Vector, vector, vsvg, walkMediaTree } from "@superimg/stdlib/tree";
import { analyzeTechnicalFrame } from "./analysis.js";

function check(tree: Parameters<typeof walkMediaTree>[0]) {
  const size = { width: 200, height: 120 };
  const measurer = { measure: (text: string) => ({ width: text.length * 8, ascent: 10, descent: 2, exact: true }) };
  return analyzeTechnicalFrame({ ...size, html: "<svg/>", frame: 0, progress: 0, nodes: walkMediaTree(tree, { ...size, measurer }) });
}

describe("drawing diagnostics", () => {
  it("reports text outside its viewport or stage and overlapping labels", () => {
    const tree = Frame({ width: 200, height: 120 },
      Vector({ x: 20, y: 10, width: 100, height: 80 }, vsvg`
        <text id="overflow" x="86" y="26">Wide</text>
        <text id="left" x="12" y="55">One</text>
        <text id="right" x="25" y="57">Two</text>
        <text id="separate" x="70" y="55">Far</text>
        <text id="hidden" x="12" y="55" style="display:none">One</text>
        <text id="outside" x="2" y="-16">Above</text>
      `));
    expect(check(tree).issues.filter(issue => issue.code === "VECTOR_TEXT_OUT_OF_BOUNDS")).toEqual([
      expect.objectContaining({ nodeId: "overflow", severity: "warning", details: { boundary: "Vector viewport", whollyOutside: false, estimated: true, metrics: "font" } }),
      expect.objectContaining({ nodeId: "outside", details: { boundary: "canvas", whollyOutside: true, estimated: true, metrics: "font" } }),
    ]);
    expect(check(tree).issues.filter(issue => issue.code === "VECTOR_TEXT_OVERLAP")).toEqual([
      expect.objectContaining({ nodeId: "left", relatedIds: ["right"], severity: "warning", details: expect.objectContaining({ estimated: true }) }),
    ]);
  });

  it("checks transposed shape coordinates and ignores non-rendered definition geometry", () => {
    const tree = Vector({ width: 200, height: 120 }, vsvg`
      <defs><clipPath id="crop"><rect id="def" x="-1000" width="5000" height="5000"/></clipPath></defs>
      <g transform="translate(190 18)">
        <ellipse id="partial" cx="2" cy="2" rx="14" ry="5"/>
        <image id="outside" x="30" width="32" height="11" href="tile.png"/>
        <polygon id="left" points="-300,2 -288,9 -282,7"/>
      </g>
    `);
    expect(check(tree).issues.filter(issue => issue.code === "VECTOR_ELEMENT_OUTSIDE_CANVAS")).toEqual([
      expect.objectContaining({ nodeId: "partial", details: expect.objectContaining({ whollyOutside: false }) }),
      expect.objectContaining({ nodeId: "outside", details: expect.objectContaining({ whollyOutside: true }) }),
      expect.objectContaining({ nodeId: "left", details: expect.objectContaining({ whollyOutside: true }) }),
    ]);
  });

  it("reports numeric props and path/transform strings before normalization", () => {
    const tree = Vector({ width: 200, height: 120 },
      vector.rect({ id: "number", width: Infinity, height: 10 }),
      vector.group({ id: "matrix", transform: { scale: NaN } }),
      vsvg`<path id="path" d="M0 0 L1e999 40"/><text id="literal" x="10" y="30">NaN</text>`);
    expect(check(tree).issues.filter(issue => issue.code === "VECTOR_NON_FINITE_ATTRIBUTE")).toEqual([
      expect.objectContaining({ nodeId: "number", severity: "error", details: { attributes: ["width"] } }),
      expect.objectContaining({ nodeId: "matrix", details: { attributes: ["transform"] } }),
      expect.objectContaining({ nodeId: "path", details: { attributes: ["d"] } }),
    ]);
  });

  it("warns on opaque markup until the author acknowledges it and preserves coverage", () => {
    for (const html of ["<div>widget</div>", "<svg><circle r='3'/></svg>"]) {
      expect(check(Html({ html })).issues).toContainEqual(expect.objectContaining({
        code: "HTML_REQUIRES_OPAQUE", severity: "warning", message: expect.stringContaining("vsvg"),
      }));
      const acknowledged = check(Html({ html, opaque: true }));
      expect(acknowledged.issues.some(issue => issue.code === "HTML_REQUIRES_OPAQUE")).toBe(false);
      expect(acknowledged.coverage.geometry.opaqueRegions).toBe(1);
    }
  });
});
