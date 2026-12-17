import { unzlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import { createDirector } from "./director.js";
import { createRgbaPen } from "./pixel-rgba.js";
import { Pixels, pixelFrameSnapshot, rgbaRasterSnapshot } from "./pixel.js";
import { Raster, layoutTree, lower, lowerDisplayList, lowerSvg } from "./tree/index.js";

function context(frame = 0) {
  const progress = frame / 29;
  const timeline = { frame, fps: 10, seconds: progress * 3, progress, durationSeconds: 3, totalFrames: 30 };
  const ctx = { timeline, fps: 10 };
  return {
    phases: createDirector(ctx, { start: "1s", freeze: "1s", end: "1s" }),
    time: {
      frame,
      fps: 10,
      seconds: frame / 10,
      progress,
      total: 30,
      dt: 0.1,
      loop: false,
      prev: Math.max(0, frame - 1),
      next: Math.min(29, frame + 1),
    },
  };
}

function decodePngRows(dataUrl: string): { width: number; height: number; rows: Uint8Array } {
  const bytes = Uint8Array.from(atob(dataUrl.split(",")[1]!), char => char.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const idatSize = view.getUint32(33);
  const rows = unzlibSync(bytes.subarray(41, 41 + idatSize));
  return { width, height, rows };
}

describe("Raster (format: rgba)", () => {
  it("encodes straight RGBA8 bytes into an 8-bit RGBA PNG without a 256-color cap", () => {
    const width = 20;
    const height = 20;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        data[idx] = x * 12;
        data[idx + 1] = y * 12;
        data[idx + 2] = (x + y) * 6;
        data[idx + 3] = 255 - y * 5;
      }
    }
    const element = Raster({ width, height, cell: 2, format: "rgba", data });
    expect(element.props.width).toBe(40);
    expect(element.props.height).toBe(40);
    expect(element.props.fit).toBe("fill");
    expect(element.props.pixelArt).toBe(true);

    const decoded = decodePngRows(element.props.src);
    expect(decoded.width).toBe(width);
    expect(decoded.height).toBe(height);
    const stride = 1 + width * 4;
    expect(decoded.rows.length).toBe(stride * height);
    for (let y = 0; y < height; y++) {
      expect(decoded.rows[y * stride]).toBe(0);
      expect([...decoded.rows.subarray(y * stride + 1, (y + 1) * stride)]).toEqual([
        ...data.subarray(y * width * 4, (y + 1) * width * 4),
      ]);
    }
  });

  it("attaches a non-enumerable owned rgbaRasterSnapshot preserved across layoutTree", () => {
    const source = new Uint8Array([255, 10, 20, 255, 0, 128, 255, 128]);
    const element = Raster({ width: 2, height: 1, cell: 3, format: "rgba", data: source, pixelArt: false });
    source.fill(0);

    const snapshot = rgbaRasterSnapshot(element);
    expect(snapshot).toEqual({
      width: 2,
      height: 1,
      cell: 3,
      format: "rgba",
      data: new Uint8Array([255, 10, 20, 255, 0, 128, 255, 128]),
    });
    expect(snapshot?.data).toBeInstanceOf(Uint8Array);
    expect((element as unknown as Record<symbol, unknown>)[Symbol.for("superimg.rgbaRasterSnapshot")]).toBe(snapshot);
    expect(Object.keys(element)).not.toContain("superimg.rgbaRasterSnapshot");
    expect(JSON.stringify(element)).not.toContain("rgbaRasterSnapshot");
    expect(Object.getOwnPropertyDescriptor(element, Symbol.for("superimg.rgbaRasterSnapshot"))?.enumerable).toBe(false);
    expect(Object.getOwnPropertyDescriptor(element.props, Symbol.for("superimg.rgbaRasterSnapshot"))?.enumerable).toBe(false);

    const laidOut = layoutTree(element);
    expect(rgbaRasterSnapshot(laidOut)).toBe(snapshot);
    expect(element.props.pixelArt).toBe(false);
    expect(lowerSvg(element)).not.toContain("image-rendering");

    const indexed = Raster({ width: 1, height: 1, cell: 1, data: [0], palette: ["#fff"] });
    expect(rgbaRasterSnapshot(indexed)).toBeUndefined();
    expect(rgbaRasterSnapshot(null)).toBeUndefined();
  });

  it("rejects mismatched buffer lengths, non-typed arrays, palettes with rgba, and invalid formats", () => {
    expect(() => Raster({ width: 2, height: 1, cell: 1, format: "rgba", data: new Uint8Array(4) })).toThrow(RangeError);
    expect(() => Raster({ width: 1, height: 1, cell: 1, format: "rgba", data: [255, 0, 0, 255] })).toThrow(RangeError);
    expect(() => Raster({
      width: 1, height: 1, cell: 1, format: "rgba", data: new Uint8Array(4), palette: ["#000"],
    })).toThrow(/palette/i);
    expect(() => Raster({
      width: 1, height: 1, cell: 1, format: "yuv" as "rgba", data: new Uint8Array(4),
    })).toThrow(/format/i);
  });
});

