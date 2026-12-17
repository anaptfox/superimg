import { describe, expect, it } from "vitest";
import { video } from "@superimg/types";
import { Frame } from "@superimg/stdlib/tree";
import { Pixels } from "@superimg/stdlib/pixel";
import { sequence } from "../composition/sequence.js";
import { time } from "../composition/time.js";
import { inspectPixelFrame, type PixelInspection } from "../critique/pixel-review.js";
import { planOutputs } from "./outputs.js";
import { checkPixelLocality, revise, type ReviseOptions } from "./revise.js";

const size = { width: 320, height: 180 };
const fps = 12;

const baseEdit: ReviseOptions = {
  target: { id: "badge" },
  expect: (op) => ({ ...op, bounds: { ...op.bounds, x: op.bounds.x + 8 } }),
};

function makeScene(
  options: {
    dx?: number;
    jump?: number;
    fail?: number;
    color?: string;
    portrait?: string;
    duration?: `${number}f`;
    background?: string;
  } = {},
) {
  return video({
    size,
    fps,
    duration: options.duration ?? "8f",
    ...(options.background ? { background: options.background } : {}),
    editions: {
      landscape: { size },
      portrait: { size: { width: 180, height: 320 } },
    },
    render({ width, height, time: clock }) {
      if (clock.frame === options.fail) {
        throw new Error("fixture render unavailable");
      }
      const badge = Frame({
        id: "badge",
        entity: "info",
        x: 24 + (options.dx ?? 0),
        y: 30,
        width: 40,
        height: 32,
        fill: "#ffffff",
      });
      const neighbor = Frame({
        id: "neighbor",
        entity: "info",
        x: 108 + (clock.frame === options.jump ? 15 : 0),
        y: 30,
        width: 42,
        height: 32,
        fill: (width === 180 ? options.portrait : undefined) ?? options.color ?? "#334455",
      });
      return Frame({ width, height }, badge, neighbor);
    },
  });
}

