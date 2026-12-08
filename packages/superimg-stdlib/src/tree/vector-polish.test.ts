import { describe, expect, it } from "vitest";
import { morphPath } from "../svg/morph.js";
import { Frame, Vector, checkNativePortability, lower, lowerDisplayList, lowerSvg, vector } from "./index.js";

describe("Vector polish: trim, feather, and morphPath", () => {
  it("lowers trimStart/trimEnd/trimOffset to pathLength + dasharray/dashoffset in HTML and SVG", () => {
    const tree = Frame(
      { width: 400, height: 200 },
      Vector(
        { viewBox: { x: 0, y: 0, width: 400, height: 200 } },
        vector.path({
          d: "M 20 100 L 380 100",
          stroke: "#111827",
          strokeWidth: 4,
          trimStart: 0.2,
          trimEnd: 0.5,
        }),
      ),
    );
    const html = lower(tree, { width: 400, height: 200 });
    const svg = lowerSvg(tree, { width: 400, height: 200 });

    for (const markup of [html, svg]) {
      expect(markup).toContain('pathLength="1"');
      expect(markup).toContain('stroke-dasharray="0.3 2"');
      expect(markup).toContain('stroke-dashoffset="2.1"');
      expect(markup).not.toContain("trimStart=");
      expect(markup).not.toContain("trimEnd=");
    }
  });

  it("handles zero-length trim cleanly without leaving linecap dot artifacts", () => {
    const tree = Vector(
      { viewBox: { x: 0, y: 0, width: 100, height: 100 } },
      vector.path({
        d: "M 10 50 L 90 50",
        stroke: "#000",
        strokeWidth: 6,
        strokeLinecap: "round",
        trimStart: 0.4,
        trimEnd: 0.4,
      }),
    );
    const html = lower(tree, { width: 100, height: 100 });
    expect(html).toContain('stroke-opacity="0"');
    expect(html).toContain('stroke-dasharray="0 2"');
  });

  it("handles wrap-around trimOffset cleanly", () => {
    const tree = Vector(
      { viewBox: { x: 0, y: 0, width: 100, height: 100 } },
      vector.path({
        d: "M 10 50 L 90 50",
        stroke: "#000",
        strokeWidth: 4,
        trimStart: 0,
        trimEnd: 0.4,
        trimOffset: 0.8,
      }),
    );
    const html = lower(tree, { width: 100, height: 100 });
    expect(html).toContain('stroke-dasharray="0.4 0.6"');
    expect(html).toContain('stroke-dashoffset="0.2"');
  });

  it("lowers feather into deduplicated Gaussian blur filters in HTML/SVG and DisplayOp.feather", () => {
    const tree = Frame(
      { width: 300, height: 300 },
      Vector(
        { viewBox: { x: 0, y: 0, width: 300, height: 300 } },
        vector.circle({ cx: 100, cy: 100, r: 40, fill: "#fbbf24", feather: 4.5 }),
        vector.circle({ cx: 200, cy: 100, r: 30, fill: "#f59e0b", feather: 4.5 }),
      ),
    );
    const html = lower(tree, { width: 300, height: 300 });
    const svg = lowerSvg(tree, { width: 300, height: 300 });
    const dl = lowerDisplayList(tree, { width: 300, height: 300 });

    for (const markup of [html, svg]) {
      expect(markup).toContain('id="si-feather-4_5"');
      expect(markup).toContain("<feGaussianBlur");
      expect(markup).toContain('stdDeviation="4.5"');
      expect(markup).toContain('filter="url(#si-feather-4_5)"');
      // Filter should be deduplicated into one <filter> definition
      expect(markup.match(/id="si-feather-4_5"/g)?.length).toBe(1);
      expect(markup).not.toContain("feather=");
    }

    expect(dl.ops).toHaveLength(2);
    expect(dl.ops[0]?.feather).toBe(4.5);
    expect(dl.ops[1]?.feather).toBe(4.5);
  });

  it("morphPath interpolates arbitrary paths with different segment counts and command types", () => {
    const triangle = "M 50 10 L 90 90 L 10 90 Z";
    const square = "M 10 10 L 90 10 L 90 90 L 10 90 Z";
    const curve = "M 10 50 Q 50 0 90 50";

    expect(morphPath(triangle, square, 0)).toBe(triangle);
    expect(morphPath(triangle, square, 1)).toBe(square);

    const mid = morphPath(triangle, square, 0.5);
    expect(mid).toMatch(/^M/);
    expect(mid).toContain("C");
    expect(mid.endsWith("Z")).toBe(true);

    // Mixed open quadratic curve -> closed triangle should also succeed without throwing
    const openToClosed = morphPath(curve, triangle, 0.4, { arc: Math.PI / 4 });
    expect(openToClosed).toMatch(/^M/);
    expect(openToClosed).toContain("C");
  });

  it("treats fill=\"none\" on stroked VectorPath primitives as natively portable", () => {
    const tree = Frame(
      { width: 320, height: 180, fill: "#0b1020" },
      Vector(
        { width: 320, height: 180, viewBox: { x: 0, y: 0, width: 320, height: 180 } },
        vector.path({
          id: "orbit",
          d: "M 20 90 C 120 20 200 160 300 90",
          fill: "none",
          stroke: "#38bdf8",
          strokeWidth: 3,
          trimStart: 0.1,
          trimEnd: 0.75,
          feather: 4,
        }),
      ),
    );
    const portability = checkNativePortability(tree);
    expect(portability.portable).toBe(true);
    expect(portability.reasons).toEqual([]);
  });
});