describe("createRgbaPen", () => {
  it("supports clear, direct set with clamping/bounds checks, and Porter-Duff blend math", () => {
    const data = new Uint8Array(3 * 2 * 4);
    const pen = createRgbaPen(data, 3, 2);

    pen.clear("#102030");
    expect([...data.subarray(0, 8)]).toEqual([16, 32, 48, 255, 16, 32, 48, 255]);

    pen.clear();
    expect([...data]).toEqual(new Array(24).fill(0));

    pen.set(0, 0, 300, -10, 128);
    pen.set(-1, 0, 255, 255, 255, 255);
    pen.set(3, 0, 255, 255, 255, 255);
    expect([...data.subarray(0, 4)]).toEqual([255, 0, 128, 255]);

    // Blend over completely transparent pixel preserves straight RGB and alpha
    pen.blend(1, 0, 200, 100, 50, 128);
    expect([...data.subarray(4, 8)]).toEqual([200, 100, 50, 128]);

    // Blend 50% red over opaque blue -> [128, 0, 127, 255]
    pen.set(2, 0, 0, 0, 255, 255);
    pen.blend(2, 0, 255, 0, 0, 128);
    expect([...data.subarray(8, 12)]).toEqual([128, 0, 127, 255]);

    // Blend 50% red over 50% blue -> outA ≈ 0.753 (192), outRGB = [170, 0, 85]
    pen.set(0, 1, 0, 0, 255, 128);
    pen.blend(0, 1, 255, 0, 0, 128);
    expect([...data.subarray(12, 16)]).toEqual([170, 0, 85, 192]);

    // Zero-alpha blend is a no-op; 255-alpha overwrites
    pen.blend(0, 1, 255, 255, 255, 0);
    expect([...data.subarray(12, 16)]).toEqual([170, 0, 85, 192]);
    pen.blend(0, 1, 12, 34, 56, 255);
    expect([...data.subarray(12, 16)]).toEqual([12, 34, 56, 255]);
  });

  it("draws pixels, rects, lines, ovals, and tracks clipped annotation regions", () => {
    const data = new Uint8Array(5 * 5 * 4);
    const pen = createRgbaPen(data, 5, 5);
    const at = (x: number, y: number) => [...data.subarray((y * 5 + x) * 4, (y * 5 + x) * 4 + 4)];

    pen.clear([0, 0, 255, 255]);
    pen.rect(1, 1, 3, 2, "rgba(255, 0, 0, 0.5)");
    expect(at(1, 1)).toEqual([128, 0, 127, 255]);
    expect(at(0, 0)).toEqual([0, 0, 255, 255]);

    pen.pixel(0, 0, [10, 20, 30], { id: "corner" });
    expect(at(0, 0)).toEqual([10, 20, 30, 255]);
    expect(pen.regions).toEqual([{ id: "corner", x: 0, y: 0, width: 1, height: 1 }]);

    pen.clear("transparent");
    pen.line(0, 0, 4, 4, "#00ff00");
    for (let i = 0; i < 5; i++) {
      expect(at(i, i)).toEqual([0, 255, 0, 255]);
    }

    pen.clear();
    pen.oval(2, 2, 1, 1, [255, 255, 255, 128]);
    expect(at(2, 2)).toEqual([255, 255, 255, 128]);
    expect(at(1, 2)).toEqual([255, 255, 255, 128]);
    expect(at(0, 0)).toEqual([0, 0, 0, 0]);

    pen.region("box", -2, 3, 4, 5);
    expect(pen.regions[1]).toEqual({ id: "box", x: 0, y: 3, width: 2, height: 2 });

    expect(() => pen.oval(2, 2, -1, 1, "#fff")).toThrow(RangeError);
    expect(() => pen.pixel(0, 0, "not-a-color")).toThrow(TypeError);
    expect(() => pen.region("box", 0, 0, 1, 1)).toThrow(RangeError);
    expect(() => createRgbaPen(new Uint8Array(4), 2, 2)).toThrow(RangeError);
  });
});

