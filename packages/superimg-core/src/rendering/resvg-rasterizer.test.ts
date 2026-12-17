import { beforeAll, describe, expect, it } from "vitest";
import { SuperImgError } from "@superimg/types";
import { countSvgTextElements, rasterizeSvgSync } from "./resvg-rasterizer.js";
import {
  MAX_SURFACE_BYTES,
  MAX_SURFACE_DIMENSION,
  nodeEnsureInit,
  rasterizeRgba,
  rasterizeSvgRgbaSync,
} from "./resvg-rasterizer.node.js";

const SHAPES_ONLY = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80">
  <rect width="120" height="80" fill="#0a0a0a"/>
  <circle cx="60" cy="40" r="24" fill="#667eea"/>
</svg>`;

describe("countSvgTextElements", () => {
  it("returns 0 for shapes only", () => {
    expect(countSvgTextElements(SHAPES_ONLY)).toBe(0);
  });

  it("counts text, tspan, and textPath, including a namespace prefix", () => {
    const svg = `<svg>
      <text>hi<tspan>there</tspan></text>
      <svg:textPath href="#p">x</svg:textPath>
    </svg>`;
    expect(countSvgTextElements(svg)).toBe(3);
  });

  it("ignores text-bearing tags inside XML comments", () => {
    const svg = `<svg><!-- <text>hi</text> <tspan/> <textPath>z</textPath> --><rect/></svg>`;
    expect(countSvgTextElements(svg)).toBe(0);
  });

  it("counts text elements that carry attributes", () => {
    expect(countSvgTextElements(`<text x="10" y="50">hi</text>`)).toBe(1);
    expect(countSvgTextElements(`<svg:text x="1">a</svg:text>`)).toBe(1);
    expect(countSvgTextElements(`<tspan dx="2">a</tspan>`)).toBe(1);
    expect(
      countSvgTextElements(`<text data-si-primitive="VectorText" x="10" y="50">hello</text>`),
    ).toBe(1);
  });

  it("does not count names that only start with a text element name", () => {
    expect(countSvgTextElements(`<textarea>`)).toBe(0);
    expect(countSvgTextElements(`<texts>`)).toBe(0);
  });
});

describe("rasterizeSvgSync text without fonts", () => {
  it("throws SVG_TEXT_NO_FONT before constructing Resvg when no fontBuffers are supplied", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><text>hi</text></svg>`;
    let caught: unknown;
    try {
      rasterizeSvgSync(svg, { width: 32, height: 32 });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(SuperImgError);
    expect(caught).toMatchObject({
      code: "SVG_TEXT_NO_FONT",
      details: { textElements: 1 },
    });
    expect((caught as SuperImgError).suggestion).toMatch(/fontBuffers/);
    expect((caught as SuperImgError).suggestion).toMatch(/media definition/);
  });
});

const SEMI_TRANSPARENT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4">
  <rect width="4" height="4" fill="rgb(200,100,50)" fill-opacity="0.5"/>
</svg>`;

const OPAQUE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4">
  <rect width="4" height="4" fill="rgb(200,100,50)"/>
</svg>`;

