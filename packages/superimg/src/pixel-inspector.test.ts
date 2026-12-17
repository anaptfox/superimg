import { it, expect } from "vitest";
import { createPixelInspector } from "./pixel-inspector.js";

it("picks shared colors, scopes isolation to the view and restores the original palette", () => {
  const frame = {
    width: 3,
    height: 1,
    data: Uint8Array.of(1, 0, 1),
    palette: ["#f00", "#ff0"],
    regions: [{ id: "eye", x: 0, y: 0, width: 1, height: 1 }],
  };
  const view = createPixelInspector(frame);
  frame.data.fill(0);
  frame.regions[0]!.x = 2;
  expect(view.at(0, 0)).toMatchObject({ index: 1, count: 2, regions: ["eye"] });
  expect(view.at(2, 0)?.regions).toEqual([]);
  expect(view.at(3, 0)).toBeNull();
  expect(view.at(0.5, 0)).toBeNull();
  expect(view.region("eye")?.x).toBe(0);
  view.recolor(1, "#00f");
  expect([...view.rgba(1)]).toEqual([
    0, 0, 255, 255, 31, 0, 0, 255, 0, 0, 255, 255,
  ]);
  expect(view.rgba()[4]).toBe(255);
  expect(() => view.setPalette(["#fff"])).toThrow();
  expect([...view.color(1).rgba]).toEqual([0, 0, 255, 255]);
  view.reset();
  expect([...view.color(1).rgba]).toEqual([255, 255, 0, 255]);
  expect(() => view.recolor(-1, "#fff")).toThrow();
});
