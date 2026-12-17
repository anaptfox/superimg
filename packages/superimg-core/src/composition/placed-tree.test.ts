import { describe, expect, it } from "vitest";
import { image, video } from "@superimg/types";
import {
  Frame, Html, checkNativePortability, lowerDisplayList, lower,
  type DisplayOp,
} from "@superimg/stdlib/tree";
import { createRenderContext } from "../rendering/create-render-context.js";
import { sequence } from "./sequence.js";
import { together } from "./together.js";
import { time } from "./time.js";

// DisplayList operations keep their local box and matrix separately.
function painted(op: DisplayOp) {
  const { x, y, width, height } = op.bounds;
  const { a, d, e, f } = op.matrix ?? { a: 1, d: 1, e: 0, f: 0 };
  return [x * a + e, y * d + f, width * a, height * d].map(n => Math.round(n * 100) / 100);
}

const size = { width: 400, height: 200 };
const clip = image({
  size,
  render: () => Frame({ ...size, id: "card", fill: "#012345", entity: "hero", sourceRef: "clip" }),
});

describe("typed composition placement", () => {
  it("preserves the authored image, centered fit, destination clip and provenance", () => {
    const program = sequence([
      { id: "contain", content: clip, hold: "1f", fit: "contain" },
      { id: "cover", content: clip, hold: "1f", fit: "cover" },
    ]);
    const film = time(program, { size: { width: 800, height: 800 }, fps: 25 });
    const render = (i: number) => film.render(createRenderContext(i, 25, 2, 800, 800));
    for (const [i, expected] of [[0, [0, 200, 800, 400]], [1, [-400, 0, 1600, 800]]] as const) {
      const tree = render(i);
      expect(checkNativePortability(tree).portable).toBe(true);
      const op = lowerDisplayList(tree, { strict: true }).ops[0]!;
      expect(op).toMatchObject({ entity: "hero", sourceRef: "clip" });
      expect(painted(op)).toEqual(expected);
      expect(op.clips).toContainEqual({ x: 0, y: 0, width: 800, height: 800 });
      expect(lower(tree)).toContain(`transform:scale(${i === 0 ? 2 : 4})`);
    }
    expect(time(program, { size: { width: 800, height: 800 }, fps: 25, inspection: true })
      .render(createRenderContext(0, 25, 2, 800, 800)).type).toBe("Html");
  });

  it("scales nested clip rectangles, reflows local content, and preserves layer order", () => {
    const inset = image({
      size,
      render: ctx => Frame({ width: ctx.width, height: ctx.height, fill: "#ffcc88", id: "inset" }),
    });
    const group = together([
      { id: "base", content: clip, hold: "1f", rect: { x: 0, y: 0, ...size }, fit: "contain" },
      { id: "inset", content: inset, hold: "1f", rect: { x: 25, y: 30, width: 110, height: 60 }, fit: "reflow" },
    ], { size, end: "hold" });
    const program = together([
      { id: "panel", content: group, rect: { x: 100, y: 50, width: 800, height: 600 }, fit: "contain" },
    ], { end: "hold" });
    const film = time(program, { size: { width: 1000, height: 700 }, fps: 25 });
    const tree = film.render(createRenderContext(0, 25, 1, 500, 500));
    const list = lowerDisplayList(tree, { strict: true });
    expect(list.ops.map(op => op.id)).toEqual(["card", "inset"]);
    expect(list.ops.map(painted)).toEqual([[50, 150, 400, 200], [75, 180, 110, 60]]);
    expect(list.ops[1]!.clips).toContainEqual({ x: 75, y: 180, width: 110, height: 60 });
  });

  it("keeps eased enter and exit fades on the typed child clock", () => {
    const film = time(sequence([{
      id: "faded", content: clip, hold: "8f",
      enter: { type: "fade", duration: "2f", easing: "easeOutCubic" },
      exit: { type: "fade", duration: "2f", easing: "easeOutCubic" },
    }]), { size, fps: 25 });
    for (const i of [1, 7]) {
      const tree = film.render(createRenderContext(i, 25, 8, 400, 200));
      expect(lowerDisplayList(tree, { strict: true }).ops[0]?.opacity).toBeCloseTo(0.875);
    }
  });

  it("retains browser-only document and transition wrappers", () => {
    const doc = image({ size, render: () => Html({ html: "<p>browser</p>" }) });
    const child = video({ size, fps: 25, duration: "3f", render: () => Frame({ ...size, fill: "red" }) });
    const film = time(sequence([
      { id: "web", content: doc, hold: "1f", fit: "contain" },
      { id: "video", content: child, enter: { type: "slide-left", duration: "1f" }, fit: "cover" },
    ]), { size, fps: 25 });
    const render = (i: number) => film.render(createRenderContext(i, 25, 4, 400, 200));
    expect(render(0).type).toBe("Html");
    expect(render(1).type).toBe("Html");
    expect(render(2).type).toBe("Frame");
  });
});
