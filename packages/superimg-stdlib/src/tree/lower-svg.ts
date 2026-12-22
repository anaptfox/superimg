//! Layout-aware media tree → real SVG. Browser-only nodes are omitted; `needsBrowser` reports them.

import type { TextMeasurer } from "../svg/measure.js";
import { assertMediaElement, isMediaElement } from "./h.js";
import { layoutTree } from "./layout.js";
import { clampReveal, lowerLaidOutVector, sliceStringLinesByReveal } from "./lower.js";
import type { MediaChild, MediaElement, MediaLayout, MediaNode } from "./node-types.js";
import { DEFAULT_TEXT_COLOR } from "./primitives.js";
import {
  isStructuredCodeProps,
  type CodePathOverlay,
  type CodeRectOverlay,
  type CodeRun,
  type StructuredCodeProps,
} from "./structured-code.js";
import {
  fmt,
  isPlainColor,
  resolvePaint,
  type ResolvedPaint,
  type SvgMotion,
} from "./svg-paint.js";
import { typographyForPaint } from "./typography.js";
import { clampBoxRadius, joinRawTextRuns, sliceTextRunsByLines, type NormalizedTextRun, type RawTextRun } from "./text-runs.js";

const GROUP_TYPES = new Set(["Frame", "Stack", "Safe", "Spacer"]);

export interface LowerSvgOptions {
  width?: number;
  height?: number;
  measurer?: TextMeasurer;
  /** Plain color only. Gradients and images stay on the browser path. */
  background?: string;
}

interface SvgState {
  defs: string[];
  seq: number;
  vectorSeq: number;
  /** Definition IDs already emitted by earlier `Vector()` subtrees in this document. */
  vectorIds: Set<string>;
  canvasWidth: number;
  measurer?: TextMeasurer;
}

function finite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

// XML 1.0 forbids C0 control characters except TAB (0x09), LF (0x0A), and CR (0x0D).
const XML_INVALID_CTRL = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

