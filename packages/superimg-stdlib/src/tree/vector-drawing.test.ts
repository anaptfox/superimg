import { unzlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import { Frame, Instance, Raster, RasterSurface, Scene, Vector, vector, visual, vsvg } from "./index.js";
import { lower } from "./lower.js";
import { lowerSvg } from "./lower-svg.js";
import { lowerDisplayList } from "./display-list.js";
import { walkMediaTree } from "./walk.js";

describe("Vector drawing", () => {
  it("round-trips common SVG fragments through typed nodes and SVG serialization", () => {
    const label = '<caption> & "quote"';
    const tree = Vector({ width: 120, height: 100 }, vsvg`
      <defs>
        <linearGradient id="fade"><stop offset="50%" stop-color="red"/></linearGradient>
        <radialGradient id="round"><stop offset="0" stop-color="blue"/></radialGradient>
        <pattern id="tile" width="1" height="1" viewBox="0 0 4 4"><rect width="4" height="4"/></pattern>
        <clipPath id="crop"><ellipse cx="20" cy="20" rx="15" ry="9"/></clipPath>
        <mask id="mask" mask-type="alpha"><rect width="40" height="40" fill="white"/></mask>
        <filter id="fx">
          <feTurbulence baseFrequency="0.2 0.3" numOctaves="2" result="noise"/>
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="4"/>
          <feGaussianBlur stdDeviation="1 2" result="soft"/>
          <feMerge><feMergeNode in="soft"/></feMerge>
        </filter>
      </defs>
      <g transform="translate(3-2)" filter="url(#fx)" clip-path="url(#crop)" mask="url(#mask)">
        <path d="M0 0L10 10" stroke-width="2" stroke="url(#round)"/>
        <rect width="10" height="10" style="stroke-dasharray:1 2" fill="url(#tile)"/>
        <circle r="3" fill="url(#fade)"/>
        <line x2="10" y2="10"/><polyline points="1,2 3,4"/><polygon points="0,0 10,0 0,10"/>
        <text x="10" y="20" font-size="12px" white-space="pre">A  <tspan font-weight="bold">${label}</tspan></text>
        <image xlink:href="art.png" width="10" height="10" preserveAspectRatio="none"/>
      </g>`);
    expect(tree.children.map(child => typeof child === "object" && child !== null && "type" in child ? child.type : null)).toEqual(["VectorDefs", "VectorGroup"]);
    const svg = lowerSvg(tree);
    for (const fragment of [
      'offset="50%"', 'stop-color="red"', 'viewBox="0 0 4 4"', 'mask-type="alpha"',
      'baseFrequency="0.2 0.3"', 'in2="noise"', 'stdDeviation="1 2"', '<feMergeNode',
      'clip-path="url(#crop)"', 'transform="translate(3-2)"', 'stroke-width="2"',
      'style="stroke-dasharray:1 2"', 'font-size="12px"', 'style="white-space:pre"',
      'A  <tspan', '&lt;caption&gt; &amp; &quot;quote&quot;', 'href="art.png"',
    ]) expect(svg).toContain(fragment);
    const circle = walkMediaTree(tree).find(node => node.tag === "VectorCircle");
    expect(circle?.bounds).toMatchObject({ x: 0, y: -5, width: 6, height: 6 });
    expect(lowerDisplayList(tree).ops).toContainEqual(expect.objectContaining({ kind: "image", asset: "art.png", fit: "fill" }));
  });

  it("handles XML entities and rejects malformed or structural interpolations", () => {
    expect(lower(Vector({}, vsvg`<text>&#65;&amp;${"<&>"}</text>`))).toContain("A&amp;&lt;&amp;&gt;");
    expect(() => vsvg`<use href="#x"/>`).toThrow("Unsupported SVG element <use>");
    expect(() => vsvg`<g>`).toThrow(/vsvg:/);
    expect(() => vsvg`<g ${"fill"}="red"/>`).toThrow(/attribute names/);
    expect(() => vsvg`<g onclick="x()"/>`).toThrow(/event attribute/);
  });

  it("qualifies clip and gradient ids independently for each reuse of a Vector", () => {
    const clip = vector.ref("crop");
    const gradient = vector.ref("paint");
    const filter = vector.ref("effect");
    const mask = vector.ref("matte");
    const art = Vector({ width: 30, height: 30 },
      vector.defs(
        vector.clip({ id: clip }, vector.rect({ width: 20, height: 20 })),
        vector.linearGradient({ id: gradient }, vector.stop({ offset: 0, stopColor: "red" })),
        vector.filter({ id: filter }, vector.gaussianBlur({ stdDeviation: 1 })),
        vector.mask({ id: mask }, vector.rect({ width: 20, height: 20 })),
      ),
      vector.rect({ width: 10, height: 10, fill: gradient, clip, filter, mask }),
      vsvg`<circle r="5" fill="${gradient}" clip-path="url(#${clip})" mask="${mask}" filter="${filter}"/>`);
    const tree = Frame({ width: 80, height: 30 }, art, art);
    const html = lower(tree);
    expect(lower(tree)).toBe(html);
    for (const name of ["crop", "paint", "effect", "matte"]) {
      const ids = [...html.matchAll(new RegExp(`id="([^"]+-${name})"`, "g"))].map(match => match[1]);
      expect(new Set(ids).size).toBe(2);
      for (const id of ids) expect(html.split(`url(#${id})`).length - 1).toBe(2);
    }
  });

  it("qualifies the same definition independently for reusable Scene parts", () => {
    const id = vector.ref("crop");
    const shape = visual<null>({
      id: "shape",
      render: () => ({ parts: ["one", "two"].map(part => ({
        id: part,
        bounds: { x: 0, y: 0, width: 20, height: 20 },
        content: vector.group({}, vsvg`
          <defs><clipPath id="${id}"><rect width="10" height="10"/></clipPath></defs>
          <rect width="20" height="20" style="clip-path:url(#${id})"/>
        `),
      })) }),
    });
    const html = lower(Scene({ id: "stage", width: 100, height: 100 }, Instance({ id: "copy", of: shape, data: null })));
    const ids = [...html.matchAll(/id="([^"]+-crop)"/g)].map(match => match[1]);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(html).toContain(`clip-path:url(#${id})`);
  });

  it("cancels enclosing transform scale at a screen-space filter target", () => {
    const id = vector.ref("blur");
    const tree = Vector({ width: 200, height: 100, viewBox: { x: 0, y: 0, width: 100, height: 50 } },
      vector.defs(vector.filter({ id, space: "screen" }, vector.gaussianBlur({ stdDeviation: 3 }))),
      vector.group({ transform: "translate(5 5) scale(2 3)" },
        vector.rect({ width: 10, height: 10, filter: id })));
    for (const markup of [lower(tree), lowerSvg(tree)]) {
      expect(markup).toMatch(/transform="matrix\(0\.25 0 0 0\.16666666666666666 0 0\)" filter="url\(#.+-blur\)"/);
      expect(markup).toContain('transform="matrix(4 0 0 6 0 0)"');
      expect(markup).toContain('stdDeviation="3"');
      expect(markup).not.toContain('space="screen"');
    }
  });

  it("measures preserved and collapsed whitespace according to the text setting", () => {
    const tree = Vector({ width: 100, height: 80 },
      vector.text({ id: "preserve", x: 0, y: 20, family: "monospace", whiteSpace: "pre" }, "A   B"),
      vector.text({ id: "collapse", x: 0, y: 40 }, "A   B"));
    const measurer = { measure: (text: string) => ({ width: text.length * 8, ascent: 10, descent: 2, exact: true }) };
    const nodes = walkMediaTree(tree, { measurer });
    expect(nodes.find(node => node.id === "preserve")?.bounds?.width).toBe(40);
    expect(nodes.find(node => node.id === "collapse")?.bounds?.width).toBe(24);
    expect(lower(tree)).toMatch(/style="white-space:pre"[^>]*>A   B<\/text>/);
  });
});

describe("Raster", () => {
  it("keeps a live resource key out of network requests and uses source-sized canvas pixels", () => {
    const source = 'screen "<&>';
    const tree = RasterSurface({ width: 3, height: 2, cell: 6, source, alt: 'hot "spot"' });
    const html = lower(tree);
    expect(html).toContain('data-superimg-raster="screen &quot;&lt;&amp;&gt;" width="3" height="2"');
    expect(html).toContain('aria-label="hot &quot;spot&quot;"');
    expect(html).not.toMatch(/<img|src=|rasterWidth|rasterHeight/);
    expect(lowerDisplayList(tree).ops[0]).toMatchObject({
      kind: "image", asset: source, pixelArt: true, bounds: { width: 18, height: 12 },
    });
  });

  it("encodes one nearest-neighbor PNG at cell resolution with correct colors and alpha", () => {
    const tree = Raster({ width: 2, height: 2, cell: 8, data: new Uint8ClampedArray([0, 1, 1, 0]), palette: ["#f00", "rgba(0, 0, 255, 0.5)"] });
    const bytes = Uint8Array.from(atob(tree.props.src.split(",")[1]!), char => char.charCodeAt(0));
    const header = new DataView(bytes.buffer);
    expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(header.getUint32(16)).toBe(2);
    expect(header.getUint32(20)).toBe(2);
    const size = header.getUint32(33);
    expect([...unzlibSync(bytes.subarray(41, 41 + size))]).toEqual([
      0, 255, 0, 0, 255, 0, 0, 255, 128,
      0, 0, 0, 255, 128, 255, 0, 0, 255,
    ]);
    expect(lower(tree).match(/<img/g)).toHaveLength(1);
    expect(lower(tree)).toContain("image-rendering:pixelated");
    expect(lowerSvg(tree)).toContain('width="16" height="16" preserveAspectRatio="none" image-rendering="pixelated"');
    expect(lowerDisplayList(tree).ops[0]).toMatchObject({ kind: "image", pixelArt: true, bounds: { width: 16, height: 16 } });
  });

  it("fingerprints only rendered grid colors without exposing the PNG or changing slot identity", () => {
    const view = (color: string, unused: string) => walkMediaTree(
      Raster({ width: 1, height: 1, cell: 1, data: [0], palette: [color, unused] }),
    )[0]!;
    const sample = view("#fff", "#000");
    expect(sample.rasterHash).toMatch(/^[0-9a-f]{8}$/);
    expect(sample.contentHash).toBeUndefined();
    expect(view("#fff", "#abc").rasterHash).toBe(sample.rasterHash);
    expect(view("#f00", "#000").rasterHash).not.toBe(sample.rasterHash);
    expect(walkMediaTree(RasterSurface({ width: 1, height: 1, source: "live" }))[0]?.rasterHash).toBeUndefined();
  });

  it("accepts grayscale but rejects incomplete grids and invalid palette entries", () => {
    expect(Raster({ width: 1, height: 1, cell: 1, data: new Uint8Array([200]) }).props.src).toMatch(/^data:image\/png;base64,/);
    expect(() => Raster({ width: 2, height: 1, cell: 1, data: [0] })).toThrow(/one byte per cell/);
    expect(() => Raster({ width: 1, height: 1, cell: 1, data: [256] })).toThrow(/invalid byte/);
    expect(() => Raster({ width: 1, height: 1, cell: 1, data: [1], palette: ["#fff"] })).toThrow(/palette index/);
  });
});
