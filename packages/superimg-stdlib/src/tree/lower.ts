import { lowerScreenFilters } from "./vector-screen-filter.js";
//! Lower a media tree to an HTML or SVG markup string.

import type { MediaChild, MediaElement, MediaLayout, MediaNode } from "./node-types.js";
import { css } from "./style-serialize.js";
import { escapeHtml } from "../escape-html.js";
import { assertMediaElement, h, isMediaElement } from "./h.js";
import { layoutTree } from "./layout.js";
import { typographyForPaint } from "./typography.js";
import { formatVectorPoints, type VectorPointsValue } from "./vector.js";
import type { TextMeasurer } from "../svg/measure.js";
import { isStructuredCodeProps } from "./structured-code.js";
import { joinRawTextRuns, sliceTextRunsByLines, type RawTextRun } from "./text-runs.js";

const HTML_VOID = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta",
  "param", "source", "track", "wbr",
]);

const PRIMITIVE_TAG: Record<string, string> = {
  Frame: "div",
  Stack: "div",
  Text: "p",
  Safe: "div",
  Code: "div",
  Spacer: "div",
  Fill: "div",
  Image: "div",
  Video: "div",
  Plate: "div",
  Html: "div",
};

const VECTOR_TAG: Record<string, string> = {
  VectorCircle: "circle",
  VectorRect: "rect",
  VectorLine: "line",
  VectorEllipse: "ellipse",
  VectorPolyline: "polyline",
  VectorPolygon: "polygon",
  VectorViewport: "svg",
  VectorImage: "image",
  VectorLinearGradient: "linearGradient",
  VectorRadialGradient: "radialGradient",
  VectorStop: "stop",
  VectorPattern: "pattern",
  VectorFilter: "filter",
  VectorGaussianBlur: "feGaussianBlur",
  VectorMerge: "feMerge",
  VectorMergeNode: "feMergeNode",
  VectorTurbulence: "feTurbulence",
  VectorDisplacementMap: "feDisplacementMap",
  VectorColorMatrix: "feColorMatrix",
  Vector: "svg",
  VectorGroup: "g",
  VectorPath: "path",
  VectorDefs: "defs",
  VectorMask: "mask",
  VectorClip: "clipPath",
  VectorText: "text",
  VectorRun: "tspan",
};

const SVG_ATTR: Record<string, string> = {
  stopColor: "stop-color",
  stopOpacity: "stop-opacity",
  shapeRendering: "shape-rendering",
  imageRendering: "image-rendering",
  className: "class",
  fillOpacity: "fill-opacity",
  fillRule: "fill-rule",
  strokeWidth: "stroke-width",
  strokeOpacity: "stroke-opacity",
  strokeLinecap: "stroke-linecap",
  strokeLinejoin: "stroke-linejoin",
  strokeDasharray: "stroke-dasharray",
  strokeDashoffset: "stroke-dashoffset",
  vectorEffect: "vector-effect",
  pathLength: "pathLength",
  dominantBaseline: "dominant-baseline",
  letterSpacing: "letter-spacing",
};

const SKIP_ATTR = new Set([
  "key", "children", "style", "html", "opaque", "pixelArt", "rasterWidth", "rasterHeight", "motion", "className", "class", "opacity", "blendMode",
  "semantic", "entity", "sourceRef", "pad", "gap", "columns", "aspectRatio", "runs", "align", "justify", "direction", "variant", "size", "weight",
  "maxWidth", "preset", "radius", "border", "lang", "theme", "code", "lineNumbers",
  "x", "y", "width", "height", "fill", "overflow", "origin",
  "color", "fontFamily", "lineHeight", "letterSpacing", "wrap", "reveal", "tabularNums",
  "gradient", "src", "fit", "kenBurns", "overlay", "poster", "muted", "loop",
  "playbackRate", "fps", "start", "at", "plateKind",
  "codeScope", "fontSize", "fontWeight", "cellWidth", "ligatures", "tabSize",
  "background", "foreground", "contentWidth", "contentHeight", "camera",
  "gutter", "rects", "paths", "lines", "tokens", "hitRegions", "shadow", "mask",
]);

const VECTOR_SKIP_ATTR = new Set([
  "key", "children", "style", "html", "opaque", "motion", "className", "class", "opacity", "blendMode",
  "semantic", "entity", "sourceRef", "viewBox", "fit", "overflow", "mask", "clip", "filter", "transform",
  "mode", "family", "size", "weight", "anchor", "styleName", "preserveAspectRatio", "reveal", "whiteSpace",
  "feather", "trimStart", "trimEnd", "trimOffset",
]);

type MarkupNamespace = "html" | "svg";

export interface LowerOptions {
  medium?: "html" | "svg";
  width?: number;
  height?: number;
  /** Per-render measurer. Absent means the 0.55em heuristic. */
  measurer?: TextMeasurer;
  /** @internal Observe when actual emitted markup needs the browser purifier. */
  onPurificationRequired?: () => void;
  /** @internal Successful serialization handshake; no call when lowering throws. */
  onSerializationComplete?: (escaped: boolean) => void;
}

type PurificationObserver = (() => void) | undefined;
const ESCAPED_PRIMITIVES = new Set(["Frame", "Stack", "Text", "Fill", "Code"]);
const ESCAPED_ATTRIBUTES = new Set(["id", "class", "style", "title", "role", "tabindex", "tabIndex"]);
const idForms = new WeakMap<Document, HTMLFormElement>();

function escapedAttributeName(name: string): boolean {
  return typeof name === "string" && (ESCAPED_ATTRIBUTES.has(name) || /^(?:data|aria)-[a-zA-Z0-9_-]+$/.test(name));
}

function escapedId(value: string): boolean {
  if (typeof value !== "string" || !/^[a-zA-Z][a-zA-Z0-9_:.-]*$/.test(value) || value in Object.prototype) return false;
  if (typeof document === "undefined") return true;
  let form = idForms.get(document);
  if (!form) {
    form = document.createElement("form");
    idForms.set(document, form);
  }
  return !(value in document) && !(value in form);
}

function isMotionResult(value: unknown): value is {
  style: string;
  x: number;
  y: number;
  scale: number;
  rotate: number;
  opacity: number;
  phase: string;
  transform?: string;
  filter?: string;
  origin?: string;
  clipPath?: string;
} {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { style?: unknown }).style === "string" &&
    typeof (value as { opacity?: unknown }).opacity === "number" &&
    typeof (value as { phase?: unknown }).phase === "string"
  );
}

