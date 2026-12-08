import { describe, expect, it } from "vitest";
import { Vector, vector, measureVectorBounds } from "./index.js";

describe("measureVectorBounds", () => {
  it("measures transformed vector fragments while ignoring defs and hidden nodes", () => {
    const fragment = vector.group(
      { transform: { x: 100, y: 50, scale: 2 } },
      vector.defs(vector.rect({ x: 0, y: 0, width: 999, height: 999, fill: "#fff" })),
      vector.group({ opacity: 0 }, vector.circle({ cx: 500, cy: 500, r: 200, fill: "#f00" })),
      vector.rect({ x: 10, y: 20, width: 30, height: 40, fill: "#0ea5e9" }),
    );
    const bounds = measureVectorBounds(fragment);
    expect(bounds).toEqual({ x: 120, y: 90, width: 60, height: 80 });
  });

  it("measures full Vector trees with viewBox scaling", () => {
    const svg = Vector(
      { width: 400, height: 200, viewBox: { x: 0, y: 0, width: 200, height: 100 } },
      vector.circle({ cx: 50, cy: 50, r: 25, fill: "#22c55e" }),
    );
    const bounds = measureVectorBounds(svg, { width: 400, height: 200 });
    expect(bounds).toEqual({ x: 50, y: 50, width: 100, height: 100 });
  });

  it("intersects clipPath bounds on clipped elements and transformed groups", () => {
    const directClip = [
      vector.defs(vector.clip({ id: "c" }, vector.rect({ x: 0, y: 0, width: 50, height: 50 }))),
      vector.rect({ x: 0, y: 0, width: 200, height: 200, clip: "c", fill: "#38bdf8" }),
    ];
    expect(measureVectorBounds(directClip)).toEqual({ x: 0, y: 0, width: 50, height: 50 });

    const groupClip = [
      vector.defs(vector.clip({ id: "win" }, vector.rect({ x: 10, y: 20, width: 40, height: 30 }))),
      vector.group(
        { transform: { x: 100, y: 50, scale: 2 }, clip: "win" },
        vector.rect({ x: 0, y: 0, width: 200, height: 200, fill: "#f43f5e" }),
      ),
    ];
    expect(measureVectorBounds(groupClip)).toEqual({ x: 120, y: 90, width: 80, height: 60 });

    const clippedOut = [
      vector.defs(vector.clip({ id: "small" }, vector.rect({ x: 0, y: 0, width: 20, height: 20 }))),
      vector.rect({ x: 100, y: 100, width: 50, height: 50, clip: "small", fill: "#22c55e" }),
    ];
    expect(measureVectorBounds(clippedOut)).toBeUndefined();
  });

  it("expands stroked shapes and paths by half strokeWidth while respecting transforms and clips", () => {
    const arc = measureVectorBounds([
      vector.path({ d: "M100 100 A50 50 0 0 1 200 100", fill: "none", stroke: "#000", strokeWidth: 2 }),
    ]);
    expect(arc).toBeDefined();
    expect(arc!.x).toBeCloseTo(99, 1);
    expect(arc!.y).toBeCloseTo(49, 0);
    expect(arc!.width).toBeCloseTo(102, 1);

    const line = measureVectorBounds([
      vector.line({ x1: 10, y1: 10, x2: 10, y2: 50, stroke: "#000", strokeWidth: 4 }),
    ]);
    expect(line).toEqual({ x: 8, y: 8, width: 4, height: 44 });

    const nonScaling = measureVectorBounds([
      vector.group(
        { transform: { scale: 2 } },
        vector.rect({ x: 10, y: 10, width: 20, height: 20, fill: "none", stroke: "#000", strokeWidth: 4, vectorEffect: "non-scaling-stroke" }),
      ),
    ]);
    expect(nonScaling).toEqual({ x: 18, y: 18, width: 44, height: 44 });
  });
});
