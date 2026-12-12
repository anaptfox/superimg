import { expect, it } from "vitest";
import { DISPLAY_LIST_KIND, type DisplayListFrame, displayListToSvg, validateDisplayListFrame } from "./display-list.js";

const frame: DisplayListFrame = {
  kind: DISPLAY_LIST_KIND, schemaVersion: 1, width: 80, height: 60,
  ops: [{
    kind: "path", id: "shape", opacity: 1, bounds: { x: 0, y: 0, width: 80, height: 60 },
    clips: [{ x: 2, y: 2, width: 40, height: 45 }], d: "M 0 0 H 40 V 20 Z",
    fill: { kind: "solid", color: "red" },
  }], issues: [], anchors: [],
};
it("projects portable geometry with clips", () => {
  expect(validateDisplayListFrame(frame)).toEqual([]);
  const svg = displayListToSvg(frame);
  expect(svg).toContain('clip-path="url(#');
  expect(svg).toContain('d="M 0 0 H 40 V 20 Z"');
});
it("rejects malformed geometry and duplicate IDs before projection", () => {
  const broken = { ...frame, ops: [...frame.ops, { ...frame.ops[0]!, opacity: NaN }] };
  expect(validateDisplayListFrame(broken).map(issue => issue.code)).toEqual(["DL_DUPLICATE_OP_ID", "DL_INVALID_OPACITY"]);
  expect(() => displayListToSvg(broken)).toThrow(/Duplicate/);
});
it("preserves normalized path trims and warns when video needs a placeholder", () => {
  const path = frame.ops[0]!;
  if (path.kind !== "path") throw new Error("Missing path");
  const svg = displayListToSvg({ ...frame, ops: [{
    ...path, trimStart: 0.2, trimEnd: 0.6, stroke: { color: "white", width: 2 },
  }] });
  expect(svg).toContain('pathLength="1"');
  expect(svg).toContain('stroke-dasharray="0.4 2"');
  expect(svg).toContain('stroke-dashoffset="-0.2"');
  const issues = validateDisplayListFrame({ ...frame, ops: [{
    ...path, kind: "video", asset: "clip.mp4", fit: "contain",
  }] });
  expect(issues).toMatchObject([{ severity: "warning", code: "DL_SVG_APPROXIMATION" }]);
});