function serializeStyle(style: unknown): string {
  if (style == null || style === false) return "";
  if (typeof style === "string") return style;
  if (Array.isArray(style)) {
    return style.map(serializeStyle).filter(Boolean).join(";");
  }
  if (isMotionResult(style)) return style.style;
  if (typeof style === "object") {
    return css(style as Record<string, unknown>);
  }
  return "";
}

const COMPOSED_WITH_MOTION = new Set(["transform", "opacity", "filter"]);

/** Split `name:value` pairs on `;` and `:` that sit outside (), "", and ''. */
function splitDeclarations(style: string): Array<{ name: string; value: string; raw: string }> {
  const chunks: string[] = [];
  let start = 0;
  let depth = 0;
  let quote: "'" | "\"" | null = null;
  for (let i = 0; i < style.length; i++) {
    const ch = style[i]!;
    if (quote) {
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === "\"") {
      quote = ch;
      continue;
    }
    if (ch === "(") {
      depth += 1;
      continue;
    }
    if (ch === ")") {
      if (depth > 0) depth -= 1;
      continue;
    }
    if (ch === ";" && depth === 0) {
      chunks.push(style.slice(start, i));
      start = i + 1;
    }
  }
  chunks.push(style.slice(start));

  const decls: Array<{ name: string; value: string; raw: string }> = [];
  for (const chunk of chunks) {
    const raw = chunk.trim();
    if (!raw) continue;
    let innerDepth = 0;
    let innerQuote: "'" | "\"" | null = null;
    let colon = -1;
    for (let i = 0; i < chunk.length; i++) {
      const ch = chunk[i]!;
      if (innerQuote) {
        if (ch === "\\") {
          i += 1;
          continue;
        }
        if (ch === innerQuote) innerQuote = null;
        continue;
      }
      if (ch === "'" || ch === "\"") {
        innerQuote = ch;
        continue;
      }
      if (ch === "(") {
        innerDepth += 1;
        continue;
      }
      if (ch === ")") {
        if (innerDepth > 0) innerDepth -= 1;
        continue;
      }
      if (ch === ":" && innerDepth === 0) {
        colon = i;
        break;
      }
    }
    if (colon < 0) {
      decls.push({ name: "", value: "", raw });
      continue;
    }
    decls.push({
      name: chunk.slice(0, colon).trim(),
      value: chunk.slice(colon + 1).trim(),
      raw,
    });
  }
  return decls;
}

function parseOpacity(value: string): number | undefined {
  const trimmed = value.trim();
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed)) return undefined;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : undefined;
}

