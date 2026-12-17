import { expect, it } from "vitest";
import { Frame, Text, image, svg } from "@foxworth/superimg";
import { init, render } from "@foxworth/superimg/runtime";
import { lowerDisplayList } from "@superimg/core";
import { inspectArrangementContrast } from "./arrangement-contrast.js";

it("measures native text contrast against the same frame with the label hidden", async () => {
  const runtime = await init({ renderer: "native" });
  const size = { width: 320, height: 180 };
  try {
    for (const [id, level, fontSize, expected] of [
      ["chip-label-origin", 238, 28, "LOW_CONTRAST_TEXT"],
      ["chip-label-origin", 17, 28, "TEXT_CONTRAST_MEASURED"],
      ["contrast-size", 135, 16, "LOW_CONTRAST_TEXT"],
      ["contrast-size", 135, 28, "LOW_CONTRAST_TEXT"],
      ["svg-label", 17, 28, "TEXT_CONTRAST_MEASURED"],
    ] as const) {
      const color = `rgb(${level}, ${level}, ${level})`;
      const vector = id === "svg-label";
      const tree = (visible: boolean) => Frame({ ...size, fill: "#ffffff" },
        Frame({ x: 12, y: 14, width: 280, height: 90 },
          Text({ id, size: fontSize, color, opacity: visible ? 1 : 0 }, "Contrast")));
      const label = lowerDisplayList(tree(true), { ...size, strict: true }).ops.find(op => op.id === id);
      if (label?.kind !== "text") throw new Error("Missing native contrast label");
      const capture = async (visible: boolean) => {
        const config = { size, render: () => tree(visible) };
        const result = await render(vector ? svg(config) : image(config), { runtime, as: "png" });
        return result.bytes();
      };
      const visible = await capture(true);
      const background = await capture(false);
      const node = {
        id, bounds: label.bounds, text: label.lines.map(line => line.text).join(" "), textLineCount: label.lines.length,
        tag: vector ? "text" : "span",
        typography: vector ? { fill: color, "fill-opacity": "1", stroke: "none" } : { color },
      };
      const result = await inspectArrangementContrast({
        ...size, frame: 0, published: visible, visible, background, metadata: { renderedLayout: [{ nodes: [node] }] },
      });
      expect(result.findings).toContainEqual(expect.objectContaining({
        code: expected, details: expect.objectContaining({ nodeId: id, evidence: "matched-rendered-pixels", minimum: 4.5 }),
      }));
    }
  } finally { await runtime.dispose(); }
}, 30000);
