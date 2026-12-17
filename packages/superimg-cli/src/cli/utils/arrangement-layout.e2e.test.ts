import { expect, it } from "vitest";
import { Frame, Text } from "@foxworth/superimg";
import { lowerDisplayList } from "@superimg/core";
import { inspectArrangementLayout } from "./arrangement-layout.js";

const sizes = [[640, 360], [480, 480], [360, 640]] as const;

it.each(sizes)("measures native chip wrapping at %i×%i", (width, height) => {
  const size = { width, height };
  const tree = Frame(size,
    Text({ id: "chip-label-origin", size: 24, maxWidth: 70 }, "origin zero"),
    Text({ id: "chip-label-unit", size: 24, maxWidth: 250 }, "Time: seconds"),
    Text({ id: "regular-caption", size: 24, maxWidth: 70 }, "allowed wrapping"));
  const nodes = lowerDisplayList(tree, { ...size, strict: true }).ops.flatMap(op =>
    op.kind === "text" ? [{ id: op.id, bounds: op.bounds, textLineCount: op.lines.length }] : []);
  expect(nodes).toHaveLength(3);
  const findings = inspectArrangementLayout({ renderedLayout: [{ nodes }] }, 4);
  expect(findings).toEqual([expect.objectContaining({
    code: "CHIP_TEXT_WRAPPED", details: expect.objectContaining({ nodeId: "chip-label-origin", frame: 4, observedLines: 2 }),
  })]);
});

it("reports clipped labels, allows intentional clipping and distinguishes complex masks", () => {
  const size = { width: 320, height: 180 };
  const tree = Frame(size, Frame({ width: 60, height: 40, overflow: "hidden" },
    Frame({ width: 280, height: 40 }, Text({ id: "chip-label-clipped", size: 24 }, "Long chip label"))));
  const op = lowerDisplayList(tree, { ...size, strict: true }).ops.find(op => op.kind === "text");
  if (!op?.clips?.length) throw new Error("Missing native clip");
  const label = { id: op.id, text: op.lines[0]!.text, textBounds: op.bounds, textLineCount: op.lines.length, parentIndex: 0 };
  const ancestor = { id: "chip-frame", bounds: op.clips[0], clipping: { "overflow-x": "hidden" } };
  const results = (nodes: unknown[]) => inspectArrangementLayout({ renderedLayout: [{ nodes }] }, 5);
  expect(results([ancestor, label])).toContainEqual(expect.objectContaining({
    code: "CHIP_TEXT_CLIPPED", details: expect.objectContaining({ nodeId: op.id, ancestorId: ancestor.id, clippedX: true }),
  }));
  const ordinary = { ...label, id: "caption" };
  expect(results([ancestor, ordinary])).toContainEqual(expect.objectContaining({ code: "TEXT_CLIPPED" }));
  expect(results([ancestor, { ...ordinary, textClippingAllowed: true }])).toEqual([]);
  expect(results([{ ...ancestor, clipping: { "clip-path": "circle(10px)" } }, ordinary]))
    .toContainEqual(expect.objectContaining({ code: "TEXT_OVERFLOW_UNVERIFIED" }));
});

it.each(sizes)("detects sparse native diagrams at %i×%i and accepts the repaired envelope", (width, height) => {
  const size = { width, height };
  for (const [bottom, expected] of [[.20, true], [.45, true], [.70, false]] as const) {
    const tree = Frame(size,
      Frame({ y: height * .05, width, height: 30 }, Text({ id: "chip-label-unit", size: 16 }, "Time")),
      Frame({ id: "plot-a", x: 20, y: height * .1, width: 100, height: height * .05, fill: "#333" }),
      Frame({ id: "plot-b", x: 20, y: height * bottom, width: 100, height: height * .05, fill: "#333" }));
    const nodes = lowerDisplayList(tree, { ...size, strict: true }).ops;
    const findings = inspectArrangementLayout({ renderedLayout: [{ ...size, nodes }] }, 7);
    expect(findings.some(finding => finding.code === "SPARSE_ARRANGEMENT")).toBe(expected);
  }
});
