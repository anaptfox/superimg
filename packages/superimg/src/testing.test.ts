import { diffTrajectories, inspectTrajectories } from "@superimg/core/runtime";
import { describe, expect, it, vi } from "vitest";
import { video, Frame } from "./index.js";
import { expectMedia, mountTrajectoryReview } from "./testing.js";

const size = { width: 400, height: 200 };
const scene = (x: number) => video({
  size, duration: 2, fps: 30,
  render: () => Frame(size,
    Frame({ x, y: 5, width: 100, height: 40, entity: "a", sourceRef: "title.ts#L12" }),
    Frame({ x: 310, y: 5, width: 80, height: 40, entity: "b" })),
});
const result = diffTrajectories(scene(100), scene(320), { times: [0] });

describe("semantic assertions", () => {
  it("chains movement and position and diagnoses new defects with source", () => {
    const check = expectMedia(result).toHaveMoved("a").toHavePreservedPosition("b");
    expect(() => check.toHavePreservedPosition("a")).toThrow(/moved.*title.ts/);
    expect(() => check.toHaveNoNewOverlaps()).toThrow(/overlaps.*title.ts/);
    expect(() => check.toHaveNoNewClipping()).toThrow(/clipped.*title.ts/);
    expect(() => check.toHavePreservedPosition("typo")).toThrow(/No paired visible/);
    expect(() => check.toHaveMoved("b")).toThrow(/Expected "b"/);
    expectMedia(diffTrajectories(scene(0), scene(0))).toHaveNoNewOverlaps().toHaveNoNewClipping();
  });
  it("refuses partial observations even when the requested motion is present", () => {
    const after = inspectTrajectories(scene(320), { times: [0] });
    const report = diffTrajectories(scene(100), after, { times: [0, 1] });
    expect(() => expectMedia(report).toHaveMoved("a")).toThrow(/Incomplete.*unobserved/);
  });
});

describe("review next to a pair of host players", () => {
  it("seeks the exact pair, highlights both entities, and leaves source navigation to the host", async () => {
    const el = () => document.createElement("div");
    const host = el(), before = el(), after = el();
    const opening = vi.fn();
    const signals: AbortSignal[] = [];
    const seek = vi.fn((_: unknown, signal: AbortSignal) => { signals.push(signal); });
    const dispose = mountTrajectoryReview(host, result, {
      seek, overlays: { before, after }, openSource: opening,
    });
    const click = (text: string) => Array.from(host.querySelectorAll("button"))
      .find(button => button.textContent?.includes(text))!.click();
    click("moved");
    click("overlaps");
    await Promise.resolve();
    expect(signals[0]?.aborted).toBe(true);
    expect(seek).toHaveBeenLastCalledWith({ before: 0, after: 0 }, signals[1]);
    expect(before.children).toHaveLength(2);
    expect(after.children).toHaveLength(2);
    expect((before.firstChild as HTMLElement).style.left).toBe("25%");
    expect((after.firstChild as HTMLElement).style.left).toBe("80%");
    expect(opening).not.toHaveBeenCalled();
    click("title.ts");
    expect(opening).toHaveBeenCalledWith(expect.objectContaining({ entity: "a" }));
    click("moved");
    dispose();
    await Promise.resolve();
    expect(signals[2]?.aborted).toBe(true);
    for (const node of [host, before, after]) expect(node.children).toHaveLength(0);
  });
});
