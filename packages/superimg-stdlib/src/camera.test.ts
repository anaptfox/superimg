import { describe, expect, it } from "vitest";
import { createCamera, type CameraMatrix, type CameraSegment } from "./camera.js";
import { easeInOutCubic } from "./easing.js";

function applyMatrix(m: CameraMatrix, x: number, y: number): { x: number; y: number } {
  return {
    x: m.a * x + m.c * y + m.e,
    y: m.b * x + m.d * y + m.f,
  };
}

describe("createCamera", () => {
  const viewport = { width: 1920, height: 1080 };
  const cam = createCamera(viewport);

  it("frames a world-space box centered in the viewport with optional fractional padding", () => {
    const box = { x: 100, y: 200, width: 480, height: 270 };
    const tight = cam.frame(box);
    expect(tight).toEqual({ x: 340, y: 335, zoom: 4, rotation: 0 });

    const padded = cam.frame(box, { padding: 0.12 });
    // 12% margin on each side leaves 76% usable viewport -> zoom = 4 * 0.76 = 3.04
    expect(padded.x).toBe(340);
    expect(padded.y).toBe(335);
    expect(padded.zoom).toBeCloseTo(3.04, 6);
    expect(padded.rotation).toBe(0);

    // Tall box is height-constrained
    const tall = cam.frame({ x: 0, y: 0, width: 100, height: 540 });
    expect(tall.zoom).toBeCloseTo(2, 6);
  });

  it("creates focused poses with default or explicit rotation", () => {
    expect(cam.focus({ x: 500, y: 300 }, 2.5)).toEqual({ x: 500, y: 300, zoom: 2.5, rotation: 0 });
    expect(cam.focus({ x: 500, y: 300 }, 2.5, 15)).toEqual({ x: 500, y: 300, zoom: 2.5, rotation: 15 });
  });

  it("interpolates zoom logarithmically for perceptually uniform push-ins", () => {
    const from = cam.focus({ x: 0, y: 0 }, 1, 0);
    const to = cam.focus({ x: 100, y: 200 }, 4, 20);

    // At progress 0.5, logarithmic zoom is geometric mean sqrt(1 * 4) = 2 (not arithmetic 2.5)
    const mid = cam.interpolate(from, to, 0.5);
    expect(mid.x).toBeCloseTo(50, 6);
    expect(mid.y).toBeCloseTo(100, 6);
    expect(mid.zoom).toBeCloseTo(2, 6);
    expect(mid.rotation).toBeCloseTo(10, 6);

    // Clamps out-of-range progress and respects custom easing
    expect(cam.interpolate(from, to, -0.5)).toEqual(from);
    expect(cam.interpolate(from, to, 1.5)).toEqual(to);

    const eased = cam.interpolate(from, to, 0.25, easeInOutCubic);
    const expectedEased = easeInOutCubic(0.25);
    expect(eased.zoom).toBeCloseTo(Math.pow(4, expectedEased), 6);
  });

  it("computes exact world-to-viewport affine matrices and SVG transform strings", () => {
    const box = { x: 100, y: 200, width: 480, height: 270 };
    const pose = cam.frame(box);
    const tx = cam.toTransform(pose);

    // Box center lands at viewport center
    const center = applyMatrix(tx.matrix, 340, 335);
    expect(center.x).toBeCloseTo(960, 6);
    expect(center.y).toBeCloseTo(540, 6);

    // Box top-left lands at (0, 0) and bottom-right lands at (1920, 1080)
    const tl = applyMatrix(tx.matrix, 100, 200);
    const br = applyMatrix(tx.matrix, 580, 470);
    expect(tl.x).toBeCloseTo(0, 6);
    expect(tl.y).toBeCloseTo(0, 6);
    expect(br.x).toBeCloseTo(1920, 6);
    expect(br.y).toBeCloseTo(1080, 6);

    expect(tx.scale).toBe(4);
    expect(tx.rotate).toBe(0);
    expect(tx.x).toBe(tx.matrix.e);
    expect(tx.y).toBe(tx.matrix.f);
    expect(tx.svgTransform).toBe("matrix(4 0 0 4 -400 -800)");
  });

  it("handles camera rotation accurately around the focused world point", () => {
    const pose = cam.focus({ x: 200, y: 100 }, 2, 90);
    const tx = cam.toTransform(pose);

    // Focus point stays pinned to viewport center
    const center = applyMatrix(tx.matrix, 200, 100);
    expect(center.x).toBeCloseTo(960, 6);
    expect(center.y).toBeCloseTo(540, 6);

    // Camera rolled +90 deg clockwise -> world rotates -90 deg (counter-clockwise)
    // A point 10 units to the right of focus (+10, 0) moves 20 units UP (0, -20) in viewport
    const rightOfFocus = applyMatrix(tx.matrix, 210, 100);
    expect(rightOfFocus.x).toBeCloseTo(960, 6);
    expect(rightOfFocus.y).toBeCloseTo(520, 6);
    expect(tx.rotate).toBe(-90);
    expect(tx.svgTransform).toMatch(/^matrix\(/);
  });

  it("evaluates multi-beat camera tracks (establish -> pushTo -> hold -> pullBack)", () => {
    const wide = cam.focus({ x: 960, y: 540 }, 1);
    const detail = cam.focus({ x: 400, y: 300 }, 4);

    const segments: CameraSegment[] = [
      { fromFrame: 0, untilFrame: 30, from: wide, to: detail },
      // Gap [30..60) acts as an implicit hold on `detail`
      { fromFrame: 60, untilFrame: 90, from: detail, to: wide, easing: easeInOutCubic },
    ];

    // Before first segment clamps to initial pose
    expect(cam.track(segments, -5).scale).toBeCloseTo(1, 6);
    // Mid push-in (frame 15 -> progress 0.5 -> log zoom = 2)
    expect(cam.track(segments, 15).scale).toBeCloseTo(2, 6);
    // Implicit hold during gap [30..60)
    expect(cam.track(segments, 45).scale).toBeCloseTo(4, 6);
    // Mid pull-back (frame 75 -> easeInOutCubic(0.5) = 0.5 -> log zoom = 2)
    expect(cam.track(segments, 75).scale).toBeCloseTo(2, 6);
    // After last segment clamps to final pose
    expect(cam.track(segments, 120).scale).toBeCloseTo(1, 6);

    // Empty track returns identity centered transform
    const identity = cam.track([], 10);
    expect(identity.matrix).toEqual({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
  });
});
