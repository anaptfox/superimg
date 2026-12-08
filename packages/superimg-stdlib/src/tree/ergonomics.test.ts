import { describe, expect, it } from "vitest";
import { Frame, Stack, Text, Vector, layoutTree, lower, svgFragment, vector } from "./index.js";

describe("0.2.0 authoring ergonomics (svgFragment, colorMatrix, Text runs, Stack columns, aspectRatio)", () => {
  it("parses programmatic SVG strings via svgFragment and supports feColorMatrix", () => {
    const markup = '<defs><filter id="cm"><feColorMatrix type="saturate" values="0.2"/></filter></defs><rect x="0" y="0" width="100" height="50" fill="#f00" filter="url(#cm)"/>';
    const html = lower(Vector({ width: 200, height: 100 }, ...svgFragment(markup)));
    expect(html).toContain("<feColorMatrix");
    expect(html).toContain('type="saturate"');
    expect(html).toContain('values="0.2"');
  });

  it("supports typed vector.colorMatrix and blendMode on vector.group", () => {
    const html = lower(
      Vector(
        { width: 200, height: 100 },
        vector.defs(
          vector.filter(
            { id: "desat" },
            vector.colorMatrix({ type: "saturate", values: 0 }),
          ),
        ),
        vector.group(
          { filter: "desat", blendMode: "multiply" },
          vector.rect({ x: 0, y: 0, width: 100, height: 100, fill: "#3b82f6" }),
        ),
      ),
    );
    expect(html).toContain("<feColorMatrix");
    expect(html).toContain("mix-blend-mode:multiply");
  });

  it("renders mixed-style Text runs including subscripts and reveal", () => {
    const html = lower(
      Frame(
        { width: 600, height: 100 },
        Text({
          color: "#111",
          runs: [
            "H",
            { text: "2", baseline: "sub", weight: 700 },
            "O ",
            { text: "pure", italic: true, color: "#2563eb" },
          ],
        }),
      ),
    );
    expect(html).toContain("vertical-align:sub");
    expect(html).toContain("font-weight:700");
    expect(html).toContain("font-style:italic");
    expect(html).toContain("color:#2563eb");

    const revealed = lower(
      Frame(
        { width: 600, height: 100 },
        Text({
          color: "#111",
          reveal: 0.5,
          runs: ["Hello ", { text: "World!", weight: 700 }],
        }),
      ),
    );
    expect(revealed).toContain("Hello ");
    expect(revealed).not.toContain("World!");
  });

  it("lays out equal-width Stack grid columns with gap", () => {
    const laid = layoutTree(
      Stack(
        { width: 620, columns: 3, gap: 10 },
        Frame({ height: 50, fill: "#111" }),
        Frame({ height: 80, fill: "#222" }),
        Frame({ height: 40, fill: "#333" }),
        Frame({ height: 60, fill: "#444" }),
      ),
      { width: 620, height: 400 },
    );
    const kids = laid.children as Array<{ layout?: { x: number; y: number; width: number; height: number } }>;
    expect(kids[0]!.layout).toEqual({ x: 0, y: 0, width: 200, height: 50 });
    expect(kids[1]!.layout).toEqual({ x: 210, y: 0, width: 200, height: 80 });
    expect(kids[2]!.layout).toEqual({ x: 420, y: 0, width: 200, height: 40 });
    // Second row starts after tallest item in row 1 (80) + gap (10) = 90
    expect(kids[3]!.layout).toEqual({ x: 0, y: 90, width: 200, height: 60 });
  });

  it("derives missing height or width from aspectRatio on Frame", () => {
    const byWidth = layoutTree(Frame({ width: 320, aspectRatio: 16 / 9 }), { width: 800, height: 600 });
    expect(byWidth.layout?.width).toBe(320);
    expect(byWidth.layout?.height).toBeCloseTo(180, 4);

    const byHeight = layoutTree(Frame({ height: 200, aspectRatio: 4 / 3 }), { width: 800, height: 600 });
    expect(byHeight.layout?.height).toBe(200);
    expect(byHeight.layout?.width).toBeCloseTo(266.6667, 2);
  });
});
