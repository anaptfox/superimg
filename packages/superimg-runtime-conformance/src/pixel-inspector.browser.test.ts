import { expect, it } from "vitest";
import { createPixelInspector } from "@foxworth/superimg/pixel";

it("maps CSS-scaled picks, redraws palette edits and releases its handlers", () => {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "width:200px;height:100px";
  document.body.appendChild(canvas);
  const inspector = createPixelInspector({
    width: 2,
    height: 1,
    data: new Uint8Array([1, 0]),
    palette: ["#123456", "#ffff00"],
    regions: [{ id: "eye", x: 0, y: 0, width: 1, height: 1 }],
  });
  const picks: string[][] = [];
  const view = inspector.mount(canvas, (cell) => picks.push(cell.regions));
  const { left, top } = canvas.getBoundingClientRect();
  const click = () =>
    canvas.dispatchEvent(
      new MouseEvent("click", { clientX: left + 49, clientY: top + 10 }),
    );
  const read = () =>
    Array.from(canvas.getContext("2d")!.getImageData(0, 0, 2, 1).data);
  try {
    click();
    expect(picks).toEqual([["eye"]]);
    inspector.recolor(1, "#ff0000");
    expect(read()).toEqual([255, 0, 0, 255, 18, 52, 86, 255]);
    view.isolate(1);
    expect(read()).toEqual([255, 0, 0, 255, 2, 6, 10, 255]);
    view.isolate();
    inspector.reset();
    expect(read()[1]).toBe(255);
  } finally {
    view.dispose();
    canvas.remove();
  }
  click();
  inspector.recolor(1, "#00f");
  expect(picks).toHaveLength(1);
  expect(read()[1]).toBe(255);
});