function cssIdent(value: string | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

function presentFilter(value: string): boolean {
  return value.length > 0 && value.toLowerCase() !== "none";
}

/**
 * Keep today's `authored;motion.style` string when style does not set
 * transform, opacity, or filter. Otherwise emit one composed declaration each.
 */
function composeWithMotion(
  authored: string,
  motion: {
    style: string;
    opacity: number;
    transform?: string;
    filter?: string;
    origin?: string;
    clipPath?: string;
  },
): string {
  const decls = splitDeclarations(authored);
  const conflicts = decls.filter((decl) => COMPOSED_WITH_MOTION.has(decl.name.toLowerCase()));
  if (conflicts.length === 0) {
    let motionStyle = motion.style;
    if (motion.origin && !/(?:^|;)\s*transform-origin\s*:/i.test(motionStyle)) {
      motionStyle = motionStyle
        ? `${motionStyle};transform-origin:${motion.origin}`
        : `transform-origin:${motion.origin}`;
    }
    if (motion.clipPath && !/(?:^|;)\s*clip-path\s*:/i.test(motionStyle)) {
      motionStyle = motionStyle
        ? `${motionStyle};clip-path:${motion.clipPath}`
        : `clip-path:${motion.clipPath}`;
    }
    return [authored, motionStyle].filter(Boolean).join(";");
  }
  const last = (name: string): string | undefined => {
    const found = conflicts.filter((decl) => decl.name.toLowerCase() === name);
    return found.length ? found[found.length - 1]!.value : undefined;
  };
  const parts = decls
    .filter((decl) => !COMPOSED_WITH_MOTION.has(decl.name.toLowerCase()))
    .map((decl) => decl.raw);

  const authoredOpacity = last("opacity");
  const parsedOpacity = authoredOpacity === undefined ? undefined : parseOpacity(authoredOpacity);
  const opacity = authoredOpacity !== undefined && parsedOpacity !== undefined
    ? motion.opacity * parsedOpacity
    : motion.opacity;
  parts.push(`opacity:${opacity}`);

  const transform = [cssIdent(motion.transform), cssIdent(last("transform"))].filter(Boolean).join(" ");
  if (transform) parts.push(`transform:${transform}`);

  const filter = [cssIdent(motion.filter), cssIdent(last("filter"))].filter(presentFilter).join(" ");
  if (filter) parts.push(`filter:${filter}`);
  if (motion.origin) parts.push(`transform-origin:${motion.origin}`);
  if (motion.clipPath) parts.push(`clip-path:${motion.clipPath}`);
  return parts.join(";");
}

export function clampReveal(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.max(0, Math.min(1, value));
}

export function sliceStringLinesByReveal(lines: readonly string[], reveal: number): string[] {
  const total = lines.reduce((sum, line) => sum + Array.from(String(line)).length, 0);
  let remaining = Math.round(reveal * total);
  if (remaining <= 0) return [];
  if (remaining >= total) return [...lines];
  const out: string[] = [];
  for (const line of lines) {
    if (remaining <= 0) break;
    const chars = Array.from(String(line));
    const slice = chars.slice(0, remaining).join("");
    remaining -= Math.min(remaining, chars.length);
    out.push(slice);
  }
  return out;
}

function countChildrenRevealChars(children: readonly MediaChild[]): number {
  let total = 0;
  for (const child of children) {
    if (typeof child === "string" || typeof child === "number") {
      total += Array.from(String(child)).length;
    } else if (Array.isArray(child)) {
      total += countChildrenRevealChars(child);
    } else if (isMediaElement(child)) {
      total += countChildrenRevealChars(child.children);
    }
  }
  return total;
}

function sliceChildrenByRevealBudget(
  children: readonly MediaChild[],
  state: { remaining: number },
): MediaChild[] {
  const out: MediaChild[] = [];
  for (const child of children) {
    if (typeof child === "string" || typeof child === "number") {
      if (state.remaining <= 0) continue;
      const chars = Array.from(String(child));
      const slice = chars.slice(0, state.remaining).join("");
      state.remaining -= Math.min(state.remaining, chars.length);
      if (slice.length > 0) out.push(slice);
    } else if (Array.isArray(child)) {
      const sliced = sliceChildrenByRevealBudget(child, state);
      if (sliced.length > 0) out.push(sliced);
    } else if (isMediaElement(child)) {
      if (state.remaining <= 0) continue;
      const sliced = sliceChildrenByRevealBudget(child.children, state);
      if (sliced.length > 0) {
        out.push({ ...child, children: sliced });
      }
    }
  }
  return out;
}

function revealChildren(el: MediaElement): readonly MediaChild[] {
  if (el.type !== "Text" && el.type !== "VectorText") return el.children;
  const reveal = clampReveal(el.props.reveal);
  if (reveal === undefined || reveal >= 1) return el.children;
  const total = countChildrenRevealChars(el.children);
  const budget = Math.round(reveal * total);
  if (budget <= 0) return [];
  if (budget >= total) return el.children;
  return sliceChildrenByRevealBudget(el.children, { remaining: budget });
}

function codeRootPaintStyle(el: MediaElement): string {
  if (el.type !== "Code" || !isStructuredCodeProps(el.props)) return "";
  const p = el.props;
  return `overflow:hidden;background:${p.background};color:${p.foreground};font-family:${p.fontFamily};font-size:${p.fontSize}px;${p.fontWeight !== undefined ? `font-weight:${p.fontWeight};` : ""}line-height:${p.lineHeight};-webkit-font-smoothing:antialiased;text-rendering:geometricPrecision;font-variant-ligatures:${p.ligatures === false ? "none" : "contextual"};white-space:pre`;
}

function textPaintStyle(el: MediaElement, canvasWidth: number): string {
  if (el.type !== "Text") return "";
  const { lines: _lines, metricsExact: _exact, ...paint } = typographyForPaint(el, canvasWidth);
  return css({
    margin: 0,
    padding: 0,
    ...paint,
    ...(el.props.tabularNums === true ? { fontVariantNumeric: "tabular-nums" } : {}),
    overflow: "visible",
  });
}

function laidOutTextHtml(el: MediaElement, canvasWidth: number, requirePurification: PurificationObserver): string | undefined {
  if (el.type !== "Text") return undefined;
  const rawLines = typographyForPaint(el, canvasWidth).lines;
  if (!rawLines || rawLines.length <= 1) return undefined;
  const reveal = clampReveal(el.props.reveal);
  const lines = reveal !== undefined && reveal < 1
    ? sliceStringLinesByReveal(rawLines, reveal)
    : rawLines;
  let html = "";
  for (let index = 0; index < lines.length; index++) {
    if (index > 0) html += "<br>";
    if (!(index in lines)) continue;
    const line = lines[index]!;
    if (requirePurification && typeof line !== "string") requirePurification();
    html += escapeHtml(line);
  }
  return html;
}

function serializeTextRunsHtml(
  el: MediaElement,
  canvasWidth: number,
  requirePurification: PurificationObserver,
): string | undefined {
  if (el.type !== "Text" || !Array.isArray(el.props.runs) || el.props.runs.length === 0) {
    return undefined;
  }
  const rawRuns = el.props.runs as readonly RawTextRun[];
  const type = typographyForPaint(el, canvasWidth);
  const rawLines = type.lines && type.lines.length > 0 ? type.lines : joinRawTextRuns(rawRuns).split("\n");
  const reveal = clampReveal(el.props.reveal);
  const lines = reveal !== undefined && reveal < 1 ? sliceStringLinesByReveal(rawLines, reveal) : rawLines;
  const lineRuns = sliceTextRunsByLines(rawRuns, lines);

  const htmlLines: string[] = [];
  for (const runs of lineRuns) {
    let lineHtml = "";
    for (const run of runs) {
      const styleObj: Record<string, unknown> = {};
      if (run.color !== undefined) styleObj.color = run.color;
      if (run.fontWeight !== undefined) styleObj.fontWeight = run.fontWeight;
      if (run.fontStyle !== undefined) styleObj.fontStyle = run.fontStyle;
      if (run.fontSize !== undefined) styleObj.fontSize = run.fontSize;
      if (run.fontFamily !== undefined) styleObj.fontFamily = run.fontFamily;
      if (run.opacity !== undefined) styleObj.opacity = run.opacity;
      if (run.baseline === "sub") {
        styleObj.verticalAlign = "sub";
        if (styleObj.fontSize === undefined) styleObj.fontSize = "0.75em";
      } else if (run.baseline === "super") {
        styleObj.verticalAlign = "super";
        if (styleObj.fontSize === undefined) styleObj.fontSize = "0.75em";
      }
      const styleStr = css(styleObj);
      const escaped = escapeHtml(run.text);
      lineHtml += styleStr
        ? `<span style="${escapeAttr(styleStr, requirePurification)}">${escaped}</span>`
        : escaped;
    }
    htmlLines.push(lineHtml);
  }
  return htmlLines.join("<br>");
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function layoutStyle(layout: MediaLayout | undefined, parent?: MediaLayout): string {
  if (!layout) return "";
  const left = parent ? layout.x - parent.x : layout.x;
  const top = parent ? layout.y - parent.y : layout.y;
  return `position:absolute;left:${left}px;top:${top}px;width:${layout.width}px;height:${layout.height}px;box-sizing:border-box`;
}

const ATTR_ESCAPE_TEST = /[&<>"'`]/;
const BACKTICK_RE = /`/g;

function escapeAttr(value: string, requirePurification?: PurificationObserver): string {
  // A late accessor can return a value different from a preceding type guard.
  // Only the actual primitive string passed to our escaper is certified.
  if (typeof value !== "string") {
    requirePurification?.();
    return escapeHtml(value).replace(BACKTICK_RE, "&#96;");
  }
  if (!ATTR_ESCAPE_TEST.test(value)) return value;
  return escapeHtml(value).replace(BACKTICK_RE, "&#96;");
}

function textTag(el: MediaElement): string {
  const variant = el.props.variant;
  if (variant === "display" || variant === "title") return "h1";
  if (variant === "caption" || variant === "label") return "span";
  return "p";
}

function tagName(el: MediaElement, namespace: MarkupNamespace, requirePurification: PurificationObserver): string {
  if (namespace !== "html") requirePurification?.();
  if (el.type === "Text") return textTag(el);
  if (namespace === "svg" && el.type === "Html") return "g";
  const vector = VECTOR_TAG[el.type];
  if (vector) {
    requirePurification?.();
    return vector;
  }
  const primitiveType = el.type;
  const primitive = PRIMITIVE_TAG[primitiveType];
  if (primitive) {
    if (requirePurification && !ESCAPED_PRIMITIVES.has(primitiveType)) requirePurification();
    return primitive;
  }
  if (namespace === "svg" && el.type === "div") return "g";
  // Capture the tag that will actually be emitted. Style/accessor evaluation
  // below may mutate el.type, so checking its later value cannot certify it.
  const tag = el.type;
  if (requirePurification && tag !== "div") requirePurification();
  return tag;
}

function vectorTransform(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const t = value as Record<string, unknown>;
  const x = num(t.x) ?? 0;
  const y = num(t.y) ?? 0;
  const scale = num(t.scale);
  const scaleX = num(t.scaleX) ?? scale ?? 1;
  const scaleY = num(t.scaleY) ?? scale ?? 1;
  const rotate = num(t.rotate) ?? 0;
  const originX = num(t.originX) ?? 0;
  const originY = num(t.originY) ?? 0;
  const parts: string[] = [];
  if (x !== 0 || y !== 0) parts.push(`translate(${x} ${y})`);
  // Rotate and scale both pivot on the origin, matching the DisplayList matrix
  // (translate · origin · rotate · scale · −origin).
  const pivots = (rotate !== 0 || scaleX !== 1 || scaleY !== 1) && (originX !== 0 || originY !== 0);
  if (pivots) parts.push(`translate(${originX} ${originY})`);
  if (rotate !== 0) parts.push(`rotate(${rotate})`);
  if (scaleX !== 1 || scaleY !== 1) parts.push(`scale(${scaleX} ${scaleY})`);
  if (pivots) parts.push(`translate(${-originX} ${-originY})`);
  return parts.join(" ") || undefined;
}

function definitionRef(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length === 0) return undefined;
  if (value === "none" || value.startsWith("url(")) return value;
  return `url(#${value.replace(/^#/, "")})`;
}

const PAINT_DEF_TYPES = new Set([
  "VectorLinearGradient",
  "VectorRadialGradient",
  "VectorPattern",
  "VectorFilter",
  "VectorMask",
  "VectorClip",
]);

/** Ids of paint servers declared in this vector, not in a nested vector. */
function paintDefinitionIds(root: MediaElement): ReadonlySet<string> {
  const ids = new Set<string>();
  const visit = (child: MediaChild): void => {
    if (child == null || child === false || child === true) return;
    if (typeof child === "string" || typeof child === "number") return;
    if (Array.isArray(child)) {
      for (const item of child) visit(item);
      return;
    }
    if (!isMediaElement(child) || child.type === "Vector") return;
    if (PAINT_DEF_TYPES.has(child.type) && typeof child.props.id === "string" && child.props.id.length > 0) {
      ids.add(child.props.id.replace(/^#/, ""));
    }
    for (const nested of child.children) visit(nested);
  };
  for (const child of root.children) visit(child);
  return ids;
}

/** Bare fill/stroke that names a def in this vector. Colors and url() stay put. */
function paintDefinitionRef(value: string, defs: ReadonlySet<string> | undefined): string | undefined {
  if (defs === undefined || defs.size === 0 || value.startsWith("url(")) return undefined;
  if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) return undefined;
  if (/^(?:rgb|hsl)a?\(/i.test(value)) return undefined;
  const id = value.replace(/^#/, "");
  return defs.has(id) ? `url(#${id})` : undefined;
}

function viewBoxValue(el: MediaElement): string {
  const viewBox = el.props.viewBox;
  if (viewBox && typeof viewBox === "object" && !Array.isArray(viewBox)) {
    const box = viewBox as Record<string, unknown>;
    const values = [num(box.x), num(box.y), num(box.width), num(box.height)];
    if (values.every((value) => value !== undefined)) return values.join(" ");
  }
  const width = el.layout?.width ?? num(el.props.width) ?? 1920;
  const height = el.layout?.height ?? num(el.props.height) ?? 1080;
  return `0 0 ${width} ${height}`;
}

function preserveAspectRatio(fit: unknown): string {
  if (fit === "cover") return "xMidYMid slice";
  if (fit === "fill") return "none";
  return "xMidYMid meet";
}

function collectClass(props: MediaElement["props"]): string | undefined {
  const c1 = typeof props.class === "string" && props.class.length > 0 ? props.class : undefined;
  const c2 = typeof props.className === "string" && props.className.length > 0 ? props.className : undefined;
  if (c1 && c2) return `${c1} ${c2}`;
  return c1 ?? c2;
}

function serializeAttrs(
  el: MediaElement,
  namespace: MarkupNamespace,
  parentLayout: MediaLayout | undefined,
  canvasWidth: number,
  isRoot: boolean,
  requirePurification: PurificationObserver,
  paintDefs: ReadonlySet<string> | undefined,
): string {
  const parts: string[] = [];
  const cls = collectClass(el.props);
  if (cls) parts.push(`class="${escapeAttr(cls, requirePurification)}"`);
  if (typeof el.props.id === "string" && el.props.id) {
    const id = el.props.id;
    const serializedId = escapeAttr(id, requirePurification);
    if (requirePurification && !escapedId(serializedId)) requirePurification();
    parts.push(`id="${serializedId}"`);
  }
  if (typeof el.props.entity === "string" && el.props.entity) {
    parts.push(`data-si-entity="${escapeAttr(el.props.entity, requirePurification)}"`);
  }
  if (typeof el.props.sourceRef === "string" && el.props.sourceRef) {
    parts.push(`data-si-source-ref="${escapeAttr(el.props.sourceRef, requirePurification)}"`);
  }
  if (el.props.semantic?.origin && typeof el.props.semantic.origin.file === "string") {
    parts.push(`data-si-origin="${escapeAttr(JSON.stringify(el.props.semantic.origin), requirePurification)}"`);
  }
  if (PRIMITIVE_TAG[el.type] || VECTOR_TAG[el.type]) {
    parts.push(`data-si-primitive="${escapeAttr(el.type, requirePurification)}"`);
  }

  if (el.type === "Vector") {
    requirePurification?.();
    parts.push('xmlns="http://www.w3.org/2000/svg"');
    parts.push(`viewBox="${escapeAttr(viewBoxValue(el))}"`);
    parts.push(`preserveAspectRatio="${escapeAttr(typeof el.props.preserveAspectRatio === "string" ? el.props.preserveAspectRatio : preserveAspectRatio(el.props.fit))}"`);
    if (el.layout) {
      parts.push(`width="${el.layout.width}"`);
      parts.push(`height="${el.layout.height}"`);
    }
  }
  if (el.type === "VectorViewport") {
    if (el.props.viewBox !== undefined) parts.push(`viewBox="${escapeAttr(viewBoxValue(el))}"`);
    parts.push(`preserveAspectRatio="${escapeAttr(typeof el.props.preserveAspectRatio === "string" ? el.props.preserveAspectRatio : preserveAspectRatio(el.props.fit))}"`);
  }
  if (el.type === "VectorImage") {
    if (typeof el.props.preserveAspectRatio === "string") {
      parts.push(`preserveAspectRatio="${escapeAttr(el.props.preserveAspectRatio)}"`);
    } else if (el.props.fit !== undefined) {
      parts.push(`preserveAspectRatio="${escapeAttr(preserveAspectRatio(el.props.fit))}"`);
    }
  }
  const transform = vectorTransform(el.props.transform);
  if (transform) { requirePurification?.(); parts.push(`transform="${escapeAttr(transform)}"`); }
  const rawSvg = namespace === "svg" && !VECTOR_TAG[el.type] && el.type !== "Vector";
  const mask = rawSvg && typeof el.props.mask === "string" ? el.props.mask : definitionRef(el.props.mask);
  if (mask) { requirePurification?.(); parts.push(`mask="${escapeAttr(mask)}"`); }
  const clip = rawSvg && typeof el.props.clip === "string" ? el.props.clip : definitionRef(el.props.clip);
  if (clip) { requirePurification?.(); parts.push(`${rawSvg ? "clip" : "clip-path"}="${escapeAttr(clip)}"`); }
  const filter = rawSvg && typeof el.props.filter === "string" ? el.props.filter : definitionRef(el.props.filter);
  if (filter) { requirePurification?.(); parts.push(`filter="${escapeAttr(filter)}"`); }
  let trimSuppressedStrokeDash = false;
  let trimSuppressedStrokeOpacity = false;
  let trimEmittedPathLength = false;
  if (
    namespace === "svg" &&
    (el.type === "VectorPath" || el.type === "path") &&
    el.props.strokeDasharray === undefined &&
    el.props["stroke-dasharray"] === undefined
  ) {
    const rawTrimStart = num(el.props.trimStart);
    const rawTrimEnd = num(el.props.trimEnd);
    const rawTrimOffset = num(el.props.trimOffset);
    if (rawTrimStart !== undefined || rawTrimEnd !== undefined || rawTrimOffset !== undefined) {
      requirePurification?.();
      const start = Math.max(0, Math.min(1, rawTrimStart ?? 0));
      const end = Math.max(0, Math.min(1, rawTrimEnd ?? 1));
      const offset = rawTrimOffset ?? 0;
      const lo = Math.min(start, end);
      const hi = Math.max(start, end);
      const visible = Math.max(0, hi - lo);
      const pathLen = num(el.props.pathLength);
      const scale = pathLen !== undefined && pathLen > 0 ? pathLen : 1;
      if (pathLen === undefined) {
        parts.push('pathLength="1"');
        trimEmittedPathLength = true;
      }
      if (visible <= 1e-6) {
        parts.push(`stroke-dasharray="0 ${fmtTrim(2 * scale)}"`);
        parts.push('stroke-dashoffset="0"');
        parts.push('stroke-opacity="0"');
        trimSuppressedStrokeDash = true;
        trimSuppressedStrokeOpacity = true;
      } else if (visible < 1 - 1e-6) {
        const s = (((lo + offset) % 1) + 1) % 1;
        if (s + visible <= 1 + 1e-9) {
          const gap = 2;
          const period = visible + gap;
          const dashOffset = s <= 1e-9 ? 0 : period - s;
          parts.push(`stroke-dasharray="${fmtTrim(visible * scale)} ${fmtTrim(gap * scale)}"`);
          parts.push(`stroke-dashoffset="${fmtTrim(dashOffset * scale)}"`);
        } else {
          const gap = Math.max(0, 1 - visible);
          const dashOffset = ((1 - s) % 1 + 1) % 1;
          parts.push(`stroke-dasharray="${fmtTrim(visible * scale)} ${fmtTrim(gap * scale)}"`);
          parts.push(`stroke-dashoffset="${fmtTrim(dashOffset * scale)}"`);
        }
        trimSuppressedStrokeDash = true;
      }
    }
  }
  if (el.type === "VectorMask" && typeof el.props.mode === "string") {
    requirePurification?.();
    parts.push(`mask-type="${escapeAttr(el.props.mode)}"`);
  }
  if (el.type === "VectorText" || el.type === "VectorRun") {
    requirePurification?.();
    if (typeof el.props.family === "string") parts.push(`font-family="${escapeAttr(el.props.family)}"`);
    if (typeof el.props.size === "number" || typeof el.props.size === "string") parts.push(`font-size="${escapeAttr(String(el.props.size))}"`);
    if (typeof el.props.weight === "number" || typeof el.props.weight === "string") {
      parts.push(`font-weight="${escapeAttr(String(el.props.weight))}"`);
    }
    if (typeof el.props.anchor === "string") parts.push(`text-anchor="${escapeAttr(el.props.anchor)}"`);
    if (typeof el.props.styleName === "string") parts.push(`font-style="${escapeAttr(el.props.styleName)}"`);
    if (
      el.type === "VectorText" &&
      el.props["xml:space"] === undefined &&
      el.children.some((c) => isMediaElement(c) && c.type === "VectorRun")
    ) {
      parts.push('xml:space="preserve"');
    }
  }

  const motion = isMotionResult(el.props.motion) ? el.props.motion : undefined;
  const svgOpacityAttr = namespace === "svg" && el.props.opacity !== undefined && !motion;
  if (svgOpacityAttr) {
    parts.push(`opacity="${escapeAttr(String(el.props.opacity), requirePurification)}"`);
  }
  let authored = "";
  if (!svgOpacityAttr && el.props.opacity !== undefined) {
    authored = `opacity:${el.props.opacity}`;
  }
  if (namespace === "svg" && typeof el.props.whiteSpace === "string") {
    authored = authored ? `${authored};white-space:${el.props.whiteSpace}` : `white-space:${el.props.whiteSpace}`;
  }
  if (el.props.blendMode !== undefined) {
    authored = authored ? `${authored};mix-blend-mode:${el.props.blendMode}` : `mix-blend-mode:${el.props.blendMode}`;
  }
  const inlineStyle = serializeStyle(el.props.style);
  if (inlineStyle) {
    authored = authored ? `${authored};${inlineStyle}` : inlineStyle;
  }

  let stylePrefix = "";
  if (typeof el.props.overflow === "string") {
    stylePrefix = `overflow:${el.props.overflow}`;
  }
  if (typeof el.props.border === "string") {
    stylePrefix = stylePrefix ? `${stylePrefix};border:${el.props.border}` : `border:${el.props.border}`;
  }
  if (typeof el.props.radius === "number" || typeof el.props.radius === "string") {
    const r = el.props.radius;
    const decl = `border-radius:${typeof r === "number" ? `${r}px` : r}`;
    stylePrefix = stylePrefix ? `${stylePrefix};${decl}` : decl;
  }
  if (typeof el.props.color === "string" && el.type === "Text") {
    const decl = `color:${el.props.color}`;
    stylePrefix = stylePrefix ? `${stylePrefix};${decl}` : decl;
  }
  if (el.type === "Fill") {
    const bg = fillBackground(el);
    if (bg) {
      const decl = `background:${bg}`;
      stylePrefix = stylePrefix ? `${stylePrefix};${decl}` : decl;
    }
  }
  if (typeof el.props.fill === "string" && PRIMITIVE_TAG[el.type]) {
    const decl = `background:${el.props.fill}`;
    stylePrefix = stylePrefix ? `${stylePrefix};${decl}` : decl;
  }
  if (typeof el.props.origin === "string" && el.props.origin && !motion?.origin) {
    const decl = `transform-origin:${el.props.origin}`;
    stylePrefix = stylePrefix ? `${stylePrefix};${decl}` : decl;
  }
  if (namespace === "html" && el.props.shadow && typeof el.props.shadow === "object") {
    const sh = el.props.shadow as { color?: unknown; offsetX?: unknown; offsetY?: unknown; blur?: unknown; inset?: unknown };
    if (typeof sh.color === "string" && typeof sh.blur === "number" && Number.isFinite(sh.blur)) {
      const ox = typeof sh.offsetX === "number" && Number.isFinite(sh.offsetX) ? sh.offsetX : 0;
      const oy = typeof sh.offsetY === "number" && Number.isFinite(sh.offsetY) ? sh.offsetY : 0;
      const insetPrefix = sh.inset === true ? "inset " : "";
      const decl = `box-shadow:${insetPrefix}${ox}px ${oy}px ${Math.max(0, sh.blur)}px ${sh.color}`;
      stylePrefix = stylePrefix ? `${stylePrefix};${decl}` : decl;
    }
  }
  if (namespace === "html" && el.props.mask != null) {
    const rawMask = el.props.mask;
    const d = typeof rawMask === "string"
      ? rawMask.trim()
      : (typeof rawMask === "object" && typeof (rawMask as { d?: unknown }).d === "string" ? ((rawMask as { d: string }).d).trim() : "");
    const fillRule = typeof rawMask === "object" && (rawMask as { fillRule?: unknown }).fillRule === "evenodd" ? "evenodd, " : "";
    if (d) {
      const decl = `clip-path:path(${fillRule}'${d.replace(/'/g, "")}')`;
      stylePrefix = stylePrefix ? `${stylePrefix};${decl}` : decl;
    }
  }

  let styleStr = stylePrefix;
  const lay = namespace === "html" || (el.type === "Vector" && !isRoot)
    ? layoutStyle(el.layout, parentLayout)
    : "";
  if (lay) styleStr = styleStr ? `${styleStr};${lay}` : lay;
  const tp = textPaintStyle(el, canvasWidth);
  if (tp) styleStr = styleStr ? `${styleStr};${tp}` : tp;
  const cp = codeRootPaintStyle(el);
  if (cp) styleStr = styleStr ? `${styleStr};${cp}` : cp;
  const finalAuthored = motion ? composeWithMotion(authored, motion) : authored;
  if (finalAuthored) styleStr = styleStr ? `${styleStr};${finalAuthored}` : finalAuthored;
  if (styleStr) {
    parts.push(`style="${escapeAttr(styleStr, requirePurification)}"`);
  }

  const props = el.props;
  const skipSet = namespace === "svg" ? VECTOR_SKIP_ATTR : SKIP_ATTR;
  for (const key in props) {
    if (!Object.prototype.hasOwnProperty.call(props, key)) continue;
    const value = props[key];
    // Raw SVG tags carry SVG attributes, not the typed Vector props with the
    // same names. In particular, a pattern's viewBox must survive import.
    const rawSvgViewportAttr = (rawSvg || el.type === "VectorPattern") && (key === "viewBox" || key === "preserveAspectRatio");
    if (el.type === "VectorFilter" && key === "space") continue;
    if (trimSuppressedStrokeDash && (key === "strokeDashoffset" || key === "stroke-dashoffset")) continue;
    if (trimSuppressedStrokeOpacity && (key === "strokeOpacity" || key === "stroke-opacity")) continue;
    if (trimEmittedPathLength && key === "pathLength") continue;
    if ((!rawSvgViewportAttr && skipSet.has(key)) || key === "id") continue;
    if (el.type === "Vector" && (key === "width" || key === "height")) continue;
    if (value == null || value === false) continue;
    if (namespace === "svg" && key === "points" && Array.isArray(value)) {
      if (requirePurification && !escapedAttributeName("points")) requirePurification();
      parts.push(`points="${escapeAttr(formatVectorPoints(value as VectorPointsValue), requirePurification)}"`);
      continue;
    }
    if (typeof value === "object") continue;
    const painted = (key === "fill" || key === "stroke") && typeof value === "string"
      ? paintDefinitionRef(value, paintDefs) ?? value
      : value;
    const attr = namespace === "svg" ? (SVG_ATTR[key] ?? key) : key === "className" ? "class" : key;
    if (requirePurification && !escapedAttributeName(attr)) requirePurification();
    if (painted === true) {
      parts.push(namespace === "svg" ? `${attr}="true"` : attr);
      continue;
    }
    parts.push(`${attr}="${escapeAttr(String(painted), requirePurification)}"`);
  }
  return parts.length ? ` ${parts.join(" ")}` : "";
}

function lowerChild(
  child: MediaChild,
  namespace: MarkupNamespace,
  parent: MediaElement | undefined,
  canvasWidth: number,
  requirePurification: PurificationObserver,
  paintDefs: ReadonlySet<string> | undefined,
): string {
  if (child === null || child === undefined || child === false || child === true) {
    return "";
  }
  if (typeof child === "number") return escapeHtml(String(child));
  if (typeof child === "string") return escapeHtml(child);
  if (Array.isArray(child)) return serializeChildren(child, namespace, parent, canvasWidth, requirePurification, paintDefs);
  if (isMediaElement(child)) return serialize(child, namespace, parent, canvasWidth, false, requirePurification, paintDefs);
  return "";
}

/** Arrays contribute ordered children, never caller-owned aggregation methods. */
function serializeChildren(
  children: readonly MediaChild[],
  namespace: MarkupNamespace,
  parent: MediaElement | undefined,
  canvasWidth: number,
  requirePurification: PurificationObserver,
  paintDefs: ReadonlySet<string> | undefined,
): string {
  let html = "";
  for (let index = 0; index < children.length; index++) {
    if (index in children) html += lowerChild(children[index], namespace, parent, canvasWidth, requirePurification, paintDefs);
  }
  return html;
}

function fillBackground(el: MediaElement): string {
  const gradient = el.props.gradient;
  if (gradient && typeof gradient === "object" && !Array.isArray(gradient)) {
    const g = gradient as {
      kind?: string;
      at?: string;
      size?: string;
      angle?: number | string;
      stops?: string[];
    };
    const stops = Array.isArray(g.stops) ? g.stops.join(", ") : "";
    if (g.kind === "radial") {
      const size = g.size ? `${g.size} ` : "";
      return `radial-gradient(ellipse ${size}at ${g.at ?? "50% 50%"}, ${stops})`;
    }
    const angle = typeof g.angle === "number" ? `${g.angle}deg` : g.angle ?? "180deg";
    return `linear-gradient(${angle}, ${stops})`;
  }
  if (typeof el.props.color === "string") return el.props.color;
  if (typeof el.props.fill === "string") return el.props.fill;
  return "";
}

function serializeImage(el: MediaElement, attrs: string): string {
  const src = typeof el.props.src === "string" ? el.props.src : "";
  const fit = typeof el.props.fit === "string" ? el.props.fit : "cover";
  const { rasterWidth, rasterHeight } = el.props;
  if (typeof rasterWidth === "number" && typeof rasterHeight === "number") {
    const alt = typeof el.props.alt === "string" ? el.props.alt : "";
    const label = alt ? `role="img" aria-label="${escapeAttr(alt)}"` : 'aria-hidden="true"';
    return `<div${attrs}><canvas data-superimg-raster="${escapeAttr(src)}" width="${rasterWidth}" height="${rasterHeight}" ${label} style="width:100%;height:100%;display:block;image-rendering:pixelated"></canvas></div>`;
  }
  const kb = el.props.kenBurns;
  const kbObj =
    typeof kb === "number"
      ? { progress: kb }
      : kb && typeof kb === "object"
        ? (kb as {
            progress: number;
            zoomFrom?: number;
            zoomTo?: number;
            overlay?: string;
            position?: string;
            overflow?: number;
          })
        : undefined;
  if (kbObj) {
    const t = Math.max(0, Math.min(1, kbObj.progress));
    const zoomFrom = kbObj.zoomFrom ?? 1;
    const zoomTo = kbObj.zoomTo ?? 1.1;
    const zoom = zoomFrom + (zoomTo - zoomFrom) * t;
    const overflow = kbObj.overflow ?? 50;
    const overlay = kbObj.overlay ?? (typeof el.props.overlay === "string" ? el.props.overlay : "rgba(0,0,0,0.5)");
    const position = kbObj.position ?? "center";
    const bg = css({
      position: "absolute",
      inset: -overflow,
      backgroundImage: `url(${src})`,
      backgroundSize: "cover",
      backgroundPosition: position,
      transform: `scale(${zoom})`,
      transformOrigin:
        typeof el.props.origin === "string" && el.props.origin
          ? el.props.origin
          : "center center",
    });
    const over = css({ position: "absolute", inset: 0, background: overlay });
    return `<div${attrs}><div style="${escapeAttr(bg)}"></div><div style="${escapeAttr(over)}"></div></div>`;
  }
  const alt = typeof el.props.alt === "string" ? el.props.alt : "";
  const imgStyle = css({ width: "100%", height: "100%", objectFit: fit, display: "block", ...(el.props.pixelArt === true ? { imageRendering: "pixelated" } : {}) });
  return `<div${attrs}><img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}" style="${escapeAttr(imgStyle)}" /></div>`;
}

function serializePlate(el: MediaElement, attrs: string): string {
  const src = typeof el.props.src === "string" ? el.props.src : "";
  const fit = typeof el.props.fit === "string" ? el.props.fit : "cover";
  const style = css({
    width: "100%",
    height: "100%",
    backgroundRepeat: "no-repeat",
    backgroundSize: fit === "contain" ? "contain" : "cover",
  });
  return `<div${attrs} data-superimg-plate="${escapeAttr(src)}" style="${escapeAttr(style)}"></div>`;
}

function serializeVideo(el: MediaElement, attrs: string): string {
  if (typeof el.props.html === "string") {
    return `<div${attrs}>${el.props.html}</div>`;
  }
  const src = typeof el.props.src === "string" ? el.props.src : "";
  const fit = typeof el.props.fit === "string" ? el.props.fit : "cover";
  const style = css({ width: "100%", height: "100%", objectFit: fit, display: "block" });
  return `<div${attrs}><video src="${escapeAttr(src)}" style="${escapeAttr(style)}" playsinline muted></video></div>`;
}

export interface StructuredCodeLowerHelpers {
  readonly escapeAttr: (value: string, req?: PurificationObserver) => string;
  readonly escapeHtml: (value: string) => string;
  readonly escapedId: (value: string) => boolean;
  readonly req: PurificationObserver;
}

export type StructuredCodeSerializer = (
  el: MediaElement,
  attrs: string,
  box: MediaLayout | undefined,
  helpers: StructuredCodeLowerHelpers,
) => string;

const CODE_SERIALIZER_SYM = Symbol.for("@foxworth/superimg/structured-code-serializer");
let localCodeSerializer: StructuredCodeSerializer | undefined;

export function registerStructuredCodeSerializer(fn: StructuredCodeSerializer): void {
  localCodeSerializer = fn;
  (globalThis as Record<symbol, unknown>)[CODE_SERIALIZER_SYM] = fn;
}

function resolveCodeSerializer(): StructuredCodeSerializer | undefined {
  return localCodeSerializer ?? ((globalThis as Record<symbol, unknown>)[CODE_SERIALIZER_SYM] as StructuredCodeSerializer | undefined);
}

function fmtTrim(n: number): string {
  const rounded = Math.round(n * 1e6) / 1e6;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

/**
 * Rewrite `feather` props inside a Vector subtree into deduplicated `<filter><feGaussianBlur/></filter>`
 * definitions so both HTML/DOM (`lower`) and standalone SVG/PNG (`lowerSvg`) render soft edges identically.
 */
function lowerVectorFeathers(root: MediaElement): MediaElement {
  const filters = new Map<string, number>();

  function rewriteNode(node: MediaElement): MediaElement {
    let changed = false;
    const nextChildren = node.children.map((child) => {
      if (!isMediaElement(child) || child.type === "Vector") return child;
      const rewritten = rewriteNode(child);
      if (rewritten !== child) changed = true;
      return rewritten;
    });
    const feather = num(node.props.feather);
    const needsFeather =
      feather !== undefined &&
      feather > 0 &&
      node !== root &&
      node.props.filter === undefined;
    if (!needsFeather && !changed) return node;
    const nextProps = needsFeather
      ? (() => {
          const rounded = Math.round(feather * 1000) / 1000;
          const id = `si-feather-${String(rounded).replace(".", "_")}`;
          filters.set(id, rounded);
          const { feather: _f, ...rest } = node.props;
          return { ...rest, filter: id };
        })()
      : node.props;
    return { ...node, props: nextProps, children: changed ? nextChildren : node.children };
  }

  const rewritten = rewriteNode(root);
  if (filters.size === 0) return root;

  const filterElements: MediaElement[] = [];
  for (const [id, stdDeviation] of filters) {
    filterElements.push(
      h(
        "VectorFilter",
        { id, x: "-50%", y: "-50%", width: "200%", height: "200%" },
        h("VectorGaussianBlur", { stdDeviation }),
      ),
    );
  }
  const defsEl = h("VectorDefs", {}, ...filterElements);
  return { ...rewritten, children: [defsEl, ...rewritten.children] };
}

function serialize(
  el: MediaElement,
  parentNamespace: MarkupNamespace,
  parent: MediaElement | undefined,
  canvasWidth: number,
  isRoot: boolean,
  requirePurification: PurificationObserver,
  inheritedPaintDefs?: ReadonlySet<string>,
): string {
  if (el.type === "Vector") {
    el = lowerScreenFilters(el, vectorTransform);
    el = lowerVectorFeathers(el);
  }
  const namespace: MarkupNamespace = el.type === "Vector" ? "svg" : parentNamespace;
  const paintDefs = el.type === "Vector" ? paintDefinitionIds(el) : inheritedPaintDefs;
  const tag = tagName(el, namespace, requirePurification);
  const attrs = serializeAttrs(el, namespace, parent?.layout, canvasWidth, isRoot, requirePurification, paintDefs);
  if (el.type === "Image") { requirePurification?.(); return serializeImage(el, attrs); }
  if (el.type === "Video") { requirePurification?.(); return serializeVideo(el, attrs); }
  if (el.type === "Plate") { requirePurification?.(); return serializePlate(el, attrs); }
  if (el.type === "Html" && typeof el.props.html === "string") {
    requirePurification?.();
    return `<${tag}${attrs}>${el.props.html}</${tag}>`;
  }
  if (el.type === "Code" && isStructuredCodeProps(el.props)) {
    const codeLower = resolveCodeSerializer();
    if (codeLower) {
      return codeLower(el, attrs, el.layout, { escapeAttr, escapeHtml, escapedId, req: requirePurification });
    }
    return `<div${attrs} data-si-error="STRUCTURED_CODE_LOWERER_UNREGISTERED">${escapeHtml(typeof el.props.code === "string" ? el.props.code : "")}</div>`;
  }
  const explicitText =
    namespace === "html"
      ? serializeTextRunsHtml(el, canvasWidth, requirePurification) ?? laidOutTextHtml(el, canvasWidth, requirePurification)
      : undefined;
  const childNamespace = namespace === "svg" && el.type === "foreignObject" ? "html" : namespace;
  const inner = explicitText ?? serializeChildren(revealChildren(el), childNamespace, el, canvasWidth, requirePurification, paintDefs);
  if (namespace === "html" && HTML_VOID.has(tag.toLowerCase()) && !inner) {
    return `<${tag}${attrs}>`;
  }
  return `<${tag}${attrs}>${inner}</${tag}>`;
}

/**
 * Lower a semantic render tree to an HTML or SVG string.
 */
export function lower(node: MediaNode, options: LowerOptions | "html" | "svg" = "html"): string {
  assertMediaElement(node, "lower()");
  const opts: LowerOptions = typeof options === "string" ? { medium: options } : options;
  const medium = opts.medium ?? "html";
  const canvasWidth = opts.width ?? 1920;
  let purificationReported = false;
  const requirePurification = opts.onPurificationRequired || opts.onSerializationComplete ? () => {
    if (purificationReported) return;
    purificationReported = true;
    opts.onPurificationRequired?.();
  } : undefined;
  const laidOut = layoutTree(node, {
    ...(opts.width !== undefined ? { width: opts.width } : {}),
    ...(opts.height !== undefined ? { height: opts.height } : {}),
    ...(opts.measurer !== undefined ? { measurer: opts.measurer } : {}),
  });
  const html = serialize(laidOut, medium, undefined, canvasWidth, true, requirePurification);
  opts.onSerializationComplete?.(!purificationReported);
  return html;
}

/** Already-laid-out Vector subtree as real SVG. `lowerSvg` supplies absolute x/y. */
export function lowerLaidOutVector(el: MediaElement, canvasWidth: number): string {
  const { x: _x, y: _y, ...props } = el.props;
  return serialize({ ...el, props }, "svg", undefined, canvasWidth, true, undefined);
}