function escapeText(value: string): string {
  return value
    .replace(XML_INVALID_CTRL, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeAttr(value: string): string {
  return escapeText(value).replaceAll('"', "&quot;");
}

function boxOf(el: MediaElement): MediaLayout {
  return el.layout ?? { x: 0, y: 0, width: 0, height: 0 };
}

function nextId(state: SvgState, prefix: string): string {
  state.seq += 1;
  return `${prefix}-${state.seq}`;
}

function resolvePad(pad: unknown): { top: number; right: number; bottom: number; left: number } {
  if (typeof pad === "number" && Number.isFinite(pad)) {
    return { top: pad, right: pad, bottom: pad, left: pad };
  }
  if (pad && typeof pad === "object") {
    const p = pad as Record<string, unknown>;
    const x = finite(p.x) ?? 0;
    const y = finite(p.y) ?? 0;
    return {
      top: finite(p.top) ?? y,
      right: finite(p.right) ?? x,
      bottom: finite(p.bottom) ?? y,
      left: finite(p.left) ?? x,
    };
  }
  return { top: 0, right: 0, bottom: 0, left: 0 };
}

function childText(el: MediaElement): string {
  const parts: string[] = [];
  const walk = (child: MediaChild): void => {
    if (typeof child === "string" || typeof child === "number") parts.push(String(child));
    else if (Array.isArray(child)) child.forEach(walk);
    else if (isMediaElement(child)) child.children.forEach(walk);
  };
  el.children.forEach(walk);
  return parts.join("");
}

function motionTransform(motion: SvgMotion, box: MediaLayout): string {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const translate = `translate(${fmt(motion.x)} ${fmt(motion.y)})`;
  const rotate = `rotate(${fmt(motion.rotate)} ${fmt(cx)} ${fmt(cy)})`;
  if (Math.abs(motion.scale - 1) < 1e-4) return `${translate} ${rotate} scale(1)`;
  return `${translate} ${rotate} translate(${fmt(cx)} ${fmt(cy)}) scale(${fmt(motion.scale)}) translate(${fmt(-cx)} ${fmt(-cy)})`;
}

function opacityValue(paint: ResolvedPaint): number | undefined {
  if (paint.motion) return paint.motion.opacity;
  return paint.opacity;
}

function pushClip(state: SvgState, box: MediaLayout, radius: number | undefined): string {
  const id = nextId(state, "si-clip");
  const clamped = clampBoxRadius(radius, box.width, box.height);
  const rounded = clamped !== undefined
    ? ` rx="${fmt(clamped)}" ry="${fmt(clamped)}"`
    : "";
  state.defs.push(
    `<clipPath id="${id}"><rect x="${fmt(box.x)}" y="${fmt(box.y)}" width="${fmt(box.width)}" height="${fmt(box.height)}"${rounded}/></clipPath>`,
  );
  return id;
}

function pushGradient(state: SvgState, paint: ResolvedPaint): string | undefined {
  const gradient = paint.gradient;
  if (!gradient) return undefined;
  const id = nextId(state, "si-grad");
  const stops = gradient.stops
    .map((stop) => `<stop offset="${stop.offset}" stop-color="${escapeAttr(stop.color)}"/>`)
    .join("");
  if (gradient.kind === "linear") {
    state.defs.push(
      `<linearGradient id="${id}" gradientUnits="objectBoundingBox" x1="${fmt(gradient.x1)}" y1="${fmt(gradient.y1)}" x2="${fmt(gradient.x2)}" y2="${fmt(gradient.y2)}">${stops}</linearGradient>`,
    );
  } else {
    state.defs.push(
      `<radialGradient id="${id}" gradientUnits="objectBoundingBox" cx="${fmt(gradient.cx)}" cy="${fmt(gradient.cy)}" r="${fmt(gradient.r)}">${stops}</radialGradient>`,
    );
  }
  return id;
}

function rectAttrs(box: MediaLayout, radius: number | undefined): string {
  const width = Math.max(0, box.width);
  const height = Math.max(0, box.height);
  const parts = [
    `x="${fmt(box.x)}"`,
    `y="${fmt(box.y)}"`,
    `width="${fmt(width)}"`,
    `height="${fmt(height)}"`,
  ];
  const clamped = clampBoxRadius(radius, width, height);
  if (clamped !== undefined) parts.push(`rx="${fmt(clamped)}"`, `ry="${fmt(clamped)}"`);
  return parts.join(" ");
}

function fillRect(box: MediaLayout, fill: string, radius: number | undefined): string {
  return `<rect ${rectAttrs(box, radius)} fill="${escapeAttr(fill)}"/>`;
}

function strokeRect(box: MediaLayout, border: { width: number; color: string }, radius: number | undefined): string {
  const inset = border.width / 2;
  const stroked: MediaLayout = {
    x: box.x + inset,
    y: box.y + inset,
    width: Math.max(0, box.width - border.width),
    height: Math.max(0, box.height - border.width),
  };
  const outer = clampBoxRadius(radius, box.width, box.height);
  const rx = outer !== undefined ? Math.max(0, outer - inset) : undefined;
  return `<rect ${rectAttrs(stroked, rx)} fill="none" stroke="${escapeAttr(border.color)}" stroke-width="${fmt(border.width)}"/>`;
}

function paintShapes(box: MediaLayout, paint: ResolvedPaint, state: SvgState): string {
  const parts: string[] = [];
  const gradientId = pushGradient(state, paint);
  const fill = gradientId ? `url(#${gradientId})` : paint.fill;
  if (fill) parts.push(fillRect(box, fill, paint.radius));
  if (paint.border) parts.push(strokeRect(box, paint.border, paint.radius));
  return parts.join("");
}

function presentation(el: MediaElement, paint: ResolvedPaint, state: SvgState, clip: boolean): string[] {
  const box = boxOf(el);
  const attrs: string[] = [];
  if (typeof el.props.id === "string" && el.props.id) attrs.push(`id="${escapeAttr(el.props.id)}"`);
  if (typeof el.props.entity === "string" && el.props.entity) {
    attrs.push(`data-si-entity="${escapeAttr(el.props.entity)}"`);
  }
  if (typeof el.props.sourceRef === "string" && el.props.sourceRef) {
    attrs.push(`data-si-source-ref="${escapeAttr(el.props.sourceRef)}"`);
  }
  if (el.props.semantic?.origin && typeof el.props.semantic.origin.file === "string") {
    attrs.push(`data-si-origin="${escapeAttr(JSON.stringify(el.props.semantic.origin))}"`);
  }
  if (paint.motion) attrs.push(`transform="${motionTransform(paint.motion, box)}"`);
  const opacity = opacityValue(paint);
  if (opacity !== undefined && Math.abs(opacity - 1) > 1e-4) attrs.push(`opacity="${fmt(opacity)}"`);
  if (paint.blendMode !== undefined && paint.blendMode !== "normal") {
    attrs.push(`style="mix-blend-mode:${escapeAttr(paint.blendMode)}"`);
  }
  if (clip) attrs.push(`clip-path="url(#${pushClip(state, box, paint.radius)})"`);
  return attrs;
}

function wrap(tag: string, attrs: string[], inner: string): string {
  const open = attrs.length ? `<${tag} ${attrs.join(" ")}>` : `<${tag}>`;
  return `${open}${inner}</${tag}>`;
}

function elementChildren(el: MediaElement, state: SvgState): string {
  let out = "";
  for (const child of el.children) {
    if (isMediaElement(child)) out += serializeNode(child, state);
  }
  return out;
}

function imageAspect(fit: unknown): string {
  if (fit === "contain") return "xMidYMid meet";
  if (fit === "fill") return "none";
  return "xMidYMid slice";
}

function verticalMetrics(
  state: SvgState,
  family: string,
  size: number,
  weight: number,
  letterSpacing: number | undefined,
): { ascent: number; descent: number } {
  if (!state.measurer) return { ascent: size * 0.8, descent: size * 0.2 };
  const measured = state.measurer.measure("Mg", {
    fontFamily: family,
    fontSize: size,
    fontWeight: weight,
    ...(letterSpacing !== undefined ? { letterSpacing } : {}),
  });
  return { ascent: measured.ascent, descent: measured.descent };
}

/** CSS half-leading. Baseline of line i is `lineTop +` this, with `lineTop = i * lineBox`. */
function baselineOffset(lineBox: number, ascent: number, descent: number): number {
  return (lineBox - (ascent + descent)) / 2 + ascent;
}

function anchorOf(align: string, box: MediaLayout): { anchor: "start" | "middle" | "end"; x: number } {
  if (align === "center" || align === "middle") return { anchor: "middle", x: box.x + box.width / 2 };
  if (align === "right" || align === "end") return { anchor: "end", x: box.x + box.width };
  return { anchor: "start", x: box.x };
}

function plainLines(lines: readonly string[], x: number, firstDy: number, advance: number): string {
  return lines.map((line, index) => {
    const dy = index === 0 ? firstDy : advance;
    return `<tspan x="${fmt(x)}" dy="${fmt(dy)}">${escapeText(line)}</tspan>`;
  }).join("");
}

function serializeRunTspan(run: NormalizedTextRun, defaultFontSize: number): string {
  const attrs: string[] = [];
  if (run.color !== undefined && isPlainColor(run.color)) attrs.push(`fill="${escapeAttr(run.color)}"`);
  if (run.fontWeight !== undefined) attrs.push(`font-weight="${Math.round(run.fontWeight)}"`);
  if (run.fontStyle !== undefined) attrs.push(`font-style="${run.fontStyle}"`);
  if (run.fontSize !== undefined) {
    attrs.push(`font-size="${fmt(run.fontSize)}"`);
  } else if (run.baseline === "sub" || run.baseline === "super") {
    attrs.push(`font-size="${fmt(defaultFontSize * 0.75)}"`);
  }
  if (run.fontFamily !== undefined) attrs.push(`font-family="${escapeAttr(run.fontFamily)}"`);
  if (run.opacity !== undefined && Math.abs(run.opacity - 1) > 1e-4) attrs.push(`opacity="${fmt(run.opacity)}"`);
  if (run.baseline === "sub" || run.baseline === "super") attrs.push(`baseline-shift="${run.baseline}"`);
  if (attrs.length === 0) return escapeText(run.text);
  return `<tspan ${attrs.join(" ")}>${escapeText(run.text)}</tspan>`;
}

function runLines(
  lineRuns: readonly (readonly NormalizedTextRun[])[],
  x: number,
  firstDy: number,
  advance: number,
  defaultFontSize: number,
): string {
  return lineRuns.map((runs, index) => {
    const dy = index === 0 ? firstDy : advance;
    const inner = runs.map((run) => serializeRunTspan(run, defaultFontSize)).join("");
    return `<tspan x="${fmt(x)}" dy="${fmt(dy)}">${inner}</tspan>`;
  }).join("");
}

function serializeText(el: MediaElement, state: SvgState): string {
  const paint = resolvePaint(el);
  const box = boxOf(el);
  const type = typographyForPaint(el, state.canvasWidth);
  const rawRuns = Array.isArray(el.props.runs) && el.props.runs.length > 0
    ? (el.props.runs as readonly RawTextRun[])
    : undefined;
  const fallbackText = rawRuns ? joinRawTextRuns(rawRuns) : childText(el);
  const rawLines = type.lines && type.lines.length > 0 ? type.lines : fallbackText.split("\n");
  const reveal = clampReveal(el.props.reveal);
  const lines = reveal !== undefined && reveal < 1
    ? sliceStringLinesByReveal(rawLines, reveal)
    : rawLines;
  const family = type.fontFamily;
  const size = type.fontSize;
  const weight = type.fontWeight;
  const color = typeof el.props.color === "string" && isPlainColor(el.props.color)
    ? el.props.color
    : DEFAULT_TEXT_COLOR;
  const { anchor, x } = anchorOf(type.textAlign, box);
  const metrics = verticalMetrics(state, family, size, weight, type.letterSpacing);
  const lineBox = type.lineHeight * size;
  const baseline = baselineOffset(lineBox, metrics.ascent, metrics.descent);
  const attrs = [
    ...presentation(el, paint, state, paint.clip),
    `y="${fmt(box.y)}"`,
    `font-family="${escapeAttr(family)}"`,
    `font-size="${fmt(size)}"`,
    `font-weight="${fmt(weight)}"`,
    `fill="${escapeAttr(color)}"`,
    `text-anchor="${anchor}"`,
    `xml:space="preserve"`,
  ];
  if (type.letterSpacing !== undefined) attrs.push(`letter-spacing="${fmt(type.letterSpacing)}"`);
  const inner = rawRuns
    ? runLines(sliceTextRunsByLines(rawRuns, lines), x, baseline, lineBox, size)
    : plainLines(lines, x, baseline, lineBox);
  return `<text ${attrs.join(" ")}>${inner}</text>`;
}

function serializeImage(el: MediaElement, state: SvgState): string {
  const paint = resolvePaint(el);
  const box = boxOf(el);
  const src = typeof el.props.src === "string" ? el.props.src : "";
  const radius = paint.radius !== undefined && paint.radius > 0 ? paint.radius : undefined;
  const clip = paint.clip || radius !== undefined;
  const image = `<image href="${escapeAttr(src)}" xlink:href="${escapeAttr(src)}" x="${fmt(box.x)}" y="${fmt(box.y)}" width="${fmt(box.width)}" height="${fmt(box.height)}" preserveAspectRatio="${imageAspect(el.props.fit)}"${el.props.pixelArt === true ? ' image-rendering="pixelated"' : ""}/>`;
  const attrs = presentation(el, paint, state, clip);
  if (attrs.length === 0) return image;
  return wrap("g", attrs, image);
}

function svgTextDecoration(underline?: boolean, strikethrough?: boolean): string | undefined {
  if (underline && strikethrough) return "underline line-through";
  if (underline) return "underline";
  if (strikethrough) return "line-through";
  return undefined;
}

function serializeCodeOverlayRect(rect: CodeRectOverlay, originX: number, originY: number): string {
  const rx = originX + rect.x;
  const ry = originY + rect.y;
  const rw = Math.max(0, rect.width);
  const rh = Math.max(0, rect.height);
  const attrs = [
    `x="${fmt(rx)}"`,
    `y="${fmt(ry)}"`,
    `width="${fmt(rw)}"`,
    `height="${fmt(rh)}"`,
  ];
  const clampedRadius = clampBoxRadius(rect.radius, rw, rh);
  if (clampedRadius !== undefined) {
    attrs.push(`rx="${fmt(clampedRadius)}"`, `ry="${fmt(clampedRadius)}"`);
  }
  attrs.push(`fill="${escapeAttr(rect.fill ?? "none")}"`);
  if (rect.stroke) {
    attrs.push(`stroke="${escapeAttr(rect.stroke)}"`, `stroke-width="${fmt(rect.strokeWidth ?? 1)}"`);
  }
  if (rect.opacity !== undefined && Math.abs(rect.opacity - 1) > 1e-4) {
    attrs.push(`opacity="${fmt(rect.opacity)}"`);
  }
  let out = `<rect ${attrs.join(" ")}/>`;
  if (rect.borderLeft && rect.borderLeft.width > 0) {
    const opAttr = rect.opacity !== undefined && Math.abs(rect.opacity - 1) > 1e-4 ? ` opacity="${fmt(rect.opacity)}"` : "";
    out += `<rect x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rect.borderLeft.width)}" height="${fmt(rh)}" fill="${escapeAttr(rect.borderLeft.color)}"${opAttr}/>`;
  }
  return out;
}

function serializeCodeOverlayPaths(
  paths: readonly CodePathOverlay[],
  originX: number,
  originY: number,
): string {
  if (paths.length === 0) return "";
  const inner = paths
    .map((p) => {
      const attrs = [
        `d="${escapeAttr(p.d)}"`,
        `fill="${escapeAttr(p.fill ?? "none")}"`,
      ];
      if (p.stroke) attrs.push(`stroke="${escapeAttr(p.stroke)}"`);
      if (p.strokeWidth !== undefined) attrs.push(`stroke-width="${fmt(p.strokeWidth)}"`);
      if (p.opacity !== undefined && Math.abs(p.opacity - 1) > 1e-4) {
        attrs.push(`opacity="${fmt(p.opacity)}"`);
      }
      return `<path ${attrs.join(" ")}/>`;
    })
    .join("");
  if (originX === 0 && originY === 0) return inner;
  return `<g transform="translate(${fmt(originX)} ${fmt(originY)})">${inner}</g>`;
}

function serializeCodeRunTspan(run: CodeRun, foreground: string): string {
  const attrs: string[] = [];
  if (run.color && run.color !== foreground) attrs.push(`fill="${escapeAttr(run.color)}"`);
  if (run.bold) attrs.push('font-weight="700"');
  if (run.italic) attrs.push('font-style="italic"');
  const deco = svgTextDecoration(run.underline, run.strikethrough);
  if (deco) attrs.push(`text-decoration="${deco}"`);
  if (run.opacity !== undefined && Math.abs(run.opacity - 1) > 1e-4) {
    attrs.push(`fill-opacity="${fmt(run.opacity)}"`);
  }
  const attrStr = attrs.length > 0 ? ` ${attrs.join(" ")}` : "";
  return `<tspan${attrStr}>${escapeText(run.text)}</tspan>`;
}

function serializeCode(el: MediaElement, state: SvgState): string {
  const paint = resolvePaint(el);
  const box = boxOf(el);
  if (!isStructuredCodeProps(el.props)) {
    const inner = paintShapes(box, paint, state);
    return wrap("g", presentation(el, paint, state, true), inner);
  }
  const props = el.props as StructuredCodeProps & Record<string, unknown>;
  const pad = resolvePad(props.pad);
  const fontSize = finite(props.fontSize) ?? 14;
  const lineHeight = finite(props.lineHeight) ?? 1.45;
  const fontWeight = Math.round(finite(props.fontWeight) ?? 400);
  const cellWidth = finite(props.cellWidth) ?? fontSize * 0.6;
  const lineBox = fontSize * lineHeight;
  const metrics = verticalMetrics(state, props.fontFamily, fontSize, fontWeight, undefined);
  const baseline = baselineOffset(lineBox, metrics.ascent, metrics.descent);

  const cam = props.camera;
  const camX = cam && finite(cam.x) !== undefined ? cam.x : 0;
  const camY = cam && finite(cam.y) !== undefined ? cam.y : 0;
  const camZoom = cam && finite(cam.zoom) !== undefined ? cam.zoom : 1;
  const hasCamera = cam !== undefined && (camX !== 0 || camY !== 0 || camZoom !== 1);
  const originX = (hasCamera ? 0 : box.x) + pad.left;
  const originY = (hasCamera ? 0 : box.y) + pad.top;

  const sceneParts: string[] = [];
  const allRects = props.rects ?? [];
  for (const r of allRects) {
    if (r.layer !== "over") sceneParts.push(serializeCodeOverlayRect(r, originX, originY));
  }
  const allPaths = props.paths ?? [];
  const underPaths = allPaths.filter((p) => p.layer !== "over");
  if (underPaths.length > 0) {
    sceneParts.push(serializeCodeOverlayPaths(underPaths, originX, originY));
  }

  if (props.gutter) {
    for (const cell of props.gutter.cells) {
      if (!cell.text) continue;
      const fill = cell.color ?? props.gutter.color;
      const op = cell.opacity ?? props.gutter.opacity;
      const opAttr = op !== undefined && Math.abs(op - 1) > 1e-4 ? ` opacity="${fmt(op)}"` : "";
      sceneParts.push(
        `<text x="${fmt(originX)}" y="${fmt(originY + cell.y + baseline)}" font-family="${escapeAttr(props.fontFamily)}" font-size="${fmt(fontSize)}" font-weight="${fontWeight}" fill="${escapeAttr(fill)}"${opAttr} xml:space="preserve">${escapeText(cell.text)}</text>`,
      );
    }
  }

  if (props.tokens && props.tokens.length > 0) {
    for (const tok of props.tokens) {
      if (tok.background) {
        const bgW = Array.from(tok.text).length * cellWidth;
        sceneParts.push(
          `<rect x="${fmt(originX + tok.x)}" y="${fmt(originY + tok.y)}" width="${fmt(bgW)}" height="${fmt(lineBox)}" fill="${escapeAttr(tok.background)}"/>`,
        );
      }
      if (!tok.text) continue;
      const tx = tok.tx ?? 0;
      const ty = tok.ty ?? 0;
      const scale = tok.scale ?? 1;
      const hasTransform = tx !== 0 || ty !== 0 || Math.abs(scale - 1) > 1e-4;
      const attrs = [
        `x="${hasTransform ? "0" : fmt(originX + tok.x)}"`,
        `y="${hasTransform ? fmt(baseline) : fmt(originY + tok.y + baseline)}"`,
        `font-family="${escapeAttr(props.fontFamily)}"`,
        `font-size="${fmt(fontSize)}"`,
        `font-weight="${tok.bold ? 700 : fontWeight}"`,
        `fill="${escapeAttr(tok.color ?? props.foreground)}"`,
      ];
      if (tok.italic) attrs.push('font-style="italic"');
      const deco = svgTextDecoration(tok.underline, tok.strikethrough);
      if (deco) attrs.push(`text-decoration="${deco}"`);
      if (tok.opacity !== undefined && Math.abs(tok.opacity - 1) > 1e-4) {
        attrs.push(`opacity="${fmt(tok.opacity)}"`);
      }
      attrs.push('xml:space="preserve"');
      const textEl = `<text ${attrs.join(" ")}>${escapeText(tok.text)}</text>`;
      if (hasTransform) {
        const scalePart = Math.abs(scale - 1) > 1e-4 ? ` scale(${fmt(scale)})` : "";
        sceneParts.push(
          `<g transform="translate(${fmt(originX + tok.x + tx)} ${fmt(originY + tok.y + ty)})${scalePart}">${textEl}</g>`,
        );
      } else {
        sceneParts.push(textEl);
      }
    }
  } else if (props.lines && props.lines.length > 0) {
    const lineX = originX + (props.gutter?.width ?? 0);
    for (const line of props.lines) {
      let colOffset = 0;
      for (const run of line.runs) {
        const chars = Array.from(run.text).length;
        if (run.background && chars > 0) {
          sceneParts.push(
            `<rect x="${fmt(lineX + colOffset * cellWidth)}" y="${fmt(originY + line.y)}" width="${fmt(chars * cellWidth)}" height="${fmt(lineBox)}" fill="${escapeAttr(run.background)}"/>`,
          );
        }
        colOffset += chars;
      }
      const nonEmptyRuns = line.runs.filter((r) => r.text.length > 0);
      if (nonEmptyRuns.length === 0) continue;
      const attrs = [
        `x="${fmt(lineX)}"`,
        `y="${fmt(originY + line.y + baseline)}"`,
        `font-family="${escapeAttr(props.fontFamily)}"`,
        `font-size="${fmt(fontSize)}"`,
        `font-weight="${fontWeight}"`,
        `fill="${escapeAttr(props.foreground)}"`,
      ];
      if (line.opacity !== undefined && Math.abs(line.opacity - 1) > 1e-4) {
        attrs.push(`opacity="${fmt(line.opacity)}"`);
      }
      attrs.push('xml:space="preserve"');
      const tspans = nonEmptyRuns.map((run) => serializeCodeRunTspan(run, props.foreground)).join("");
      sceneParts.push(`<text ${attrs.join(" ")}>${tspans}</text>`);
    }
  }

  for (const r of allRects) {
    if (r.layer === "over") sceneParts.push(serializeCodeOverlayRect(r, originX, originY));
  }
  const overPaths = allPaths.filter((p) => p.layer === "over");
  if (overPaths.length > 0) {
    sceneParts.push(serializeCodeOverlayPaths(overPaths, originX, originY));
  }

  const content = hasCamera
    ? `<g transform="translate(${fmt(box.x + camX)} ${fmt(box.y + camY)}) scale(${fmt(camZoom)})">${sceneParts.join("")}</g>`
    : sceneParts.join("");
  const bg = fillRect(box, props.background, paint.radius);
  const border = paint.border ? strokeRect(box, paint.border, paint.radius) : "";
  return wrap("g", presentation(el, paint, state, true), `${bg}${content}${border}`);
}

const DEF_TAG_ID_RE =
  /<(linearGradient|radialGradient|filter|clipPath|mask|pattern|marker|symbol)\b[^>]*\bid="([^"]+)"/g;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Rename `<defs>` IDs that an earlier `Vector()` subtree already used, so reused
 * components never collide on gradient/filter/clip IDs. Authored IDs stay as written
 * until they actually collide.
 */