describe("revise", () => {
  const baseline = planOutputs(makeScene());

  it("passes on an exact target edit and reports rendition summaries and scope metadata", () => {
    const after = planOutputs(makeScene({ dx: 8 }));
    const report = revise(baseline, after, baseEdit);

    expect(report).toEqual({
      status: "pass",
      observed: 8,
      planned: 8,
      expectedChanges: 8,
      renditions: [{ editionId: "default", observed: 8, planned: 8 }],
      evidence: "ordered-display-list-v1",
      decodedPixels: "unobserved",
    });
    expect(report.gap).toBeUndefined();
    expect(report.mismatch).toBeUndefined();
  });

  it("supports half-open { from, until } frame ranges", () => {
    const after = planOutputs(makeScene({ dx: 8, jump: 5 }));

    const beforeJump = revise(baseline, after, {
      ...baseEdit,
      frames: { from: 1, until: 5 },
    });
    expect(beforeJump).toMatchObject({
      status: "pass",
      observed: 4,
      planned: 4,
      expectedChanges: 4,
    });

    const acrossJump = revise(baseline, after, {
      ...baseEdit,
      frames: { from: 4, until: 6 },
    });
    expect(acrossJump).toMatchObject({
      status: "fail",
      mismatch: {
        kind: "collateral",
        frame: 5,
        id: "neighbor",
      },
    });
  });

  it("classifies target, collateral, and scope mismatches distinctly", () => {
    const unchanged = revise(baseline, baseline, baseEdit);
    expect(unchanged).toMatchObject({
      status: "fail",
      mismatch: {
        kind: "target",
        frame: 0,
        id: "badge",
        field: "leaves.0.ops.0.bounds.x",
        expected: 32,
        actual: 24,
      },
    });

    const collateral = revise(baseline, planOutputs(makeScene({ dx: 8, color: "#000000" })), baseEdit);
    expect(collateral).toMatchObject({
      status: "fail",
      mismatch: {
        kind: "collateral",
        frame: 0,
        id: "neighbor",
      },
    });

    const scopeChange = revise(
      baseline,
      planOutputs(makeScene({ dx: 8, background: "#112233" })),
      baseEdit,
    );
    expect(scopeChange).toMatchObject({
      status: "fail",
      mismatch: {
        kind: "scope",
      },
    });
    expect(scopeChange.mismatch?.id).toBeUndefined();
  });

  it("classifies a different occurrence of the same id as collateral when occurrence is specified", () => {
    const orig = makeScene({ duration: "4f" });
    const rev = makeScene({ duration: "4f", dx: 8 });
    const makePair = (left: typeof orig, right: typeof orig) =>
      planOutputs(
        time(
          sequence([
            { id: "left", content: left },
            { id: "right", content: right },
          ]),
          { size, fps },
        ),
      );

    const beforePair = makePair(orig, orig);
    const bothEdited = makePair(rev, rev);
    const report = revise(beforePair, bothEdited, {
      ...baseEdit,
      target: { id: "badge", occurrence: "right" },
    });

    expect(report).toMatchObject({
      status: "fail",
      mismatch: {
        kind: "collateral",
        id: "badge",
        occurrence: "left",
      },
    });
  });

  it("keeps gap distinct from mismatch so a missing observation never buries a failure", () => {
    const after = planOutputs(makeScene({ dx: 8, fail: 0, jump: 5 }));
    const report = revise(baseline, after, baseEdit);

    expect(report).toMatchObject({
      status: "incomplete",
      planned: 8,
      observed: 7,
      gap: {
        code: "render",
        frame: 0,
        side: "after",
        reason: "fixture render unavailable",
      },
      mismatch: {
        kind: "collateral",
        frame: 5,
        id: "neighbor",
      },
    });
  });

  it("reports per-edition rendition summaries across multi-edition plans", () => {
    const selection = { editions: ["root", "landscape", "portrait"] };
    const beforeMulti = planOutputs(makeScene(), selection);
    const afterMulti = planOutputs(makeScene({ dx: 8, portrait: "#00ff00" }), selection);
    const report = revise(beforeMulti, afterMulti, baseEdit);

    expect(report.status).toBe("fail");
    expect(report.planned).toBe(24);
    expect(report.observed).toBe(24);
    expect(report.renditions).toHaveLength(3);
    expect(report.renditions.map((r) => r.editionId).sort()).toEqual([
      "default",
      "landscape",
      "portrait",
    ]);
    expect(report.mismatch).toMatchObject({
      kind: "collateral",
      editionId: "portrait",
      id: "neighbor",
    });
  });
});

function makePixelInspection(): PixelInspection {
  const palette = ["#000000ff", "#112233ff", "#ffee44ff"];
  const media = video({
    size: { width: 32, height: 32 },
    fps: 12,
    duration: "2f",
    render(ctx) {
      return Frame(
        { width: 32, height: 32 },
        Pixels(ctx, {
          id: "scene",
          width: 8,
          height: 8,
          scale: 4,
          palette,
          render({ draw }) {
            draw.rect(0, 0, 8, 8, 0);
            // Slot 1 is shared between whale.eye (1x1) and boat.hull (2x1)
            draw.pixel(2, 2, 1, { id: "whale.eye" });
            draw.rect(5, 5, 2, 1, 1);
            draw.region("boat.hull", 5, 5, 2, 1);
            // Slot 2 is unshared (only lantern)
            draw.pixel(6, 1, 2, { id: "boat.lantern" });
          },
        }),
      );
    },
  });

  return inspectPixelFrame(
    { template: media, width: 32, height: 32, fps: 12, totalFrames: 2 },
    "scene",
    0,
  );
}

