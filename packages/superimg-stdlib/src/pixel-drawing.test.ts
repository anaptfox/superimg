import { describe, expect, it } from "vitest";
import { Raster, lowerDisplayList } from "./tree/index.js";
import { diff, paletteBytes, pixels, sprite } from "./pixel-drawing.js";

const ink = ["#000", "#fff"];
const checker = sprite({ rows: ["X.", ".X"], palette: { ".": "transparent", X: "#fff" } });

describe("indexed pixel authoring", () => {
  it("round trips straight RGBA and passes the owned snapshot to the existing Raster", () => {
    const board = pixels(3, 2);
    board.pixel(2, 0, "rgba(255,0,0,0.5)");
    board.line(0, 1, 2, 1, "#f00");
    board.pixel(1, 0, "hsl(0, 100%, 50%)");
    const frame = board.snapshot();
    expect([...frame.data]).toEqual([0, 2, 1, 2, 2, 2]);
    expect([...paletteBytes(frame.palette)]).toEqual([0, 0, 0, 0, 255, 0, 0, 128, 255, 0, 0, 255]);
    const dl = lowerDisplayList(Raster({ ...frame, cell: 5 }));
    expect(dl.issues).toEqual([]);
    expect(dl.ops).toMatchObject([{ kind: "image", pixelArt: true, bounds: { width: 15, height: 10 } }]);
  });

  it("preserves all 256 alpha values", () => {
    const bytes = Array.from({ length: 256 }, (_, i) => i);
    const rgba = paletteBytes(bytes.map(i => "#123456" + i.toString(16).padStart(2, "0")));
    expect([...rgba.filter((_, i) => i % 4 === 3)]).toEqual(bytes);
  });

  it("owns input and output data and compares colors independently of palette numbering", () => {
    const initial = [...ink];
    const board = pixels(4, 3, initial);
    initial[0] = "#aaa";
    board.rect(1, 1, 2, 1, 1);
    const before = board.snapshot();
    expect(before.palette).toEqual(["#000000", "#ffffff"]);
    board.remap(1, "#00f");
    const after = board.snapshot();
    expect(after.data).toEqual(before.data);
    expect(diff(before, after)).toEqual({ changed: 2, bounds: { x: 1, y: 1, width: 2, height: 1 } });
    after.data.fill(1);
    after.palette[0] = "#f00";
    expect(board.snapshot().data).toEqual(before.data);
    expect(board.snapshot().palette[0]).toBe("#000000");
    board.palette(ink);
    const reversed = { ...before, data: before.data.map(v => 1 - v), palette: [...ink].reverse() };
    expect(diff(board.snapshot(), reversed)).toEqual({ changed: 0, bounds: null });
    expect(() => board.palette(["#fff"])).toThrow(/missing a used index/);
    expect(board.snapshot()).toEqual(before);
  });

  it("stamps scaled sprites with transparent holes and retains alpha without blending", () => {
    const rows = ["X.", ".X"];
    const palette = { X: "#0f08", ".": "#ff000000" };
    const stamp = sprite({ rows, palette });
    rows[0] = "..";
    palette.X = "#fff";
    const board = pixels(4, 3, ["#123"]);
    board.stamp(stamp, -1, 0, { scale: 2 });
    expect([...board.snapshot().data]).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0]);
    expect(board.snapshot().palette).toEqual(["#112233", "#00ff0088"]);
  });

  it("keeps the tile phase under clipping and resets clip without touching the display palette", () => {
    const board = pixels(5, 3, ink);
    board.clip(1, 0, 3, 2);
    board.clear(1);
    expect([...board.snapshot().data]).toEqual([0,1,1,1,0, 0,1,1,1,0, 0,0,0,0,0]);
    board.clear();
    board.tile(checker, 0, 0, 5, 3);
    expect([...board.snapshot().data]).toEqual([0,0,1,0,0, 0,1,0,1,0, 0,0,0,0,0]);
    board.clip();
    board.tile(checker, 0, 0, 5, 3, { scale: 2 });
    expect([...board.snapshot().data]).toEqual([1,1,1,0,1, 1,1,0,1,1, 0,0,1,1,0]);
  });

  it("clips filled circles and rectangles at every edge", () => {
    const board = pixels(3, 3, ink);
    board.circle(1, 1, 1, 1);
    expect([...board.snapshot().data]).toEqual([0,1,0, 1,1,1, 0,1,0]);
    board.clear();
    board.circle(-1, 0, 1, 1);
    board.rect(2, 2, 1_000_000, 1_000_000, 1);
    board.rect(-20, -10, 10, 20, 1);
    expect([...board.snapshot().data]).toEqual([1,0,0, 0,0,0, 0,0,1]);
  });

  it("bounds long lines by the clip and handles steep, reversed and single-cell strokes", () => {
    const board = pixels(3, 4, ink);
    board.clip(0, 1, 3, 3);
    board.line(1_000_000_000, 2, -1_000_000_000, 2, 1);
    board.line(1, 3, 0, 0, 1);
    board.line(2, 1, 2, 1, 1);
    expect([...board.snapshot().data]).toEqual([0,0,0, 1,0,1, 1,1,1, 0,1,0]);
  });

  it("reports the offending row or symbol and rejects malformed input", () => {
    expect(() => sprite({ rows: ["XY", "X"], palette: { X: "#000", Y: "#fff" } })).toThrow(/Row 2 needs 2 cells, got 1/);
    expect(() => sprite({ rows: ["XX", "XZ"], palette: { X: "#000" } })).toThrow(/"Z" at row 2, column 2/);
    expect(() => sprite({ rows: [" "], palette: { "🦊": "#000" } })).toThrow(/ASCII/);
    expect(() => pixels(2, 0)).toThrow();
    expect(() => pixels(1e9, 1e9)).toThrow();
    expect(() => paletteBytes(["#000", "nope"])).toThrow(/index 1/);
    expect(() => paletteBytes([])).toThrow();
    expect(() => paletteBytes(Array(257).fill("#fff"))).toThrow();
    const board = pixels(2, 2, ink);
    expect(() => board.line(NaN, 0, 1, 1, 0)).toThrow();
    expect(() => board.circle(0, 0, -1, 0)).toThrow();
    expect(() => board.pixel(0, 0, 2)).toThrow(/palette index/);
    expect(() => board.tile(checker, 0, 0, 1, 1, { scale: 0 })).toThrow();
    expect(() => diff(board.snapshot(), pixels(3, 2).snapshot())).toThrow(/dimensions/);
  });

  it("rolls back palette additions when a stamp cannot fit", () => {
    const board = pixels(3, 2, Array(255).fill("#000"));
    const before = board.snapshot();
    const art = sprite({ rows: ["AB"], palette: { A: "#fff", B: "#f00" } });
    expect(() => board.stamp(art, 0, 0)).toThrow(/256/);
    expect(board.snapshot()).toEqual(before);
  });
});
