import { describe, expect, it } from "vitest";
import { Frame, Text } from "./primitives.js";
import { lower } from "./lower.js";
import { lowerSvg } from "./lower-svg.js";
import { lowerDisplayList } from "./display-list.js";

describe("Frame stadium pill radius clamping", () => {
  it("clamps Frame({ radius: 999 }) to Math.min(width, height) / 2 in SVG and DisplayList", () => {
    const pill = Frame({
      x: 10,
      y: 20,
      width: 240,
      height: 48,
      radius: 999,
      fill: "#1e293b",
      border: "4px solid #38bdf8",
      overflow: "hidden",
    });

    const svg = lowerSvg(pill, { width: 400, height: 200 });
    expect(svg).toContain('rx="24" ry="24"');
    expect(svg).not.toContain('rx="999"');
    // Border inset by border.width / 2 = 2 => inner radius = 24 - 2 = 22
    expect(svg).toContain('rx="22" ry="22"');

    const dl = lowerDisplayList(pill, { width: 400, height: 200 });
    const rectOp = dl.ops.find((op) => op.kind === "rect");
    expect(rectOp?.kind).toBe("rect");
    if (rectOp?.kind === "rect") {
      expect(rectOp.radius).toBe(24);
    }
    expect(rectOp?.clips?.[0]?.radius).toBe(24);
  });

  it("preserves small radii below Math.min(width, height) / 2 unchanged", () => {
    const card = Frame({ x: 0, y: 0, width: 200, height: 100, radius: 12, fill: "#0f172a" });
    const svg = lowerSvg(card, { width: 300, height: 200 });
    expect(svg).toContain('rx="12" ry="12"');

    const dl = lowerDisplayList(card, { width: 300, height: 200 });
    const rectOp = dl.ops.find((op) => op.kind === "rect");
    expect(rectOp?.kind === "rect" && rectOp.radius).toBe(12);
  });
});

describe("Text({ runs }) per-run color and embedded newlines", () => {
  it("renders per-run colors and embedded \\n across HTML, SVG, and DisplayList", () => {
    const tree = Frame(
      { width: 600, height: 200 },
      Frame(
        { x: 20, y: 20, width: 500 },
        Text({
          size: 32,
          color: "#e2e8f0",
          runs: [
            { text: "Alpha ", color: "#38bdf8", weight: 700 },
            { text: "Beta\nGamma ", color: "#fbbf24" },
            { text: "Delta", color: "#34d399", italic: true },
          ],
        }),
      ),
    );

    const html = lower(tree, { width: 600, height: 200 });
    expect(html).toContain("<br>");
    expect(html).toContain("color:#38bdf8");
    expect(html).toContain("color:#fbbf24");
    expect(html).toContain("color:#34d399");
    expect(html).toContain("Alpha ");
    expect(html).toContain("Beta");
    expect(html).toContain("Gamma ");
    expect(html).toContain("Delta");

    const svg = lowerSvg(tree, { width: 600, height: 200 });
    expect(svg).toContain('fill="#38bdf8"');
    expect(svg).toContain('fill="#fbbf24"');
    expect(svg).toContain('fill="#34d399"');
    expect(svg).toContain('font-style="italic"');
    // Two line <tspan x="..." dy="..."> elements
    const lineMatches = svg.match(/<tspan x="[^"]+" dy="[^"]+">/g) ?? [];
    expect(lineMatches.length).toBe(2);

    const dl = lowerDisplayList(tree, { width: 600, height: 200 });
    const textOp = dl.ops.find((op) => op.kind === "text");
    expect(textOp?.kind).toBe("text");
    if (textOp?.kind === "text") {
      expect(textOp.lines).toHaveLength(2);
      expect(textOp.lines[0]?.text).toBe("Alpha Beta");
      expect(textOp.lines[0]?.runs?.map((r) => ({ text: r.text, color: r.color }))).toEqual([
        { text: "Alpha ", color: "#38bdf8" },
        { text: "Beta", color: "#fbbf24" },
      ]);
      expect(textOp.lines[1]?.text).toBe("Gamma Delta");
      expect(textOp.lines[1]?.runs?.map((r) => ({ text: r.text, color: r.color }))).toEqual([
        { text: "Gamma ", color: "#fbbf24" },
        { text: "Delta", color: "#34d399" },
      ]);
    }
  });

  it("handles blank lines from consecutive \\n\\n in Text({ runs })", () => {
    const tree = Frame(
      { x: 0, y: 0, width: 400 },
      Text({
        size: 24,
        runs: [
          { text: "Top\n\n", color: "#f87171" },
          { text: "Bottom", color: "#60a5fa" },
        ],
      }),
    );

    const dl = lowerDisplayList(tree, { width: 400, height: 200 });
    const textOp = dl.ops.find((op) => op.kind === "text");
    expect(textOp?.kind).toBe("text");
    if (textOp?.kind === "text") {
      expect(textOp.lines.map((l) => l.text)).toEqual(["Top", "", "Bottom"]);
      expect(textOp.lines[0]?.runs?.[0]?.color).toBe("#f87171");
      expect(textOp.lines[2]?.runs?.[0]?.color).toBe("#60a5fa");
    }
  });
});