function scopeVectorSvgDefs(svg: string, state: SvgState): string {
  const ids = new Set<string>();
  for (const match of svg.matchAll(DEF_TAG_ID_RE)) {
    const id = match[2];
    if (id) ids.add(id);
  }
  // Also catch any other element with an id inside `<defs>...</defs>`.
  for (const defsMatch of svg.matchAll(/<defs\b[^>]*>([\s\S]*?)<\/defs>/g)) {
    const body = defsMatch[1] ?? "";
    for (const idMatch of body.matchAll(/\bid="([^"]+)"/g)) {
      const id = idMatch[1];
      if (id) ids.add(id);
    }
  }
  state.vectorSeq += 1;
  const collisions = [...ids].filter((id) => state.vectorIds.has(id));
  for (const id of ids) state.vectorIds.add(id);
  if (collisions.length === 0) return svg;

  const prefix = `si-v-${state.vectorSeq}`;
  let scoped = svg;
  for (const id of collisions) {
    const escaped = escapeRegExp(id);
    const next = `${prefix}-${id}`;
    scoped = scoped
      .replace(new RegExp(`\\bid="${escaped}"`, "g"), `id="${next}"`)
      .replace(new RegExp(`url\\(\\s*(['"]?)#${escaped}\\1\\s*\\)`, "g"), `url(#${next})`)
      .replace(new RegExp(`\\b(xlink:)?href=(["'])#${escaped}\\2`, "g"), `$1href=$2#${next}$2`);
  }
  return scoped;
}

