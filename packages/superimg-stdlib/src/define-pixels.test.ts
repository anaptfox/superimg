import { describe, expect, it, vi } from "vitest";
import { definePixels, IndexedRaster, paletteBytes } from "./pixel.js";
import { Raster } from "./tree/raster.js";

const size = { width: 2, height: 1, palette: ["transparent", "#abcdef80"] };

describe("definePixels", () => {
  it("prepares once per sampler and supports jumps, sparse writes and owned snapshots", () => {
    const prepare = vi.fn(() => ({ ink: 1 }));
    const program = definePixels({
      ...size, prepare,
      sampleInto({ frame, width, height, data }, prepared) {
        expect([width, height]).toEqual([2, 1]);
        data[frame % width] = prepared.ink;
      },
    });
    expect(prepare).not.toHaveBeenCalled();
    const sampler = program.createSampler();
    const bytes = new Uint8Array([7, 7, 7, 7]);
    sampler.sampleInto(7, bytes.subarray(1, 3));
    expect([...bytes]).toEqual([7, 0, 1, 7]);
    sampler.sampleInto(2, bytes.subarray(1, 3));
    expect([...bytes]).toEqual([7, 1, 0, 7]);
    const snapshot = sampler.snapshot(7);
    expect([...snapshot.data]).toEqual([0, 1]);
    const live = new IndexedRaster(program.width, program.height);
    live.update({ data: snapshot.data, palette: program.palette });
    expect(live.toDataURL()).toBe(Raster({ ...snapshot, cell: 1 }).props.src);
    snapshot.palette[1] = "#000";
    snapshot.data.fill(0);
    expect(sampler.snapshot(7)).toEqual(live.snapshot());
    expect(prepare).toHaveBeenCalledOnce();
    expect(program.createSampler().snapshot(7)).toEqual(live.snapshot());
    expect(prepare).toHaveBeenCalledTimes(2);
  });

  it("captures RGBA bytes and callback references at definition time", () => {
    const palette = paletteBytes(size.palette);
    const spec = {
      ...size, palette,
      sampleInto: ({ data }: { data: Uint8Array }) => { data[0] = 1; },
    };
    const program = definePixels(spec);
    palette.fill(0);
    program.palette.fill(0);
    spec.sampleInto = () => {};
    expect(program.palette).toEqual(paletteBytes(size.palette));
    expect([...program.createSampler().snapshot(0).data]).toEqual([1, 0]);
  });

  it("validates dimensions, palette, frame and exact buffer before invoking author code", () => {
    const sampleInto = vi.fn();
    const spec = { ...size, sampleInto };
    expect(() => definePixels({ ...spec, width: 0 })).toThrow(/dimensions/);
    expect(() => definePixels({ ...spec, palette: ["unknown"] })).toThrow(/palette/);
    expect(() => definePixels({ ...spec, palette: new Uint8Array(7) })).toThrow(/palette/);
    const sampler = definePixels(spec).createSampler();
    for (const frame of [-1, 0.1, Infinity, NaN, 2 ** 53]) {
      expect(() => sampler.snapshot(frame)).toThrow(/frame/);
    }
    for (const length of [1, 3]) expect(() => sampler.sampleInto(0, new Uint8Array(length))).toThrow(/2/);
    expect(sampleInto).not.toHaveBeenCalled();
    const faulty = definePixels({ ...size, sampleInto({ data }) { data[1] = 2; } });
    expect(() => faulty.createSampler().snapshot(3)).toThrow(/index 2 at \(1, 0\)/);
  });

  it("rejects asynchronous callbacks", () => {
    const setup = definePixels({ ...size, prepare: async () => 0, sampleInto() {} });
    expect(() => setup.createSampler()).toThrow(/synchronous/);
    const sampler = definePixels({ ...size, async sampleInto() {} }).createSampler();
    expect(() => sampler.snapshot(0)).toThrow(/synchronous/);
  });
});
