import { IDENTITY, multiply, transformMatrix, vectorViewMatrix, type Matrix } from "./vector-geometry.js";
import { svgNumbers, nonFiniteVectorAttributes } from "./vector-numbers.js";
import { formatVectorPoints, type VectorPointsValue } from "./vector.js";
import { collectSceneSnapshots } from "./scene.js";
//! Walk a laid-out media tree for inspect / spatial semantics.

import type { MediaChild, MediaElement, MediaLayout, MediaNode } from "./node-types.js";
import type { MediaOriginRef } from "../scene-types.js";
import { layoutTree, layoutInfo, PRIMITIVE_TYPES, type LayoutOptions } from "./layout.js";
import { typographyForPaint } from "./typography.js";
import { isMediaElement } from "./h.js";
import { bounds as pathBounds } from "../svg/bezier.js";
import { inheritedVectorStyle, vectorTextContent, vectorTextMetrics, type VectorInheritedStyle } from "./vector-typography.js";
import type { TextMeasurer } from "../svg/measure.js";

export interface TreeMotionSample {
  x: number;
  y: number;
  scale: number;
  rotate: number;
  opacity: number;
  phase: string;
}

export type TreeNamespace = "html" | "svg";

export interface TreeBounds extends MediaLayout {
  /** True when bounds come from sampled path/text geometry. */
  estimated?: boolean;
}

export interface TreePaint {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  vectorEffect?: "none" | "non-scaling-stroke";
  opacity?: number;
  fillOpacity?: number;
  complex?: boolean;
}

export interface TreeGeometry {
  kind: "path";
  d: string;
  valid: boolean;
  error?: string;
}

export interface TreeRelations {
  mask?: string;
  clip?: string;
  filter?: string;
  references: readonly string[];
}

export interface TreeNodeSemantics {
  id?: string;
  entity?: string;
  sourceRef?: string;
  origin?: MediaOriginRef;
  tag: string;
  role?: string;
  /** Author-declared semantic role (`el.props.semantic?.role`, e.g. `"decorative"`, `"diegetic"`, `"surface"`). */
  semanticRole?: string;
  text?: string;
  layout?: MediaLayout;
  color?: string;
  childCount: number;
  motion?: TreeMotionSample;
  path?: string;
  parentPath?: string;
  depth?: number;
  namespace?: TreeNamespace;
  directText?: string;
  bounds?: TreeBounds;
  paint?: TreePaint;
  geometry?: TreeGeometry;
  relations?: TreeRelations;
  /** Lightweight non-reversible fingerprint for opaque Html overlays (used to distinguish reusable slots from identity flicker). */
  contentHash?: string;
  /** Sampled pixel artwork fingerprint for temporal heuristics, independent of slot identity. */
  rasterHash?: string;
  opaque?: boolean;
  opaqueAcknowledged?: boolean;
  /** True when the container explicitly opted into empty frames (`optional: true`). */
  optional?: boolean;
  vectorCheck?: { hidden: boolean; invalidAttributes?: readonly string[]; viewport?: MediaLayout };
  /** False when this Text used the 0.55em width heuristic. */
  metricsExact?: boolean;
  fontFamily?: string;
  typography?: { fontSize: number; fontFamily: string; fontWeight: number; metricsSource: "font" | "heuristic"; anchor?: string; dominantBaseline?: string };
  spatial?: { bounds: MediaLayout; supported: boolean; clip?: MediaLayout; hidden: boolean };
  textGeometry?: { lines: readonly { text: string; bounds: MediaLayout }[]; content: MediaLayout; parentContent: MediaLayout; constraints: { width: boolean; height: boolean }; metrics: "font" | "heuristic"; flow: readonly { stack: string; item: string }[]; supported: boolean; clipped: boolean; transient: boolean };
  layoutRole?: "root" | "flow" | "layer";
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function mapPoint(matrix: Matrix, x: number, y: number): { x: number; y: number } {
  return {
    x: matrix.a * x + matrix.c * y + matrix.e,
    y: matrix.b * x + matrix.d * y + matrix.f,
  };
}

function mapBounds(bounds: TreeBounds, matrix: Matrix): TreeBounds {
  const points = [
    mapPoint(matrix, bounds.x, bounds.y),
    mapPoint(matrix, bounds.x + bounds.width, bounds.y),
    mapPoint(matrix, bounds.x, bounds.y + bounds.height),
    mapPoint(matrix, bounds.x + bounds.width, bounds.y + bounds.height),
  ];
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...ys);
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
    ...(bounds.estimated ? { estimated: true } : {}),
  };
}