function serializeVector(el: MediaElement, state: SvgState): string {
  const paint = resolvePaint(el);
  const { x: _x, y: _y, motion: _motion, opacity: _opacity, overflow: _overflow, ...rest } = el.props;
  const style = paint.rawStyle || paint.unsupportedStyle.length > 0 ? rest.style : undefined;
  const rawMarkup = lowerLaidOutVector(
    { ...el, props: { ...rest, style } },
    state.canvasWidth,
  );
  const markup = scopeVectorSvgDefs(rawMarkup, state);
  const box = boxOf(el);
  const attrs = [`x="${fmt(box.x)}"`, `y="${fmt(box.y)}"`];
  // Layout clips and motion are in parent coordinates. A nested SVG applies
  // its own x/y and viewBox transform before interpreting a local clip path.
  const group: string[] = [];
  if (paint.motion) group.push(`transform="${motionTransform(paint.motion, box)}"`);
  if (paint.clip) group.push(`clip-path="url(#${pushClip(state, box, paint.radius)})"`);
  const opacity = opacityValue(paint);
  if (opacity !== undefined && Math.abs(opacity - 1) > 1e-4) attrs.push(`opacity="${fmt(opacity)}"`);
  if (paint.blendMode !== undefined && paint.blendMode !== "normal") {
    attrs.push(`style="mix-blend-mode:${escapeAttr(paint.blendMode)}"`);
  }
  const svg = markup.replace(/^<svg\b/, `<svg ${attrs.join(" ")}`);
  return group.length ? wrap("g", group, svg) : svg;
}