const TRANSPARENT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>`;

describe("rasterizeSvgRgbaSync pixel formats, buffers, and Quark limits", () => {
  beforeAll(async () => {
    await nodeEnsureInit();
  });

  it("exports Quark-aligned surface limit constants", () => {
    expect(MAX_SURFACE_DIMENSION).toBe(4096);
    expect(MAX_SURFACE_BYTES).toBe(64 * 1024 * 1024);
  });

  it("defaults to rgba8-straight and unpremultiplies resvg pixels", () => {
    const result = rasterizeSvgRgbaSync(SEMI_TRANSPARENT_SVG, { width: 4, height: 4 });
    expect(result.width).toBe(4);
    expect(result.height).toBe(4);
    expect(result.format).toBe("rgba8-straight");
    expect(result.stride).toBe(16);
    expect(result.rgba.byteLength).toBe(64);

    const [r, g, b, a] = result.rgba;
    expect(Math.abs(r! - 200)).toBeLessThanOrEqual(1);
    expect(Math.abs(g! - 100)).toBeLessThanOrEqual(1);
    expect(Math.abs(b! - 50)).toBeLessThanOrEqual(1);
    expect(a).toBe(128);

    const opaque = rasterizeSvgRgbaSync(OPAQUE_SVG, { width: 4, height: 4 });
    expect(Array.from(opaque.rgba.slice(0, 4))).toEqual([200, 100, 50, 255]);
  });

  it("supports rgba8-premultiplied and bgra8-premultiplied pixel formats", () => {
    const premul = rasterizeSvgRgbaSync(SEMI_TRANSPARENT_SVG, {
      width: 4,
      height: 4,
      pixelFormat: "rgba8-premultiplied",
    });
    expect(premul.format).toBe("rgba8-premultiplied");
    expect(premul.stride).toBe(16);
    expect(Array.from(premul.rgba.slice(0, 4))).toEqual([100, 50, 25, 128]);

    const bgra = rasterizeSvgRgbaSync(SEMI_TRANSPARENT_SVG, {
      width: 4,
      height: 4,
      pixelFormat: "bgra8-premultiplied",
    });
    expect(bgra.format).toBe("bgra8-premultiplied");
    expect(bgra.stride).toBe(16);
    expect(Array.from(bgra.rgba.slice(0, 4))).toEqual([25, 50, 100, 128]);
  });

  it("reuses caller-owned out buffer and clears transparent pixels", () => {
    const out = new Uint8Array(4 * 4 * 4);
    out.fill(0xff);

    const first = rasterizeSvgRgbaSync(SEMI_TRANSPARENT_SVG, {
      width: 4,
      height: 4,
      pixelFormat: "bgra8-premultiplied",
      out,
    });
    expect(first.rgba).toBe(out);
    expect(Array.from(out.slice(0, 4))).toEqual([25, 50, 100, 128]);

    out.fill(0xaa);
    const second = rasterizeSvgRgbaSync(TRANSPARENT_SVG, {
      width: 4,
      height: 4,
      pixelFormat: "rgba8-straight",
      out,
    });
    expect(second.rgba).toBe(out);
    expect(Array.from(out.slice(0, 4))).toEqual([0, 0, 0, 0]);
  });

  it("rejects wrong-sized out buffer with RangeError before copying", () => {
    const tooSmall = new Uint8Array(12);
    tooSmall.fill(0x55);
    expect(() =>
      rasterizeSvgRgbaSync(SEMI_TRANSPARENT_SVG, {
        width: 4,
        height: 4,
        out: tooSmall,
      }),
    ).toThrow(RangeError);
    expect(Array.from(tooSmall)).toEqual(new Array(12).fill(0x55));

    const tooLarge = new Uint8Array(128);
    expect(() =>
      rasterizeSvgRgbaSync(SEMI_TRANSPARENT_SVG, {
        width: 4,
        height: 4,
        out: tooLarge,
      }),
    ).toThrow(RangeError);
  });

  it("throws RangeError when exceeding MAX_SURFACE_DIMENSION", () => {
    expect(() =>
      rasterizeSvgRgbaSync(SEMI_TRANSPARENT_SVG, { width: MAX_SURFACE_DIMENSION + 1 }),
    ).toThrow(RangeError);

    expect(() =>
      rasterizeSvgRgbaSync(SEMI_TRANSPARENT_SVG, {
        width: 100,
        height: MAX_SURFACE_DIMENSION + 1,
      }),
    ).toThrow(RangeError);

    expect(() =>
      rasterizeSvgRgbaSync(SEMI_TRANSPARENT_SVG, {
        width: 2049,
        dpr: 2,
      }),
    ).toThrow(RangeError);

    const tallSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="100"><rect width="10" height="100" fill="#000"/></svg>`;
    expect(() =>
      rasterizeSvgRgbaSync(tallSvg, { width: 1000 }),
    ).toThrow(RangeError);

    expect(() =>
      rasterizeSvgRgbaSync(SEMI_TRANSPARENT_SVG, { width: 4, zoom: 1025 }),
    ).toThrow(RangeError);

    expect(() =>
      rasterizeSvgSync(SEMI_TRANSPARENT_SVG, { width: MAX_SURFACE_DIMENSION + 1 }),
    ).toThrow(RangeError);
  });

  it("supports async rasterizeRgba with pixelFormat and out options", async () => {
    const out = new Uint8Array(4 * 4 * 4);
    const result = await rasterizeRgba(SEMI_TRANSPARENT_SVG, {
      width: 4,
      height: 4,
      pixelFormat: "bgra8-premultiplied",
      out,
    });
    expect(result.rgba).toBe(out);
    expect(result.format).toBe("bgra8-premultiplied");
    expect(result.stride).toBe(16);
    expect(Array.from(result.rgba.slice(0, 4))).toEqual([25, 50, 100, 128]);
  });
});
