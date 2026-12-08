import { describe, expect, it } from "vitest";
import { cameraMatrix, interpolateCamera, resolveCamera } from "./scene-camera.js";
import { transformScenePoint } from "./scene.js";

const viewport = { width: 200, height: 100 };

describe("shared camera", () => {
  it("fits world bounds with padding and alignment, capped by maxZoom", () => {
    const camera = resolveCamera({
      fit: { target: { x: 25, y: 30, width: 20, height: 20 }, padding: 10 },
      align: { x: 0, y: 1 },
      maxZoom: 2,
    }, viewport);
    expect(camera.zoom).toBe(2);
    const matrix = cameraMatrix(camera);
    expect(transformScenePoint(matrix, { x: 25, y: 30 })).toEqual({ x: 10, y: 50 });
    expect(transformScenePoint(matrix, { x: 45, y: 50 })).toEqual({ x: 50, y: 90 });
  });

  it("clamps focus to nonzero stage edges when cropped or letterboxed", () => {
    const clampTo = { x: 10, y: 20, ...viewport };
    const target = { x: 40, y: 20, width: 0, height: 0 };
    expect(resolveCamera({ focus: { target, zoom: 2 }, clampTo }, viewport))
      .toEqual({ x: -20, y: -40, zoom: 2, rotation: 0 });
    expect(resolveCamera({ focus: { target, zoom: 0.5 }, clampTo }, viewport))
      .toEqual({ x: 80, y: 40, zoom: 0.5, rotation: 0 });
  });

  it("zooms out during a long pan and arrives at the exact authored view", () => {
    const from = { x: 0, y: 0, zoom: 2, rotation: 0 };
    const to = { x: -1600, y: 0, zoom: 2, rotation: 0 };
    const middle = interpolateCamera(from, to, 0.5, viewport);
    const start = interpolateCamera(from, to, 0, viewport);
    const end = interpolateCamera(from, to, 1, viewport);
    expect(start).toEqual(from);
    expect(end).toEqual(to);
    expect(middle.zoom).toBeLessThan(1);
    expect(transformScenePoint(cameraMatrix(middle), { x: 450, y: 25 }).x).toBeCloseTo(100);
  });

  it("takes the shortest rotation across the wrap and zooms geometrically around a fixed center", () => {
    const target = { x: 12, y: 15, width: 0, height: 0 };
    const from = resolveCamera({ focus: { target, zoom: 1 }, rotation: 350 }, viewport);
    const to = resolveCamera({ focus: { target, zoom: 9 }, rotation: 10 }, viewport);
    const middle = interpolateCamera(from, to, 0.5, viewport);
    expect(middle.zoom).toBeCloseTo(3);
    expect(middle.rotation).toBe(360);
    const projected = transformScenePoint(cameraMatrix(middle), target);
    expect(projected.x).toBeCloseTo(100);
    expect(projected.y).toBeCloseTo(50);
  });
});