function mergeBounds(values: readonly (TreeBounds | undefined)[]): TreeBounds | undefined {
  const bounds = values.filter((value): value is TreeBounds => value !== undefined);
  if (bounds.length === 0) return undefined;
  const minX = Math.min(...bounds.map((value) => value.x));
  const minY = Math.min(...bounds.map((value) => value.y));
  const maxX = Math.max(...bounds.map((value) => value.x + value.width));
  const maxY = Math.max(...bounds.map((value) => value.y + value.height));
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
    ...(bounds.some((value) => value.estimated) ? { estimated: true } : {}),
  };
}

function isMotionResult(value: unknown): value is TreeMotionSample & { style: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { style?: unknown }).style === "string" &&
    typeof (value as { x?: unknown }).x === "number" &&
    typeof (value as { y?: unknown }).y === "number" &&
    typeof (value as { scale?: unknown }).scale === "number" &&
    typeof (value as { rotate?: unknown }).rotate === "number" &&
    typeof (value as { opacity?: unknown }).opacity === "number" &&
    typeof (value as { phase?: unknown }).phase === "string"
  );
}

function childText(el: MediaElement): string {
  const parts: string[] = [];
  const walk = (child: MediaChild): void => {
    if (typeof child === "string" || typeof child === "number") parts.push(String(child));
    else if (Array.isArray(child)) child.forEach(walk);
    else if (isMediaElement(child)) child.children.forEach(walk);
  };
  el.children.forEach(walk);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

function directText(el: MediaElement): string {
  const parts: string[] = [];
  const collectStrings = (children: readonly MediaChild[]): void => {
    for (const child of children) {
      if (typeof child === "string" || typeof child === "number") parts.push(String(child));
      else if (Array.isArray(child)) collectStrings(child);
    }
  };
  collectStrings(el.children);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

function colorOf(el: MediaElement): string | undefined {
  if (typeof el.props.color === "string") return el.props.color;
  if (typeof el.props.fill === "string") return el.props.fill;
  const style = el.props.style;
  if (style && typeof style === "object" && !Array.isArray(style)) {
    const color = (style as Record<string, unknown>).color;
    if (typeof color === "string") return color;
  }
  return undefined;
}

function visibleChildCount(el: MediaElement): number {
  let count = 0;
  const countChildren = (children: readonly MediaChild[]): void => {
    for (const child of children) {
      if (isMediaElement(child)) count += 1;
      else if (typeof child === "string" && child.trim()) count += 1;
      else if (typeof child === "number") count += 1;
      else if (Array.isArray(child)) countChildren(child);
    }
  };
  countChildren(el.children);
  return count;
}

function paintOf(el: MediaElement): TreePaint | undefined {
  const strokeWidth = num(el.props.strokeWidth);
  const style = el.props.style;
  const styleObject = style && typeof style === "object" && !Array.isArray(style) ? style as Record<string, unknown> : undefined;
  const motion = el.props.motion && typeof el.props.motion === "object" ? el.props.motion as unknown as Record<string, unknown> : undefined;
  const styleOpacity = typeof style === "string" ? /(?:^|;)\s*opacity\s*:\s*(\d*\.?\d+)\s*(?:;|$)/i.exec(style)?.[1] : undefined;
  const objectOpacity = typeof styleObject?.opacity === "string" && /^\d*\.?\d+$/.test(styleObject.opacity) ? Number(styleObject.opacity) : num(styleObject?.opacity);
  const authoredOpacity = num(el.props.opacity) ?? objectOpacity ?? (styleOpacity === undefined ? undefined : Number(styleOpacity));
  const motionOpacity = num(motion?.opacity);
  const opacity = authoredOpacity === undefined ? motionOpacity : authoredOpacity * (motionOpacity ?? 1);
  const paint: TreePaint = {
    ...(el.type === "Fill" && typeof el.props.color === "string" ? { fill: el.props.color } : {}),
    ...(el.type === "Code" && typeof el.props.background === "string" ? { fill: el.props.background } : {}),
    ...(typeof el.props.fill === "string" ? { fill: el.props.fill } : {}),
    ...(typeof el.props.stroke === "string" ? { stroke: el.props.stroke } : {}),
    ...(strokeWidth !== undefined ? { strokeWidth } : {}),
    ...(el.props.vectorEffect === "none" || el.props.vectorEffect === "non-scaling-stroke"
      ? { vectorEffect: el.props.vectorEffect } : {}),
    ...(opacity !== undefined ? { opacity } : {}),
    ...(el.type === "Fill" && el.props.gradient !== undefined ? { complex: true } : {}),
    ...((styleObject?.background !== undefined || styleObject?.backgroundColor !== undefined || typeof style === "string" && /(?:^|;)\s*background(?:-color)?\s*:/i.test(style)) ? { complex: true } : {}),
    ...((styleObject?.opacity !== undefined && objectOpacity === undefined || typeof style === "string" && /(?:^|;)\s*opacity\s*:/i.test(style) && styleOpacity === undefined) ? { complex: true } : {}),
  };
  return Object.keys(paint).length > 0 ? paint : undefined;
}

function referenceId(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length === 0) return undefined;
  if (value === "none") return undefined;
  const match = /^url\(\s*(['"]?)#([^\s)'"]+)\1\s*\)$/.exec(value);
  return (match?.[2] ?? value.replace(/^#/, "")) || undefined;
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function relationsOf(el: MediaElement): TreeRelations | undefined {
  const mask = referenceId(el.props.mask);
  const clip = referenceId(el.props.clip ?? el.props.clipPath ?? el.props["clip-path"]);
  const filter = referenceId(el.props.filter);
  const paintRefs = [el.props.fill, el.props.stroke].flatMap(value =>
    typeof value === "string" && /^url\(\s*['"]?#/.test(value) ? [referenceId(value)] : []);
  const references = [...new Set([mask, clip, filter, ...paintRefs].filter((value): value is string => value !== undefined))];
  if (references.length === 0) return undefined;
  return {
    ...(mask ? { mask } : {}),
    ...(clip ? { clip } : {}),
    ...(filter ? { filter } : {}),
    references,
  };
}

function pathGeometry(el: MediaElement): { geometry: TreeGeometry; bounds?: TreeBounds } | undefined {
  if (el.type !== "VectorPath" && el.type !== "path") return undefined;
  const d = typeof el.props.d === "string" ? el.props.d : "";
  if (!d.trim()) {
    return { geometry: { kind: "path", d, valid: false, error: "Path data is empty" } };
  }
  try {
    const bounds = pathBounds(d);
    return {
      geometry: { kind: "path", d, valid: true },
      bounds: { ...bounds, estimated: true },
    };
  } catch (error) {
    return {
      geometry: {
        kind: "path",
        d,
        valid: false,
        error: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

function vectorShapeBounds(el: MediaElement): TreeBounds | undefined {
  const tag = el.type.toLowerCase().replace(/^vector/, "");
  const n = (key: string) => num(el.props[key]) ?? 0;
  if (tag === "circle" || tag === "ellipse") {
    const rx = n(tag === "circle" ? "r" : "rx");
    const ry = n(tag === "circle" ? "r" : "ry");
    if (rx < 0 || ry < 0) return undefined;
    return { x: n("cx") - rx, y: n("cy") - ry, width: rx * 2, height: ry * 2 };
  }
  if (tag === "rect" || tag === "image") {
    const width = num(el.props.width), height = num(el.props.height);
    if (width !== undefined && height !== undefined) return { x: n("x"), y: n("y"), width, height };
  }
  if (tag === "line") {
    return { x: Math.min(n("x1"), n("x2")), y: Math.min(n("y1"), n("y2")), width: Math.abs(n("x1") - n("x2")), height: Math.abs(n("y1") - n("y2")) };
  }
  if ((tag === "polyline" || tag === "polygon") && el.props.points !== undefined) {
    const raw = el.props.points;
    const values = svgNumbers(typeof raw === "string" ? raw : formatVectorPoints(raw as VectorPointsValue));
    if (values.length < 2 || values.length % 2 || !values.every(Number.isFinite)) return undefined;
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (let i = 0; i < values.length; i += 2) {
      left = Math.min(left, values[i]!);
      top = Math.min(top, values[i + 1]!);
      right = Math.max(right, values[i]!);
      bottom = Math.max(bottom, values[i + 1]!);
    }
    return { x: left, y: top, width: right - left, height: bottom - top };
  }
  return undefined;
}

function opaqueVectorBounds(el: MediaElement): TreeBounds | undefined {
  if (el.type !== "Html") return undefined;
  const x = num(el.props.x) ?? 0;
  const y = num(el.props.y) ?? 0;
  const width = num(el.props.width);
  const height = num(el.props.height);
  return width !== undefined && height !== undefined ? { x, y, width, height } : undefined;
}

interface CollectContext {
  namespace: TreeNamespace;
  matrix: Matrix;
  path: string;
  parentPath?: string;
  depth: number;
  canvasWidth: number;
  measurer?: TextMeasurer;
  vectorStyle?: VectorInheritedStyle;
  dx?: number;
  dy?: number;
  supported?: boolean;
  hidden?: boolean;
  clip?: MediaLayout;
  /** Collected `VectorClip` / `clipPath` local-space bounds keyed by id (populated for `measureVectorBounds`). */
  clipDefs?: ReadonlyMap<string, TreeBounds>;
  /** Active SVG clip rect in mapped viewport coordinates (populated when `applyVectorClip` is true). */
  vectorClip?: TreeBounds;
  applyVectorClip?: boolean;
  /** Expand stroked SVG shape/path bounds by half strokeWidth (used by `measureVectorBounds`). */
  includeStroke?: boolean;
  flow?: readonly { stack: string; item: string }[];
  layoutRole?: "root" | "flow" | "layer";
  transient?: boolean;
  parentConstraints?: { width: boolean; height: boolean };
}

function translated(box: MediaLayout, x: number, y: number): MediaLayout {
  return { ...box, x: box.x + x, y: box.y + y };
}
function intersection(a: MediaLayout, b: MediaLayout): MediaLayout {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  return { x, y, width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x), height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y) };
}
function htmlTransform(el: MediaElement): { x: number; y: number; supported: boolean } {
  if (el.props.class !== undefined || el.props.className !== undefined) return { x: 0, y: 0, supported: false };
  const style = el.props.style;
  let raw: unknown;
  if (typeof style === "string") {
    if (/(?:^|;)\s*(?:clip-path|mask|filter|overflow-x|overflow-y)\s*:/i.test(style)) return { x: 0, y: 0, supported: false };
    raw = /(?:^|;)\s*transform\s*:\s*([^;]+)/i.exec(style)?.[1];
  }
  else if (style && typeof style === "object" && !Array.isArray(style)) {
    const s = style as Record<string, unknown>;
    if (s.clipPath !== undefined || s.mask !== undefined || s.filter !== undefined || s.overflowX !== undefined || s.overflowY !== undefined) return { x: 0, y: 0, supported: false };
    raw = s.transform;
  }
  else if (Array.isArray(style)) return { x: 0, y: 0, supported: false };
  const motion = el.props.motion;
  let x = 0, y = 0;
  if (motion && typeof motion === "object") {
    const m = motion as unknown as Record<string, unknown>;
    if ((num(m.scale) ?? 1) !== 1 || (num(m.rotate) ?? 0) !== 0 || (num(m.blur) ?? 0) !== 0 || (typeof m.style === "string" && (/(?:matrix|skew|perspective|filter\s*:)/i.test(m.style) || /transform\s*:/i.test(m.style) && (typeof m.x !== "number" || typeof m.y !== "number")))) return { x, y, supported: false };
    x += num(m.x) ?? 0; y += num(m.y) ?? 0;
  }
  if (raw === undefined || raw === "none") return { x, y, supported: el.props.transform === undefined };
  if (typeof raw !== "string") return { x, y, supported: false };
  const rest = raw.replace(/translate(?:X|Y)?\(\s*-?(?:\d+(?:\.\d+)?|\.\d+)px(?:\s*,\s*-?(?:\d+(?:\.\d+)?|\.\d+)px)?\s*\)/g, match => {
    const values = [...match.matchAll(/(-?(?:\d+(?:\.\d+)?|\.\d+))px/g)].map(m => Number(m[1]));
    if (match.startsWith("translateY")) y += values[0] ?? 0;
    else { x += values[0] ?? 0; y += values[1] ?? 0; }
    return "";
  }).replace(/scale\(1(?:\.0+)?\)|rotate\(0(?:\.0+)?deg\)/g, "").trim();
  return { x, y, supported: rest.length === 0 && el.props.transform === undefined };
}

function collect(
  el: MediaElement,
  out: TreeNodeSemantics[],
  context: CollectContext,
): TreeBounds | undefined {
  const namespace: TreeNamespace = el.type === "Vector" ? "svg" : context.namespace;
  const vectorTransform = namespace === "svg" ? transformMatrix(el.props.transform) : IDENTITY;
  const vectorPlacement = multiply({ ...IDENTITY, e: context.dx ?? 0, f: context.dy ?? 0 }, vectorTransform);
  const matrix = el.type === "Vector"
    ? multiply(vectorPlacement, vectorViewMatrix(el))
    : el.type === "VectorViewport"
      ? multiply(context.matrix, multiply(vectorTransform, vectorViewMatrix(el)))
      : namespace === "svg"
      ? multiply(context.matrix, vectorTransform)
      : context.matrix;
  const motionRaw = el.props.motion ?? el.props.style;
  const vectorStyle = namespace === "svg" ? inheritedVectorStyle(el, context.vectorStyle) : undefined;
  const vectorMetrics = vectorStyle ? vectorTextMetrics(el, vectorStyle, context.measurer) : undefined;
  const text = namespace === "svg" ? vectorTextContent(el) : childText(el);
  const direct = directText(el);
  const invalidAttributes = namespace === "svg" ? nonFiniteVectorAttributes(el.props) : [];
  const path = invalidAttributes.length ? undefined : pathGeometry(el);
  const localBounds = path?.bounds ?? vectorShapeBounds(el) ?? vectorMetrics?.bounds ?? opaqueVectorBounds(el);
  const relations = relationsOf(el);
  let activeVectorClip = context.vectorClip;
  if (context.applyVectorClip && namespace === "svg" && relations?.clip && context.clipDefs) {
    const defBounds = context.clipDefs.get(relations.clip);
    if (defBounds) {
      const mappedClip = mapBounds(defBounds, matrix);
      activeVectorClip = activeVectorClip ? intersection(activeVectorClip, mappedClip) : mappedClip;
    }
  }
  const strokeValue = (typeof el.props.stroke === "string" ? el.props.stroke : vectorStyle?.stroke)?.trim();
  const hasStroke = Boolean(
    strokeValue &&
    strokeValue.toLowerCase() !== "none" &&
    strokeValue.toLowerCase() !== "transparent",
  );
  const strokeWidth = hasStroke
    ? (num(el.props.strokeWidth) ?? num(el.props["stroke-width"]) ?? vectorStyle?.strokeWidth ?? 1)
    : 0;
  const strokePad = context.includeStroke && namespace === "svg" && strokeWidth > 0 ? strokeWidth / 2 : 0;
  const nonScalingStroke =
    el.props.vectorEffect === "non-scaling-stroke" || el.props["vector-effect"] === "non-scaling-stroke";
  const paddedLocalBounds =
    localBounds && strokePad > 0 && !nonScalingStroke
      ? {
          x: localBounds.x - strokePad,
          y: localBounds.y - strokePad,
          width: localBounds.width + strokePad * 2,
          height: localBounds.height + strokePad * 2,
          ...(localBounds.estimated ? { estimated: true } : {}),
        }
      : localBounds;
  let ownBounds = namespace === "svg" && paddedLocalBounds
    ? mapBounds(paddedLocalBounds, matrix)
    : el.layout
      ? { ...el.layout }
      : undefined;
  if (ownBounds && strokePad > 0 && nonScalingStroke) {
    ownBounds = {
      x: ownBounds.x - strokePad,
      y: ownBounds.y - strokePad,
      width: ownBounds.width + strokePad * 2,
      height: ownBounds.height + strokePad * 2,
      ...(ownBounds.estimated ? { estimated: true } : {}),
    };
  }
  if (context.applyVectorClip && namespace === "svg" && ownBounds && activeVectorClip) {
    const clipped = intersection(ownBounds, activeVectorClip);
    ownBounds = clipped.width > 0 && clipped.height > 0
      ? { ...clipped, ...(ownBounds.estimated ? { estimated: true } : {}) }
      : undefined;
  }
  const paint = paintOf(el);
  if (vectorStyle && paint) {
    if (vectorStyle.fill !== undefined) paint.fill = vectorStyle.fill;
    if (vectorStyle.opacity !== undefined) paint.opacity = vectorStyle.opacity;
  }
  const color = vectorMetrics ? vectorStyle?.fill ?? "#000000" : colorOf(el);
  const typography = el.type === "Text" ? typographyForPaint(el, context.canvasWidth) : undefined;
  const transform = namespace === "html" ? htmlTransform(el) : { x: 0, y: 0, supported: false };
  const dx = (context.dx ?? 0) + transform.x, dy = (context.dy ?? 0) + transform.y;
  const supported = context.supported !== false && transform.supported;
  const motion = isMotionResult(el.props.motion) ? el.props.motion : undefined;
  const transient = context.transient === true || (el.props.motion !== undefined && motion?.phase !== "steady");
  const styleObject = el.props.style && typeof el.props.style === "object" && !Array.isArray(el.props.style) ? el.props.style as Record<string, unknown> : undefined;
  const styleString = typeof el.props.style === "string" ? el.props.style : "";
  const hidden = context.hidden === true || el.props.opacity === 0 || motion?.opacity === 0 || styleObject?.opacity === 0 || styleObject?.display === "none" || styleObject?.visibility === "hidden" || /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0*)?)\s*(?:;|$)/i.test(styleString);
  const spatialBox = namespace === "html" && el.layout ? translated(el.layout, dx, dy) : undefined;
  const styleOverflow = typeof el.props.style === "string" ? /(?:^|;)\s*overflow\s*:\s*(hidden|clip)\b/i.exec(el.props.style)?.[1] : styleObject?.overflow;
  const overflow = el.props.overflow ?? styleOverflow;
  const geometrySupported = supported && (overflow === undefined || overflow === "visible" || overflow === "hidden" || overflow === "clip");
  const clip = (overflow === "hidden" || overflow === "clip") && spatialBox ? (context.clip ? intersection(context.clip, spatialBox) : spatialBox) : context.clip;
  const info = layoutInfo(el);
  const parentContent = info && translated(info.parentContent, context.dx ?? 0, context.dy ?? 0);
  const lines = typography && spatialBox ? (typography.lines ?? []).map((text, i) => {
    const width = typography.lineWidths?.[i] ?? spatialBox.width;
    const x = typography.textAlign === "center" ? spatialBox.x + (spatialBox.width - width) / 2 : typography.textAlign === "right" ? spatialBox.x + spatialBox.width - width : spatialBox.x;
    return { text, bounds: { x, y: spatialBox.y + i * typography.fontSize * typography.lineHeight, width, height: typography.fontSize * typography.lineHeight } };
  }) : undefined;
  const textContent = lines?.length ? mergeBounds(lines.map(line => line.bounds)) : spatialBox;
  const viewport = el.type === "Vector" && el.layout
    ? mapBounds(el.layout, vectorPlacement)
    : el.type === "VectorViewport"
      ? mapBounds({ x: num(el.props.x) ?? 0, y: num(el.props.y) ?? 0, width: num(el.props.width) ?? 0, height: num(el.props.height) ?? 0 },
        multiply(context.matrix, vectorTransform))
      : undefined;
  const node: TreeNodeSemantics = {
    tag: el.type,
    childCount: visibleChildCount(el),
    path: context.path,
    depth: context.depth,
    namespace,
    ...(namespace === "html" ? { layoutRole: context.layoutRole ?? "root" } : {}),
    ...(context.parentPath !== undefined ? { parentPath: context.parentPath } : {}),
    ...(typeof el.props.id === "string" ? { id: el.props.id } : {}),
    ...(typeof el.props.entity === "string" && el.props.entity ? { entity: el.props.entity } : {}),
    ...(typeof el.props.sourceRef === "string" && el.props.sourceRef ? { sourceRef: el.props.sourceRef } : {}),
    ...(el.props.semantic?.origin && typeof el.props.semantic.origin.file === "string" ? { origin: el.props.semantic.origin } : {}),
    ...(typeof el.props.semantic?.role === "string" && el.props.semantic.role.trim() ? { semanticRole: el.props.semantic.role.trim() } : {}),
    ...(PRIMITIVE_TYPES.has(el.type) ? { role: el.type } : {}),
    ...(text ? { text } : {}),
    ...(direct ? { directText: direct } : {}),
    ...(el.layout ? { layout: el.layout } : {}),
    ...(ownBounds ? { bounds: ownBounds } : {}),
    ...(color ? { color } : {}),
    ...(paint ? { paint } : {}),
    ...(vectorMetrics ? { metricsExact: vectorMetrics.metricsExact, fontFamily: vectorMetrics.typography.fontFamily, typography: vectorMetrics.typography, paint: { ...paint, ...(vectorMetrics.complexRuns ? { complex: true } : {}), ...(vectorStyle?.stroke ? { stroke: vectorStyle.stroke } : {}), ...(vectorStyle?.strokeWidth !== undefined ? { strokeWidth: vectorStyle.strokeWidth } : {}), fill: color!, opacity: vectorStyle?.opacity ?? 1, ...(vectorStyle?.fillOpacity !== undefined ? { fillOpacity: vectorStyle.fillOpacity } : {}) } } : {}),
    ...(typography ? { metricsExact: typography.metricsExact ?? false, fontFamily: typography.fontFamily, typography: { fontSize: typography.fontSize, fontFamily: typography.fontFamily, fontWeight: typography.fontWeight, metricsSource: typography.metricsExact ? "font" as const : "heuristic" as const } } : {}),
    ...(spatialBox ? { spatial: { bounds: spatialBox, supported: geometrySupported, hidden, ...(clip ? { clip } : {}) } } : {}),
    ...(lines && textContent && parentContent ? { textGeometry: { lines, content: textContent, parentContent, constraints: context.parentConstraints ?? { width: false, height: false }, metrics: typography?.metricsExact ? "font" as const : "heuristic" as const, flow: context.flow ?? [], supported: geometrySupported, clipped: clip !== undefined, transient } } : {}),
    ...(path ? { geometry: path.geometry } : {}),
    ...(relations ? { relations } : {}),
    ...(el.type === "Image" && el.props.pixelArt === true &&
      typeof el.props.src === "string" && el.props.src.startsWith("data:image/png;base64,")
      ? { rasterHash: fnv1aHex(el.props.src) }
      : {}),
    ...(el.type === "Html"
      ? {
          opaque: true,
          ...(el.props.opaque === true ? { opaqueAcknowledged: true } : {}),
          ...(typeof el.props.html === "string" ? { contentHash: fnv1aHex(el.props.html) } : {}),
        }
      : {}),
    ...(el.props.optional === true || el.props.allowEmpty === true ? { optional: true } : {}),
    ...(namespace === "svg" ? { vectorCheck: { hidden, ...(invalidAttributes.length ? { invalidAttributes } : {}), ...(viewport ? { viewport } : {}) } } : {}),
    ...(typography?.metricsExact === false
      ? { metricsExact: false as const, fontFamily: typography.fontFamily }
      : {}),
    ...(isMotionResult(motionRaw)
      ? {
          motion: {
            x: motionRaw.x,
            y: motionRaw.y,
            scale: motionRaw.scale,
            rotate: motionRaw.rotate,
            opacity: motionRaw.opacity,
            phase: motionRaw.phase,
          },
        }
      : {}),
  };
  out.push(node);

  const childBounds: (TreeBounds | undefined)[] = [];
  for (let index = 0; index < el.children.length; index++) {
    const child = el.children[index];
    if (!isMediaElement(child)) continue;
    childBounds.push(collect(child, out, {
      namespace: namespace === "svg" && el.type === "foreignObject" ? "html" : namespace,
      matrix,
      path: `${context.path}.${index}`,
      parentPath: context.path,
      depth: context.depth + 1,
      canvasWidth: context.canvasWidth,
      dx, dy, supported: geometrySupported, hidden, transient,
      ...(clip ? { clip } : {}),
      ...(context.clipDefs ? { clipDefs: context.clipDefs } : {}),
      ...(activeVectorClip ? { vectorClip: activeVectorClip } : {}),
      ...(context.applyVectorClip ? { applyVectorClip: true } : {}),
      ...(context.includeStroke ? { includeStroke: true } : {}),
      flow: el.type === "Stack" ? [...(context.flow ?? []), { stack: context.path, item: `${context.path}.${index}` }] : context.flow ?? [],
      layoutRole: el.type === "Stack" ? "flow" : "layer",
      parentConstraints: { width: num(el.props.width) !== undefined || el.props.width === "fill", height: num(el.props.height) !== undefined || el.props.height === "fill" },
      ...(context.measurer ? { measurer: context.measurer } : {}),
      ...(vectorStyle ? { vectorStyle } : {}),
    }));
  }

  if (!node.bounds && namespace === "svg") {
    const merged = mergeBounds(childBounds);
    if (merged) node.bounds = merged;
  }
  return node.bounds;
}

export interface MeasureVectorBoundsOptions {
  /** Reference viewport width in px when measuring a standalone SVG fragment (default 1920). */
  readonly width?: number;
  /** Reference viewport height in px when measuring a standalone SVG fragment (default 1080). */
  readonly height?: number;
  /** Optional text measurer for `VectorText` / `VectorRun` elements. */
  readonly measurer?: TextMeasurer;
}

const UNPAINTED_VECTOR_CONTAINERS = new Set([
  "VectorDefs",
  "VectorClip",
  "VectorMask",
  "defs",
  "clipPath",
  "mask",
]);

function collectClipLocalBounds(
  el: MediaElement,
  matrix: Matrix,
  measurer?: TextMeasurer,
): TreeBounds | undefined {
  const localMatrix = multiply(matrix, transformMatrix(el.props.transform));
  const invalidAttributes = nonFiniteVectorAttributes(el.props);
  const path = invalidAttributes.length ? undefined : pathGeometry(el);
  const local = path?.bounds ?? vectorShapeBounds(el) ?? opaqueVectorBounds(el);
  const boxes: (TreeBounds | undefined)[] = [];
  if (local) boxes.push(mapBounds(local, localMatrix));
  for (const child of el.children) {
    if (!isMediaElement(child)) continue;
    boxes.push(collectClipLocalBounds(child, localMatrix, measurer));
  }
  return mergeBounds(boxes);
}

function collectVectorClipDefs(
  el: MediaElement,
  out: Map<string, TreeBounds>,
  measurer?: TextMeasurer,
): void {
  if ((el.type === "VectorClip" || el.type === "clipPath") && typeof el.props.id === "string" && el.props.id) {
    const childBoxes: (TreeBounds | undefined)[] = [];
    for (const child of el.children) {
      if (!isMediaElement(child)) continue;
      childBoxes.push(collectClipLocalBounds(child, IDENTITY, measurer));
    }
    const merged = mergeBounds(childBoxes);
    if (merged) out.set(el.props.id, merged);
    return;
  }
  for (const child of el.children) {
    if (isMediaElement(child)) collectVectorClipDefs(child, out, measurer);
  }
}

/**
 * Measure the composed axis-aligned bounding box of a typed `Vector` / `vector.*`
 * element or array of children, honoring SVG transforms, `clipPath` intersections,
 * `opacity: 0` / hidden subtrees, and excluding definition containers (`defs`, `clipPath`, `mask`).
 */
export function measureVectorBounds(
  node: MediaChild,
  options: MeasureVectorBoundsOptions = {},
): TreeBounds | undefined {
  const width = options.width ?? 1920;
  const height = options.height ?? 1080;
  const root: MediaNode =
    isMediaElement(node) &&
    (node.type === "Vector" || (PRIMITIVE_TYPES.has(node.type) && !node.type.startsWith("Vector")))
      ? node
      : ({
          $$typeof: "@foxworth/superimg/element",
          type: "Vector",
          props: { width, height, viewBox: { x: 0, y: 0, width, height } },
          children: Array.isArray(node) ? node : [node],
        } as MediaNode);
  const laid = layoutTree(root, {
    width,
    height,
    ...(options.measurer ? { measurer: options.measurer } : {}),
  });
  const clipDefs = new Map<string, TreeBounds>();
  if (isMediaElement(laid)) collectVectorClipDefs(laid, clipDefs, options.measurer);
  const nodes: TreeNodeSemantics[] = [];
  collect(laid, nodes, {
    namespace: "html",
    matrix: IDENTITY,
    path: "0",
    depth: 0,
    canvasWidth: width,
    includeStroke: true,
    ...(options.measurer ? { measurer: options.measurer } : {}),
    ...(clipDefs.size > 0 ? { clipDefs, applyVectorClip: true } : {}),
  });
  const boxes: TreeBounds[] = [];
  for (const item of nodes) {
    if (item.namespace !== "svg") continue;
    if (item.tag === "Vector" || item.tag === "VectorGroup" || item.tag === "g" || item.tag === "VectorViewport") {
      continue;
    }
    if (UNPAINTED_VECTOR_CONTAINERS.has(item.tag)) continue;
    if (item.vectorCheck?.hidden || item.paint?.opacity === 0) continue;
    const inUnpaintedAncestor = nodes.some(
      (ancestor) =>
        ancestor.path !== undefined &&
        item.path?.startsWith(`${ancestor.path}.`) &&
        (UNPAINTED_VECTOR_CONTAINERS.has(ancestor.tag) ||
          ancestor.vectorCheck?.hidden ||
          ancestor.paint?.opacity === 0),
    );
    if (inUnpaintedAncestor) continue;
    if (item.bounds && item.bounds.width >= 0 && item.bounds.height >= 0) boxes.push(item.bounds);
  }
  return mergeBounds(boxes);
}

export function walkMediaTree(
  node: MediaNode,
  canvas?: LayoutOptions,
): TreeNodeSemantics[] {
  const laid = layoutTree(node, canvas);
  const width = canvas?.width ?? (isMediaElement(node) ? num(node.props.width) : undefined) ?? 1920;
  const out: TreeNodeSemantics[] = [];
  collect(laid, out, { namespace: "html", matrix: IDENTITY, path: "0", depth: 0, canvasWidth: width, ...(canvas?.measurer ? { measurer: canvas.measurer } : {}) });
  for (const packet of collectSceneSnapshots(laid)) {
    for (const instance of packet.instances) out.push({
      id: instance.id, tag: "Instance", role: "instance", childCount: packet.parts.filter(p => p.instanceId === instance.id).length,
      bounds: instance.bounds, path: instance.id, parentPath: packet.sceneId,
    });
  }
  return out;
}
