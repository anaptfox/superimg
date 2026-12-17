import { describe, expect, it } from "vitest";
import { Frame, Raster, RasterSurface } from "./index.js";
import { lowerDisplayList, encodeDisplayListBinary, decodeDisplayListBinary } from "./display-list.js";
import { IndexedRaster, pixels, paletteBytes, sprite } from "./pixel.js";

const palette = new Uint8Array([16, 32, 64, 255, 255, 0, 0, 128, 0, 0, 0, 0]);

describe("live indexed surfaces", () => {
  it("publishes atomic changes and keeps portable snapshots independent of the live buffers", () => {
    const raster = new IndexedRaster(2, 1);
    const revisions: number[][] = [];
    const release = raster.subscribe(() => revisions.push([raster.indexRevision, raster.paletteRevision]));
    expect(raster.ready).toBe(false);
    expect(() => raster.snapshot()).toThrow(/before/);
    const data = new Uint8Array([0, 1]);
    raster.update({ data, palette });
    expect(raster.ready).toBe(true);
    const frozen = raster.snapshot();
    expect(paletteBytes(frozen.palette)).toEqual(palette);
    expect(raster.toDataURL()).toBe(Raster({ ...frozen, cell: 1 }).props.src);
    raster.update({ data, palette });
    expect(() => raster.updatePalette(["#fff"])).toThrow(/index/);
    raster.updatePalette(["#fff", "#000"]);
    raster.update({ data: new Uint8Array([1, 0]), palette });
    expect(frozen.data).toEqual(data);
    frozen.data.fill(0);
    expect([...raster.snapshot().data]).toEqual([1, 0]);
    release();
    raster.update({ data, palette });
    expect(revisions).toEqual([[1, 1], [1, 2], [2, 3]]);
  });

  it("keeps a single stable image resource and entity through binary transport", () => {
    const frame = lowerDisplayList(Frame({ width: 96, height: 72 },
      RasterSurface({ width: 24, height: 18, cell: 4, source: "board", id: "grid", entity: "screen" })));
    expect(frame.issues).toEqual([]);
    expect(frame.ops).toHaveLength(1);
    expect(decodeDisplayListBinary(encodeDisplayListBinary(frame)).ops[0]).toMatchObject({
      id: "grid", kind: "image", entity: "screen", asset: "board", fit: "fill", pixelArt: true,
      bounds: { x: 0, y: 0, width: 96, height: 72 },
    });
    expect(() => RasterSurface({ width: 1, height: 1, source: "  " })).toThrow(/source/);
    expect(() => RasterSurface({ width: 1, height: 1, source: "x", cell: 1.5 })).toThrow(/cell/);
  });

  it("owns strided views, ignores padding and commits independent revisions atomically", () => {
    const surface = new IndexedRaster(2, 2);
    const data = new Uint8Array([99, 0, 1, 99, 2, 0]).subarray(1);
    const colors = palette.slice();
    expect(() => surface.updatePalette(colors)).toThrow();
    surface.update({ data, stride: 3, palette: colors });
    data.fill(0);
    colors.fill(0);
    const expected = [16,32,64,255, 255,0,0,128, 0,0,0,0, 16,32,64,255];
    expect([...surface.rgba()]).toEqual(expected);
    const revisions = () => [surface.indexRevision, surface.paletteRevision];
    surface.update({ data: new Uint8Array([0,1,2,0]), palette });
    expect(revisions()).toEqual([1,1]);
    expect(() => surface.updatePalette(palette.subarray(0,8))).toThrow(/index 2 at \(0, 1\)/);
    expect(() => surface.update({data: new Uint8Array([1,1,1,9]), palette: colors})).toThrow(/index 9/);
    expect([...surface.rgba()]).toEqual(expected);
    expect(revisions()).toEqual([1,1]);
    surface.updatePalette(["#fedcba", "#123456", "transparent"]);
    expect(revisions()).toEqual([1,2]);
    const out = new Uint8ClampedArray(16);
    expect(surface.rgba(out)).toBe(out);
    expect([...out.slice(0,4)]).toEqual([254,220,186,255]);
    surface.update({data, stride: 3, palette: ["#fedcba", "#123456", "transparent"]});
    expect(revisions()).toEqual([2,2]);
  });

  it("rejects malformed updates and undersized destinations", () => {
    expect(() => new IndexedRaster(0, 1)).toThrow();
    expect(() => new IndexedRaster(Number.MAX_SAFE_INTEGER, 2)).toThrow();
    const s = new IndexedRaster(2, 2);
    const data = new Uint8Array(4);
    for (const stride of [1, 1.5, 3, Infinity]) expect(() => s.update({data, stride, palette})).toThrow();
    for (const n of [0, 3, 1028]) expect(() => s.update({data, palette: new Uint8Array(n)})).toThrow();
    expect(() => s.update({data, palette, height: 1})).toThrow();
    expect(() => s.rgba()).toThrow();
    s.update({data, palette});
    expect(() => s.rgba(new Uint8Array(1))).toThrow();
  });

  it("maps whole physical pixels and rejects the letterbox and far edges", () => {
    const s = new IndexedRaster(3, 2);
    expect(s.integerFit(2, 100)).toBeNull();
    const fit = s.integerFit(13, 11)!;
    expect(fit).toMatchObject({scale:4, x:0,y:1,width:12,height:8});
    expect(fit.cellAt(0,0)).toBeNull();
    expect(fit.cellAt(0,1)).toEqual({x:0,y:0});
    expect(fit.cellAt(11.9,8.9)).toEqual({x:2,y:1});
    expect(fit.cellAt(12,1)).toBeNull();
    expect(fit.cellAt(0,9)).toBeNull();
  });

  it("feeds one drawing to both PNG Raster and a live surface", () => {
    const p = pixels(3,2);
    p.stamp(sprite({rows:[".X.", "XXX"],palette:{".":"transparent",X:"#fff"}}),0,0);
    const snapshot = p.snapshot();
    expect(Raster({...snapshot, cell:2}).props.src).toMatch(/^data:image\/png;base64,/);
    const surface = new IndexedRaster(3,2);
    surface.update(snapshot);
    expect([...surface.rgba().slice(0,8)]).toEqual([0,0,0,0,255,255,255,255]);
  });
});
