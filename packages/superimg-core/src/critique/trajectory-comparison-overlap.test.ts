import { describe, expect, it } from "vitest";
import type { EntityFrameSample, TrajectoryInspectionReport } from "./craft-review.js";
import { compareObservations } from "./trajectory-comparison.js";

type Box = { x: number; y: number; width: number; height: number; opacity?: number; path?: string };

function report(boxes: readonly Box[], before = false): TrajectoryInspectionReport {
  return {
    requestedTimes: [0], observations: [{ seconds: 0, frame: 0, encodedSeconds: 0 }],
    width: 2_000, height: 2_000, fps: 30, durationSeconds: 1, sampleCount: 1, outline: [],
    trajectories: boxes.map((box, index) => {
      const entity = `e${String(index).padStart(3, "0")}`;
      const sample: EntityFrameSample = {
        occurrence: entity, id: entity,
        frame: 0, seconds: 0,
        bounds: before ? { ...box, x: -10_000 - index * 100 } : box,
        opacity: box.opacity ?? 1, scale: 1, rotate: 0, clipped: false, tag: "rect",
        ...(box.path ? { path: box.path } : {}),
      };
      return { entity, tag: "rect", samples: [sample], maxVelocityPxPerSec: 0,
        clippedFrames: 0, minOpacity: sample.opacity, maxOpacity: sample.opacity };
    }),
  };
}

function bruteForce(boxes: readonly Box[], threshold: number): [string, string, number][] {
  const pairs: [string, string, number][] = [];
  for (let i = 0; i < boxes.length; i++) {
    const one = boxes[i]!;
    for (let j = i + 1; j < boxes.length; j++) {
      const two = boxes[j]!;
      if ((one.opacity ?? 1) <= 0.05 || (two.opacity ?? 1) <= 0.05) continue;
      if (one.path && two.path && (one.path.startsWith(`${two.path}.`) || two.path.startsWith(`${one.path}.`))) continue;
      const area = Math.max(0, Math.min(one.x + one.width, two.x + two.width) - Math.max(one.x, two.x))
        * Math.max(0, Math.min(one.y + one.height, two.y + two.height) - Math.max(one.y, two.y));
      if (area > 0 && area >= threshold) pairs.push([`e${String(i).padStart(3, "0")}`, `e${String(j).padStart(3, "0")}`, Number(area.toFixed(2))]);
    }
  }
  return pairs;
}

function observedPairs(boxes: readonly Box[], threshold: number): [string, string, number][] {
  const result = compareObservations(report(boxes, true), report(boxes), {
    times: [0], overlapAreaThreshold: threshold,
  });
  return result.changes.filter(change => change.kind === "new-overlap")
    .map(change => [change.entity, change.otherEntity!, change.overlapArea!] as [string, string, number]);
}

describe("trajectory overlap sweep", () => {
  it("matches the brute-force order and thresholds for deterministic sparse layouts", () => {
    let seed = 0x51a7;
    const random = () => {
      seed = (seed * 1_664_525 + 1_013_904_223) >>> 0;
      return seed / 0x1_0000_0000;
    };
    const boxes = Array.from({ length: 240 }, (_, index): Box => ({
      x: Math.floor(random() * 800), y: Math.floor(random() * 800),
      width: 8 + Math.floor(random() * 55), height: 8 + Math.floor(random() * 55),
      opacity: index % 17 === 0 ? 0.02 : 1,
      ...(index % 19 === 0 ? { path: "root" } : index % 23 === 0 ? { path: "root.child" } : {}),
    }));
    for (const threshold of [0, 36, 300]) {
      expect(observedPairs(boxes, threshold)).toEqual(bruteForce(boxes, threshold));
    }
  });

  it("preserves deterministic pair order in dense scenes", () => {
    const boxes = Array.from({ length: 80 }, () => ({ x: 10, y: 10, width: 100, height: 100 }));
    const actual = observedPairs(boxes, 1);
    expect(actual).toEqual(bruteForce(boxes, 1));
    expect(actual).toHaveLength(80 * 79 / 2);
  });
});
