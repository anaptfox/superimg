# Vector drawing

Use `Vector()` with typed `vector.*` calls or pass children from the `vsvg` tagged
template. The short tag name leaves `svg()` available for defining a media
program whose output is SVG.

```ts
import { Frame, Raster, Vector, vector, vsvg } from "@foxworth/superimg";

const clip = vector.ref("view");
const caption = "X    Y";
const drawing = Vector({ width: 160, height: 80 }, vsvg`
  <defs>
    <clipPath id="${clip}"><rect width="150" height="72"/></clipPath>
  </defs>
  <g clip-path="url(#${clip})" transform="translate(8 4)">
    <text x="4" y="24" font-family="monospace" white-space="pre">${caption}</text>
    <circle cx="20" cy="40" r="8" fill="#6c4ae6"/>
  </g>
`);

const pixels = Raster({
  x: 170, y: 8, width: 2, height: 2, cell: 12,
  data: new Uint8Array([0, 1, 1, 0]), palette: ["#6c4ae6", "#f0f0f0"],
});

export const artwork = Frame({ width: 200, height: 80 }, drawing, pixels);
```

- `vsvg` parses well-formed SVG fragments with the SVG document parser. It accepts
  groups, nested SVG viewports, paths, rects, circles, ellipses, lines, polylines,
  polygons, text and tspans, images, defs, clip paths, masks, filters, gradients,
  stops, patterns, Gaussian blur, merge, turbulence and displacement maps.
  Transforms, inline style declarations and presentation attributes are retained.
  Unsupported tags and malformed XML throw an error. Strings and numbers can
  interpolate into text or quoted attribute values. They cannot inject tags or
  attribute names. Use trusted authoring code and markup.
- `vector.ref("name")` yields a stable local name. Pass it as a definition's
  `id` and directly as typed `clip`, `mask`, `filter`, `fill` or `stroke`
  props. In markup, interpolate it into `id="${name}"` or
  `clip-path="url(#${name})"` and other SVG URLs. Each Vector occurrence or
  Scene part qualifies its own names during layout. Use each name once per
  scope. The ids are drawing references and can change when the tree is reordered.
- `vector.text({ x, y, whiteSpace: "pre" }, value)` preserves repeated spaces.
  Use `white-space="pre"` in `vsvg`.
- `Raster()` is a layout image whose inputs are dimensions in cells, integer
  authored pixels per cell and one row-major byte per cell. Without a palette,
  bytes are opaque grayscale. With a palette, each byte indexes a color
  (hex, RGB or HSL with optional alpha). The image is a compressed PNG at cell
  resolution with nearest-neighbor scaling. Integer stage placement and
  scaling keep the cell edges aligned to output pixels.

## Filter size

`vector.filter({ id, space: "screen" }, ...effects)` keeps SVG filter primitive
units in stage pixels for targets within a Vector viewport. The SVG lowerer
wraps the filtered subtree with inverse and forward transforms. The geometry
keeps its authored transform while the filter evaluates in a coordinate system
with unit scale. Local-space filtering remains the default.

Apply screen-space filters by the SVG `filter` attribute or typed `filter` prop,
with `primitiveUnits="userSpaceOnUse"` (the SVG default). The compensation
covers SVG transform attributes and viewBox scaling within the owning Vector.
CSS transforms, motion on enclosing HTML boxes, host zoom, and outer viewports
above that Vector still affect the final pixels. Use a separate enclosing group
when the target also needs a mask or clip. Filter regions still follow SVG
region rules. A screen-space filter preserves appearance through browser and
SVG rendering paths. The native DisplayList path has limited SVG filter support.

## What check measures

`check` projects Vector geometry into the output canvas at sampled frames. It
warns on out-of-bounds shapes, labels exceeding the canvas or a Vector viewport,
and overlapping label boxes. It reports non-finite Vector attributes as errors,
including numeric path or transform values that overflow. Definitions are
excluded from drawing bounds checks.

Bounds describe source geometry. Text boxes use available font metrics or a
heuristic, and both are marked as estimates. Path bounds are sampled. CSS
layout, individual tspan positioning, strokes, masks, filters and text outlines
can change the visible result. Use rendered inspection for final pixel bounds
and for deliberate bleed or overlap.

`Html()` emits the `HTML_REQUIRES_OPAQUE` warning until you set `opaque: true`.
Use `Vector()` with `vector.*` or `vsvg` for geometry you want checked. The
acknowledgement preserves opaque-region coverage for third-party HTML.
