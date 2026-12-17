import { describe, expect, it } from "vitest";
import { video } from "@superimg/types";
import { Frame, Vector, vector } from "@superimg/stdlib/tree";
import { checkEdit, type CheckEditOptions } from "./check-edit.js";
import { explainMismatch } from "./explain.js";
import { planOutputs } from "./outputs.js";

const size = { width: 320, height: 180 };
const fps = 12;

function makeScene(options: {
  dx?: number;
  jumpFrame?: number;
  jumpDx?: number;
  portraitColor?: string;
  omitFrame?: number;
} = {}) {
  return video({
    size,
    fps,
    duration: "12f",
    editions: {
      landscape: { size },
      portrait: { size: { width: 180, height: 320 } },
    },
    render({ width, height, time }) {
      const badge =
        time.frame === options.omitFrame
          ? null
          : Frame({
              id: "badge",
              x: 24 + (options.dx ?? 0),
              y: 30,
              width: 40,
              height: 32,
              fill: "#ffffff",
            });
      const neighbor = Frame({
        id: "neighbor",
        x: 108 + (time.frame === options.jumpFrame ? (options.jumpDx ?? 15) : 0),
        y: 30,
        width: 42,
        height: 32,
        fill: width === 180 && options.portraitColor ? options.portraitColor : "#334455",
      });
      return Frame({ width, height }, badge, neighbor);
    },
  });
}

const editRequest: CheckEditOptions = {
  frames: "all",
  target: { id: "badge" },
  expect: (op) => ({ ...op, bounds: { ...op.bounds, x: op.bounds.x + 8 } }),
};

describe("explainMismatch", () => {
  it("builds a 3-frame context strip around a mid-timeline collateral jump", () => {
    const before = planOutputs(makeScene());
    const after = planOutputs(makeScene({ dx: 8, jumpFrame: 5, jumpDx: 20 }));

    const report = checkEdit(before, after, editRequest);
    expect(report.status).toBe("fail");
    expect(report.firstMismatch).toBeDefined();

    const explanation = explainMismatch(before, after, report.firstMismatch!);
    expect(explanation.editionId).toBe("default");
    expect(explanation.mismatchFrame).toBe(5);
    expect(explanation.targetId).toBe("neighbor");
    expect(explanation.field).toBe("leaves.0.ops.1.bounds.x");
    expect(explanation.expected).toBe(108);
    expect(explanation.actual).toBe(128);

    // Union of before (x: 108..150) and after (x: 128..170) on mismatch frame 5
    expect(explanation.focusBounds).toEqual({ x: 108, y: 30, width: 62, height: 32 });

    expect(explanation.frames.map((f) => f.frame)).toEqual([4, 5, 6]);
    expect(explanation.frames[0]).toMatchObject({
      frame: 4,
      isMismatch: false,
      changed: false,
      beforeOp: { id: "neighbor", bounds: { x: 108, y: 30, width: 42, height: 32 } },
      afterOp: { id: "neighbor", bounds: { x: 108, y: 30, width: 42, height: 32 } },
    });
    expect(explanation.frames[1]).toMatchObject({
      frame: 5,
      isMismatch: true,
      changed: true,
      beforeOp: { id: "neighbor", bounds: { x: 108, y: 30, width: 42, height: 32 } },
      afterOp: { id: "neighbor", bounds: { x: 128, y: 30, width: 42, height: 32 } },
    });
    expect(explanation.frames[2]).toMatchObject({
      frame: 6,
      isMismatch: false,
      changed: false,
    });
  });

  it("clamps context window at timeline boundaries and captures stroke/fill snapshots", () => {
    const before = planOutputs(makeScene());
    const after = planOutputs(makeScene()); // missed expected dx: +8 on frame 0

    const report = checkEdit(before, after, editRequest);
    expect(report.status).toBe("fail");

    const explanation = explainMismatch(before, after, report.firstMismatch!, { before: 2, after: 2 });
    expect(explanation.mismatchFrame).toBe(0);
    expect(explanation.frames.map((f) => f.frame)).toEqual([0, 1, 2]);
    expect(explanation.frames[0]?.isMismatch).toBe(true);
    expect(explanation.frames[0]?.beforeOp?.fill).toEqual({ kind: "solid", color: "#ffffff" });

    // Vector op captures both fill and stroke snapshots
    const vecScene = (strokeColor: string) =>
      video({
        size,
        fps,
        duration: "4f",
        render: ({ width, height }) =>
          Frame(
            { width, height },
            Vector(
              { width, height, viewBox: { x: 0, y: 0, width, height } },
              vector.rect({
                id: "ring",
                x: 20,
                y: 20,
                width: 60,
                height: 40,
                fill: "#ffffff",
                stroke: strokeColor,
                strokeWidth: 2,
              }),
            ),
          ),
      });
    const vecBefore = planOutputs(vecScene("#112233"));
    const vecAfter = planOutputs(vecScene("#ff0000"));
    const vecReport = checkEdit(vecBefore, vecAfter, {
      frames: "all",
      target: { id: "ring" },
      expect: (op) => ({ ...op, bounds: { ...op.bounds, x: op.bounds.x + 1 } }),
    });
    const vecExplanation = explainMismatch(vecBefore, vecAfter, vecReport.firstMismatch!);
    expect(vecExplanation.frames[0]?.beforeOp?.stroke).toMatchObject({ color: "#112233", width: 2 });
    expect(vecExplanation.frames[0]?.afterOp?.stroke).toMatchObject({ color: "#ff0000", width: 2 });
  });

  it("selects the matching edition for multi-edition mismatches and handles omitted ops", () => {
    const selection = { editions: ["landscape", "portrait"] };
    const before = planOutputs(makeScene(), selection);
    const after = planOutputs(makeScene({ dx: 8, portraitColor: "#00ff00" }), selection);

    const report = checkEdit(before, after, editRequest);
    expect(report.status).toBe("fail");
    expect(report.firstMismatch?.editionId).toBe("portrait");

    const explanation = explainMismatch(before, after, report.firstMismatch!, { before: 0, after: 1 });
    expect(explanation.editionId).toBe("portrait");
    expect(explanation.frames.map((f) => f.frame)).toEqual([0, 1]);
    expect(explanation.frames[0]?.beforeOp?.fill).toEqual({ kind: "solid", color: "#334455" });
    expect(explanation.frames[0]?.afterOp?.fill).toEqual({ kind: "solid", color: "#00ff00" });
    expect(explanation.frames[0]?.changed).toBe(true);

    // Omitted op on frame 4: beforeOp present, afterOp undefined
    const omitBefore = planOutputs(makeScene());
    const omitAfter = planOutputs(makeScene({ dx: 8, omitFrame: 4 }));
    const omitReport = checkEdit(omitBefore, omitAfter, editRequest);
    const omitExplanation = explainMismatch(omitBefore, omitAfter, omitReport.firstMismatch!);
    expect(omitExplanation.mismatchFrame).toBe(4);
    expect(omitExplanation.frames[1]?.beforeOp?.id).toBe("badge");
    expect(omitExplanation.frames[1]?.afterOp).toBeUndefined();
    expect(omitExplanation.frames[1]?.changed).toBe(true);
    expect(omitExplanation.focusBounds).toEqual({ x: 24, y: 30, width: 40, height: 32 });
  });
});