function serializeGroup(el: MediaElement, state: SvgState): string {
  const paint = resolvePaint(el);
  const inner = `${paintShapes(boxOf(el), paint, state)}${elementChildren(el, state)}`;
  return wrap("g", presentation(el, paint, state, paint.clip), inner);
}

function serializeFill(el: MediaElement, state: SvgState): string {
  const paint = resolvePaint(el);
  const shapes = paintShapes(boxOf(el), paint, state);
  const attrs = presentation(el, paint, state, paint.clip);
  if (attrs.length === 0) return shapes;
  return wrap("g", attrs, shapes);
}

function serializeNode(el: MediaElement, state: SvgState): string {
  if (el.type === "Html" || el.type === "Video" || el.type === "Plate") return "";
  if (el.type === "Text") return serializeText(el, state);
  if (el.type === "Image") return serializeImage(el, state);
  if (el.type === "Code") return serializeCode(el, state);
  if (el.type === "Vector") return serializeVector(el, state);
  if (el.type === "Fill") return serializeFill(el, state);
  if (GROUP_TYPES.has(el.type)) return serializeGroup(el, state);
  return wrap("g", presentation(el, resolvePaint(el), state, false), elementChildren(el, state));
}

/**
 * Lower a laid-out media tree to an SVG document.
 * Absolute boxes become `x`/`y` on painted elements. Motion is a transform about the box center.
 */
export function lowerSvg(node: MediaNode, options: LowerSvgOptions = {}): string {
  assertMediaElement(node, "lowerSvg()");
  const width = finite(node.props.width) ?? options.width ?? finite(node.layout?.width) ?? 1920;
  const height = finite(node.props.height) ?? options.height ?? finite(node.layout?.height) ?? 1080;
  const laidOut = layoutTree(node, {
    width,
    height,
    ...(options.measurer !== undefined ? { measurer: options.measurer } : {}),
  });
  const state: SvgState = {
    defs: [],
    seq: 0,
    vectorSeq: 0,
    vectorIds: new Set(),
    canvasWidth: width,
    ...(options.measurer !== undefined ? { measurer: options.measurer } : {}),
  };
  const body = serializeNode(laidOut, state);
  const background = typeof options.background === "string" && isPlainColor(options.background)
    ? `<rect x="0" y="0" width="${fmt(width)}" height="${fmt(height)}" fill="${escapeAttr(options.background)}"/>`
    : "";
  const defs = state.defs.length ? `<defs>${state.defs.join("")}</defs>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${fmt(width)}" height="${fmt(height)}" viewBox="0 0 ${fmt(width)} ${fmt(height)}">${background}${defs}${body}</svg>`;
}