describe("Pixels (format: rgba)", () => {
  it("renders direct RGBA8 pixels without a palette and emits valid PNG, SVG, and DisplayList", () => {
    const ctx = context(20);
    let leaked: Uint8Array | undefined;
    const result = Pixels(ctx, {
      id: "rgba-layer",
      width: 4,
      height: 3,
      scale: 5,
      format: "rgba",
      director: ctx.phases,
      render({ draw, regions, frame, time, director, width, height, data }) {
        expect(frame).toBe(20);
        expect(director).toBe(ctx.phases);
        expect(time.pauseDuring("freeze").frame).toBe(10);
        expect(width).toBe(4);
        expect(height).toBe(3);
        expect(data.length).toBe(4 * 3 * 4);
        leaked = data;

        draw.clear("#0f172a");
        draw.rect(1, 1, 2, 1, "rgba(255, 128, 0, 0.5)");
        draw.line(0, 0, 3, 0, [10, 200, 250]);
        draw.oval(2, 2, 1, 0, "#ffffff");
        draw.set(0, 2, 99, 101, 103, 200);
        draw.blend(0, 2, 200, 50, 0, 128);
        draw.region("focus", 1, 1, 2, 1);
        expect(regions).toEqual([{ id: "focus", x: 1, y: 1, width: 2, height: 1 }]);
        // Direct ctx.data write works seamlessly with draw.*
        data[(2 * 4 + 3) * 4] = 42;
        data[(2 * 4 + 3) * 4 + 1] = 84;
        data[(2 * 4 + 3) * 4 + 2] = 126;
        data[(2 * 4 + 3) * 4 + 3] = 255;
      },
    });

    // Mutating the leaked buffer must not affect the returned element or snapshot
    const snapshotBefore = rgbaRasterSnapshot(result);
    expect(snapshotBefore).toBeDefined();
    expect(snapshotBefore?.width).toBe(4);
    expect(snapshotBefore?.height).toBe(3);
    expect(snapshotBefore?.cell).toBe(5);
    expect(snapshotBefore?.format).toBe("rgba");
    const expectedCorner = [...snapshotBefore!.data.subarray(0, 4)];
    const expectedDirect = [...snapshotBefore!.data.subarray((2 * 4 + 3) * 4, (2 * 4 + 3) * 4 + 4)];
    leaked!.fill(0);
    expect(expectedCorner).toEqual([10, 200, 250, 255]);
    expect(expectedDirect).toEqual([42, 84, 126, 255]);
    expect([...rgbaRasterSnapshot(result)!.data.subarray(0, 4)]).toEqual([10, 200, 250, 255]);

    const svg = lowerSvg(result);
    expect(svg).toContain('width="20" height="15" preserveAspectRatio="none" image-rendering="pixelated"');
    expect(svg).toContain("data:image/png;base64,");
    expect(lower(result)).toContain("image-rendering:pixelated");
    expect(lowerDisplayList(result).ops).toMatchObject([
      { id: "rgba-layer", kind: "image", pixelArt: true, bounds: { width: 20, height: 15 } },
    ]);
  });

  it("supports pixelArt: false and keeps indexed Pixels backwards-compatible", () => {
    const ctx = context(0);
    const smooth = Pixels(ctx, {
      width: 2,
      height: 2,
      scale: 2,
      format: "rgba",
      pixelArt: false,
      render({ draw }) {
        draw.pixel(0, 0, "#ff0000");
        draw.pixel(1, 1, "#00ff00");
      },
    });
    expect(lowerSvg(smooth)).not.toContain("image-rendering");
    expect(lowerDisplayList(smooth).ops[0]?.kind).toBe("image");
    expect((lowerDisplayList(smooth).ops[0] as { pixelArt?: boolean }).pixelArt).toBeUndefined();

    const indexed = Pixels(ctx, {
      width: 2,
      height: 1,
      palette: ["#000", "#fff"],
      render({ draw }) {
        draw.pixel(1, 0, 1);
      },
    });
    expect(pixelFrameSnapshot(indexed)?.data).toEqual(new Uint8Array([0, 1]));
    expect(rgbaRasterSnapshot(indexed)).toBeUndefined();
  });

  it("rejects async render, invalid scale, and palette/names on rgba Pixels", () => {
    const ctx = context(0);
    expect(() => Pixels(ctx, {
      width: 2,
      height: 2,
      scale: 1.5,
      format: "rgba",
      render() {},
    })).toThrow(/positive integer/);
    expect(() => Pixels(ctx, {
      width: 2,
      height: 2,
      format: "rgba",
      async render() {},
    })).toThrow(/synchronous/);
    expect(() => Pixels(ctx, {
      width: 2,
      height: 2,
      format: "rgba",
      palette: ["#000"],
      render() {},
    } as never)).toThrow(/palette/i);
  });
});