describe("checkPixelLocality", () => {
  const magenta = [255, 15, 195, 255] as const;

  it("allocates a new palette slot for scope 'cell' when the slot is shared and passes with zero collateral", () => {
    const snapshot = makePixelInspection();
    const report = checkPixelLocality(snapshot, {
      targetId: "whale.eye",
      rgba: magenta,
      scope: "cell",
    });

    expect(report.status).toBe("pass");
    expect(report.evidence).toBe("authored-rgba8");
    expect(report.slot).toBe(3); // palette originally had 3 slots (0, 1, 2)
    expect(report.changed).toBe(1);
    expect(report.collateral).toBe(0);
    expect(report.affectedRegions).toEqual(["whale.eye"]);
    expect(report.firstMismatch).toBeUndefined();
    expect(report.proposedFrame).toBeDefined();
    expect(report.proposedFrame!.palette.length).toBe(16);
    expect(report.proposedFrame!.data[2 + 2 * 8]).toBe(3);
    expect(report.proposedFrame!.data[5 + 5 * 8]).toBe(1);
  });

  it("reuses the existing slot for scope 'cell' when the slot is unshared", () => {
    const snapshot = makePixelInspection();
    const report = checkPixelLocality(snapshot, {
      targetId: "boat.lantern",
      rgba: magenta,
      scope: "cell",
    });

    expect(report.status).toBe("pass");
    expect(report.slot).toBe(2);
    expect(report.changed).toBe(1);
    expect(report.collateral).toBe(0);
    expect(report.affectedRegions).toEqual(["boat.lantern"]);
    expect(report.proposedFrame!.palette.length).toBe(12);
  });

  it("fails and reports collateral cells and regions for scope 'shared' on a shared slot", () => {
    const snapshot = makePixelInspection();
    const report = checkPixelLocality(snapshot, {
      targetId: "whale.eye",
      rgba: magenta,
      scope: "shared",
    });

    expect(report.status).toBe("fail");
    expect(report.slot).toBe(1);
    expect(report.changed).toBe(3); // whale.eye + 2 cells of boat.hull
    expect(report.collateral).toBe(2);
    expect(report.affectedRegions).toEqual(["whale.eye", "boat.hull"]);
    expect(report.firstMismatch).toEqual({
      x: 5,
      y: 5,
      regions: ["boat.hull"],
      expected: [0x11, 0x22, 0x33, 0xff],
      actual: [255, 15, 195, 255],
    });
  });

  it("returns incomplete when palette is full (256 slots) and scope 'cell' needs a new slot", () => {
    const snapshot = makePixelInspection();
    const fullPalette = new Uint8Array(1024);
    fullPalette.set(snapshot.palette);
    const exhausted: PixelInspection = { ...snapshot, palette: fullPalette };

    const report = checkPixelLocality(exhausted, {
      targetId: "whale.eye",
      rgba: magenta,
      scope: "cell",
    });

    expect(report.status).toBe("incomplete");
    expect(report.reason).toContain("256");
    expect(report.proposedFrame).toBeUndefined();
  });

  it("returns incomplete when targetId is missing, ambiguous, or non-1x1", () => {
    const snapshot = makePixelInspection();

    expect(
      checkPixelLocality(snapshot, { targetId: "missing", rgba: magenta, scope: "cell" }),
    ).toMatchObject({ status: "incomplete" });

    expect(
      checkPixelLocality(snapshot, { targetId: "boat.hull", rgba: magenta, scope: "cell" }),
    ).toMatchObject({ status: "incomplete" });

    const ambiguous: PixelInspection = {
      ...snapshot,
      regions: [...snapshot.regions, { id: "whale.eye", x: 3, y: 3, width: 1, height: 1 }],
    };
    expect(
      checkPixelLocality(ambiguous, { targetId: "whale.eye", rgba: magenta, scope: "cell" }),
    ).toMatchObject({ status: "incomplete" });
  });

  it("fails when the target cell already has the requested RGBA (no-op edit)", () => {
    const snapshot = makePixelInspection();
    const report = checkPixelLocality(snapshot, {
      targetId: "whale.eye",
      rgba: [0x11, 0x22, 0x33, 0xff],
      scope: "cell",
    });

    expect(report.status).toBe("fail");
    expect(report.changed).toBe(0);
    expect(report.collateral).toBe(0);
  });
});
