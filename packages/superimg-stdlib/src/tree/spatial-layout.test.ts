import { describe, expect, it } from "vitest";
import {
  keepRectInside,
  placeBesideAnchor,
  resolveSpatialLayout,
} from "./spatial-layout.js";

describe("2D spatial constraint solver (resolveSpatialLayout)", () => {
  it("clamps rectangles strictly inside bounds", () => {
    const res = keepRectInside(
      { x: -40, y: 980, width: 200, height: 80 },
      { x: 20, y: 20, width: 1000, height: 1000 },
    );
    expect(res.clamped).toBe(true);
    expect(res.rect).toEqual({ x: 20, y: 940, width: 200, height: 80 });
  });

  it("places anchored callouts beside target and flips side to avoid fixed obstacles", () => {
    const stage = { x: 0, y: 0, width: 1080, height: 1920 };
    const result = resolveSpatialLayout(
      [
        {
          id: "bubble-1",
          width: 300,
          height: 120,
          anchor: { x: 400, y: 300, width: 100, height: 100 },
          prefer: ["top", "bottom", "right", "left"],
          gap: 16,
        },
      ],
      {
        bounds: stage,
        // Block the preferred "top" slot directly above the anchor.
        obstacles: [{ id: "header", x: 300, y: 120, width: 400, height: 160 }],
      },
    );

    expect(result.allClear).toBe(true);
    expect(result.byId["bubble-1"]?.side).toBe("bottom");
    expect(result.byId["bubble-1"]?.overlapArea).toBe(0);
    expect(result.byId["bubble-1"]!.y).toBeGreaterThanOrEqual(416);
  });

  it("separates multiple competing sibling bubbles around adjacent speakers without overlap", () => {
    const safeBox = { x: 60, y: 140, width: 960, height: 1480 };
    const result = resolveSpatialLayout(
      [
        {
          id: "callout-a",
          width: 320,
          height: 110,
          anchor: { x: 340, y: 700, width: 80, height: 80 },
          priority: 2,
        },
        {
          id: "callout-b",
          width: 320,
          height: 110,
          anchor: { x: 420, y: 700, width: 80, height: 80 },
          priority: 1,
        },
      ],
      {
        bounds: safeBox,
        obstacles: [
          { id: "speaker-a", x: 340, y: 700, width: 80, height: 180 },
          { id: "speaker-b", x: 420, y: 700, width: 80, height: 180 },
        ],
        padding: 12,
      },
    );

    expect(result.allClear).toBe(true);
    const a = result.byId["callout-a"]!;
    const b = result.byId["callout-b"]!;
    expect(a.overlapArea).toBe(0);
    expect(b.overlapArea).toBe(0);
    // Both stay strictly inside safeBox
    expect(a.x).toBeGreaterThanOrEqual(safeBox.x);
    expect(b.x).toBeGreaterThanOrEqual(safeBox.x);
    expect(a.x + a.width).toBeLessThanOrEqual(safeBox.x + safeBox.width);
    expect(b.x + b.width).toBeLessThanOrEqual(safeBox.x + safeBox.width);
  });

  it("placesBesideAnchor computes exact coordinates for all sides", () => {
    const anchor = { x: 100, y: 200, width: 50, height: 40 };
    expect(placeBesideAnchor(anchor, { width: 100, height: 30 }, "top", 10)).toEqual({
      x: 75,
      y: 160,
      width: 100,
      height: 30,
    });
    expect(placeBesideAnchor(anchor, { width: 100, height: 30 }, "right", 10)).toEqual({
      x: 160,
      y: 205,
      width: 100,
      height: 30,
    });
  });
});
