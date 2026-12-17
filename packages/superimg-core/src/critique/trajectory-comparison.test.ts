import { describe, expect, it } from "vitest";
import { video } from "@superimg/types";
import { Frame, Fill, Text } from "@superimg/stdlib/tree";
import { sequence } from "../composition/sequence.js";
import { together } from "../composition/together.js";
import { diffTrajectories, inspectTrajectories } from "./craft-review.js";

const size = { width: 400, height: 200 };
const badge = (x: number, id?: string, entity = "badge") =>
  Frame({ entity, ...(id ? { id } : {}), x, y: 20, width: 80, height: 50 }, Fill({ color: "#f00" }));
const scene = (dx = 0, fps = 30) => video({
  size, duration: "2s", fps, sample: { dx },
  editions: { half: { size: { width: 200, height: 100 } } },
  render: ({ data, timeline }) => Frame(size, badge(timeline.seconds >= .9 ? data.dx : 0)),
});

describe("evidence-aware trajectories", () => {
  it("describes the actual scope even when paint changes between identical geometry samples", () => {
    const card = (color: string) => video({ size, duration: 1, fps: 30,
      render: () => Frame(size, Frame({ entity: "card", width: 20, height: 20 }, Fill({ color }))),
    });
    const diff = diffTrajectories(card("#f00"), card("#0f0"), {
      times: [0], moveThresholdPx: 0, opacityThreshold: 0.2, overlapAreaThreshold: 4,
    });
    expect(diff).toMatchObject({
      status: "unchanged-at-samples", matched: [{ before: 0, after: 0 }],
      scope: { fields: ["bounds", "opacity", "text", "overlap", "clipping"],
        moveThresholdPx: 0, opacityThreshold: 0.2, overlapAreaThreshold: 4, normalizeCanvas: false },
    });
    const missing = diffTrajectories(card("#000"), card("#000"), { times: [2] });
    expect(missing.before.gaps).toEqual([{ seconds: 2, reason: "out-of-range" }]);
    expect(missing.scope).toMatchObject({ moveThresholdPx: 2, opacityThreshold: .1, overlapAreaThreshold: 36 });
  });
  it("assigns anonymous title text to its closest named frame even at fixed width", () => {
    const slide = (text: string) => video({
      size, duration: 2, fps: 30,
      render: () => Frame(size, Frame({ entity: "card", width: 200, height: 80 },
        Frame({ entity: "title", width: 100, height: 50 }, Text({}, text)))),
    });
    expect(diffTrajectories(slide("ABC"), slide("DEF"), { times: [0] }).changes).toMatchObject([
      { entity: "title", kind: "text-changed", beforeText: "ABC", afterText: "DEF" },
    ]);
  });
  it("never promotes unequal schedules to equality, even when missing the last movement", () => {
    const left = inspectTrajectories(scene(), { times: [0, 1] });
    const right = inspectTrajectories(scene(40), { times: [0] });
    expect(diffTrajectories(left, right)).toMatchObject({
      status: "incomplete", changes: [],
      missing: [{ reason: "unobserved", side: "after", seconds: 1 }],
    });
    expect(diffTrajectories(left, right, { times: [0] }).status).toBe("unchanged-at-samples");
    expect(diffTrajectories(right, right, { times: [0, 1] }).status).toBe("incomplete");
  });
  it("retains observed edits through a failed sample and supports independent patches", () => {
    const faulty = video({
      size, duration: 2, fps: 30, sample: { x: 0 },
      render: ({ timeline, data }) => {
        if (timeline.frame === 15) throw new Error("unavailable");
        return Frame(size, badge(data.x));
      },
    });
    const result = diffTrajectories(faulty, faulty, {
      before: { data: { x: 3 }, revision: "r1" }, after: { data: { x: 24 }, revision: "r2" },
      times: [0, .5, 1],
    });
    expect(result.before.revision).toBe("r1");
    expect(result.after.revision).toBe("r2");
    expect(result.status).toBe("incomplete");
    expect(result.missing).toHaveLength(2);
    expect(result.before.gaps).toEqual([{ seconds: .5, reason: "render", message: "unavailable" }]);
    expect(result.changes.map(c => [c.dx, c.atSeconds])).toEqual([[21, 0], [21, 1]]);
    if (false) {
      // @ts-expect-error data must match the selected definition
      diffTrajectories(faulty, faulty, { after: { data: { x: "wrong" } } });
    }
  });
  it("does not compare different clocks accidentally and supports explicit retiming", () => {
    expect(diffTrajectories(scene(), scene(0, 24), { times: [0, 1] }).status).toBe("unchanged-at-samples");
    expect(diffTrajectories(scene(), scene(0, 24), { times: [.1] }).missing[0]?.reason).toBe("clock");
    const shift = diffTrajectories(scene(40), scene(40), { timePairs: [{ before: 0, after: 1 }] });
    expect(shift.changes[0]).toMatchObject({ kind: "moved", beforeSeconds: 0, afterSeconds: 1, dx: 40 });
    expect(diffTrajectories(scene(), scene(), { times: [9] }).status).toBe("incomplete");
    expect(diffTrajectories(scene(), scene(), { times: [] }).status).toBe("incomplete");
  });
  it("compares like canvases by default, allowing explicit normalization", () => {
    const opts = { after: { edition: "half" }, times: [0] };
    expect(diffTrajectories(scene(), scene(), opts).missing).toEqual([{ reason: "canvas" }]);
    const normalized = diffTrajectories(scene(), scene(), { ...opts, normalizeCanvas: true });
    expect(normalized.status).toBe("changed");
    expect(normalized.after.edition).toBe("half");
    expect(normalized.changes.some(c => c.kind === "resized")).toBe(true);
    expect(() => inspectTrajectories(scene(), { edition: "missing" })).toThrow(/edition/);
  });
  it("compares sparse entities and overlaps by time, including disappearance on an observed frame", () => {
    const sparse = (late: boolean) => video({
      size, duration: 2, fps: 30,
      render: ({ timeline }) => Frame(size,
        badge(100, "label", "caption"),
        (late ? timeline.frame > 0 : timeline.frame === 0) && badge(100)),
    });
    const edit = diffTrajectories(sparse(false), sparse(true), { times: [0, 1] });
    expect(edit.status).toBe("changed");
    expect(edit.changes.map(c => [c.kind, c.atSeconds])).toEqual([
      ["removed", 0], ["added", 1], ["new-overlap", 1],
    ]);
    expect(edit.changes[2]?.otherAfterSample).toBeDefined();
  });
  it("refuses ambiguous repeated names and disambiguates authored ids across reordering", () => {
    const pair = (x: number, named = true) => video({
      size, duration: 1, fps: 30, render: () => {
        const left = badge(x, named ? "left" : undefined);
        const right = badge(220, named ? "right" : undefined);
        return x ? Frame(size, right, left) : Frame(size, left, right);
      },
    });
    expect(diffTrajectories(pair(0, false), pair(1, false)).status).toBe("incomplete");
    const result = diffTrajectories(pair(0), pair(20), { times: [0] });
    expect(result.changes).toHaveLength(1);
    expect(result.changes[0]).toMatchObject({ kind: "moved", dx: 20, afterSample: { id: "left" } });
  });
  it("compares repeated program leaves in their own placed occurrence", () => {
    const group = (dx: number) => together([
      { id: "left", content: scene(), fit: "contain", rect: { x: 0, y: 0, width: 200, height: 200 } },
      { id: "right", content: scene(dx), fit: "contain", rect: { x: 200, y: 0, width: 200, height: 200 } },
    ], { end: "hold", size });
    const result = diffTrajectories(group(0), group(40), { times: [0, 1] });
    expect(result.status).toBe("changed");
    expect(result.changes).toHaveLength(1);
    expect(result.changes[0]).toMatchObject({ kind: "moved", dx: 20, partId: "right", afterSample: { bounds: { x: 220 } } });
    const cut = (id: string) => sequence([{ id: "first", content: scene() }, { id, content: scene() }]);
    const changed = diffTrajectories(cut("second"), cut("third"), { times: [0, 2] });
    expect(changed.changes.map(c => [c.kind, c.partId])).toEqual([["removed", "second"], ["added", "third"]]);
  });
});
