import { parseSvgRoot } from "../svg/document-parse.js";
import type { SvgTreeElement } from "../svg/document-tree.js";
import { h } from "./h.js";
import type { MediaChild, MediaElement } from "./node-types.js";
import { SVG_NUMBER } from "./vector-numbers.js";

const tags = new Map(Object.entries({
  g: "VectorGroup", path: "VectorPath", rect: "VectorRect", circle: "VectorCircle",
  ellipse: "VectorEllipse", line: "VectorLine", polyline: "VectorPolyline", polygon: "VectorPolygon",
  svg: "VectorViewport", text: "VectorText", tspan: "VectorRun", image: "VectorImage",
  defs: "VectorDefs", clipPath: "VectorClip", mask: "VectorMask", filter: "VectorFilter",
  linearGradient: "VectorLinearGradient", radialGradient: "VectorRadialGradient",
  stop: "VectorStop", pattern: "VectorPattern",
  feGaussianBlur: "VectorGaussianBlur", feMerge: "VectorMerge", feMergeNode: "VectorMergeNode",
  feTurbulence: "VectorTurbulence", feDisplacementMap: "VectorDisplacementMap",
  feColorMatrix: "VectorColorMatrix",
}));

const aliases = new Map(Object.entries({
  "clip-path": "clip", "mask-type": "mode", "xlink:href": "href",
  "fill-opacity": "fillOpacity", "fill-rule": "fillRule",
  "stroke-width": "strokeWidth", "stroke-opacity": "strokeOpacity",
  "stroke-linecap": "strokeLinecap", "stroke-linejoin": "strokeLinejoin",
  "stroke-dasharray": "strokeDasharray", "stroke-dashoffset": "strokeDashoffset",
  "vector-effect": "vectorEffect", "shape-rendering": "shapeRendering", "image-rendering": "imageRendering",
  "stop-color": "stopColor", "stop-opacity": "stopOpacity",
  "dominant-baseline": "dominantBaseline", "letter-spacing": "letterSpacing",
  "white-space": "whiteSpace",
}));
const textAliases = new Map(Object.entries({
  "font-size": "size", "font-family": "family", "font-weight": "weight",
  "text-anchor": "anchor", "font-style": "styleName",
}));

const numericAttributes = new Set([
  "x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy", "fr",
  "width", "height", "opacity", "fillOpacity", "strokeWidth", "strokeOpacity", "size", "weight",
  "letterSpacing", "pathLength", "dx", "dy", "offset", "stopOpacity", "stdDeviation", "baseFrequency",
  "numOctaves", "seed", "scale",
]);
const numeric = new RegExp(`^(?:${SVG_NUMBER}|NaN|[+-]?Infinity)$`);

/** Parse a trusted SVG fragment into typed Vector children. Interpolations are scalar values. */
export function vsvg(strings: TemplateStringsArray, ...values: readonly (string | number)[]): MediaElement[] {
  // Parse placeholders first, so interpolations cannot change the XML structure or create attributes.
  let marker = "__si_markup_";
  while (strings.some(chunk => chunk.includes(marker))) marker += "_";
  const token = new RegExp(`${marker}(\\d+)__`, "g");
  const substitute = (value: string) => value.replace(token, (_, index: string) => String(values[Number(index)]));
  if (values.some(value => typeof value !== "string" && typeof value !== "number")) {
    throw new TypeError("vsvg interpolations must be strings or numbers");
  }
  try {
    const source = strings.reduce((result, chunk, index) => result + chunk + (index < values.length ? `${marker}${index}__` : ""), "");
    const root = parseSvgRoot(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">${source}</svg>`);
    function convert(element: SvgTreeElement): MediaElement {
      const type = tags.get(element.name);
      if (!type) throw new TypeError(`Unsupported SVG element <${element.name}>`);
      const text = type === "VectorText" || type === "VectorRun";
      const props: Record<string, unknown> = Object.create(null);
      for (const [name, raw] of Object.entries(element.attributes)) {
        if (name.includes(marker) || name === "xmlns" || name.startsWith("xmlns:")) {
          if (name.includes(marker)) throw new TypeError("Interpolations cannot form SVG attribute names");
          continue;
        }
        const key = (text ? textAliases.get(name) : undefined) ?? aliases.get(name) ?? name;
        const value = substitute(raw);
        if (key === "viewBox" && type === "VectorViewport") {
          const parts = value.trim().split(/[\s,]+/).map(Number);
          if (parts.length !== 4) throw new TypeError("SVG viewBox needs four numbers");
          const [x, y, width, height] = parts;
          props[key] = { x, y, width, height };
        } else {
          props[key] = numericAttributes.has(key) && numeric.test(value.trim()) ? Number(value) : value;
        }
      }
      return h(type, props, ...element.children.flatMap<MediaChild>(child => {
        if (typeof child !== "string") return [convert(child)];
        const value = substitute(child);
        if (text) return [value];
        if (value.trim()) throw new TypeError(`Unexpected text inside <${element.name}>`);
        return [];
      }));
    }
    return root.children.flatMap(child => {
      if (typeof child !== "string") return [convert(child)];
      if (substitute(child).trim()) throw new TypeError("Unexpected text at fragment root");
      return [];
    });
  } catch (error) {
    throw new TypeError(`vsvg: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

/**
 * Parse a trusted SVG markup string into typed Vector children.
 * Use when SVG markup is assembled programmatically by pure helpers instead of
 * spoofing a `TemplateStringsArray` for `vsvg`.
 */
export function svgFragment(markup: string): MediaElement[] {
  const strings = Object.assign([markup], { raw: [markup] }) as TemplateStringsArray;
  return vsvg(strings);
}
