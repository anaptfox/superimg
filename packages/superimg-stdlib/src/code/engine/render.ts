//! Lowers side geometry into `StructuredCodeProps` parts: compact line runs at
//! rest, keyed FLIP tokens in motion, and keyed overlays that blend between.

import type {
  CodeGutter,
  CodeGutterCell,
  CodeLineRender,
  CodePathOverlay,
  CodeRectOverlay,
  CodeRun,
  CodeTheme,
  CodeTokenRender,
} from "../types.js";
import type { CodeEngineDeps } from "./deps.js";
import type { CodeFrameDiff, CodeSegment } from "./diff.js";
import type { ArrowGeometry, KeyedRect, RowGeometry, SideGeometry, WaveGeometry } from "./geometry.js";
import type { LineLens } from "./prepare.js";

export const round4 = (value: number): number => Math.round(value * 10000) / 10000 || 0;
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** Departing content clears out in the first half; arriving content follows. */
export const fadeOut = (progress: number): number => 1 - clamp01(progress / 0.5);
export const fadeIn = (progress: number): number => clamp01((progress - 0.5) / 0.5);

export interface PaintContext {
  readonly scope: string;
  readonly theme: CodeTheme;
  readonly deps: CodeEngineDeps;
  readonly semanticHits: boolean;
  readonly relativeNumbers: boolean;
  readonly lineNumbers: boolean;
  readonly cursorLine?: number;
}

/** The interpolated grid a moving frame is drawn on. */
export interface MotionGrid {
  readonly gutterWidth: number;
  readonly cellWidth: number;
  readonly lineHeightPx: number;
}

/**
 * Re-expresses one side's coordinates on the moving grid. Items present on only
 * one side need this, or they sit on a grid that does not match the glyph size.
 */
export function gridFit(side: SideGeometry, grid: MotionGrid) {
  const sx = grid.cellWidth / side.metrics.cellWidth;
  const sy = grid.lineHeightPx / side.metrics.lineHeightPx;
  return {
    x: (value: number) => grid.gutterWidth + (value - side.gutterWidth) * sx,
    y: (value: number) => value * sy,
    width: (value: number) => value * sx,
    height: (value: number) => value * sy,
  };
}

/** `gridFit` for an overlay box. Full-width bands keep their horizontal extent. */
export function fitBox<T extends { x: number; y: number; width: number; height?: number }>(
  side: SideGeometry,
  grid: MotionGrid,
): (item: T) => T {
  const fit = gridFit(side, grid);
  return (item) => ({
    ...item,
    ...(item.x === 0 ? {} : { x: fit.x(item.x), width: fit.width(item.width) }),
    y: fit.y(item.y),
    ...(item.height !== undefined ? { height: fit.height(item.height) } : {}),
  });
}

/** Matches items by key: shared ones travel, the rest cross-fade. */
export function blendKeyed<T extends { readonly key: string; readonly opacity: number }>(
  from: readonly T[],
  to: readonly T[],
  progress: number,
  travel: (a: T, b: T, p: number) => T,
  lone?: { readonly from: (item: T) => T; readonly to: (item: T) => T },
): T[] {
  const targets = new Map(to.map((item) => [item.key, item]));
  const out: T[] = [];
  const used = new Set<string>();
  for (const a of from) {
    const b = targets.get(a.key);
    if (b) {
      used.add(a.key);
      out.push({ ...travel(a, b, progress), opacity: lerp(a.opacity, b.opacity, progress) });
    } else out.push({ ...(lone ? lone.from(a) : a), opacity: a.opacity * fadeOut(progress) });
  }
  for (const b of to) {
    if (!used.has(b.key)) out.push({ ...(lone ? lone.to(b) : b), opacity: b.opacity * fadeIn(progress) });
  }
  return out;
}

export const blendRect = <T extends { x: number; y: number; width: number; height: number }>(a: T, b: T, p: number): T => ({
  ...(p >= 0.5 ? b : a),
  x: lerp(a.x, b.x, p),
  y: lerp(a.y, b.y, p),
  width: lerp(a.width, b.width, p),
  height: lerp(a.height, b.height, p),
});

export const blendWave = (a: WaveGeometry, b: WaveGeometry, p: number): WaveGeometry => ({
  ...(p >= 0.5 ? b : a),
  x: lerp(a.x, b.x, p),
  y: lerp(a.y, b.y, p),
  width: lerp(a.width, b.width, p),
});

export function rectOverlay(rect: KeyedRect, scope: string): CodeRectOverlay {
  return {
    id: `${scope}-${safeId(rect.key)}`,
    x: round4(rect.x),
    y: round4(rect.y),
    width: round4(rect.width),
    height: round4(rect.height),
    ...(rect.opacity < 1 ? { opacity: round4(rect.opacity) } : {}),
    ...rect.paint,
  };
}

export function safeId(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, (char) => `_${char.codePointAt(0)!.toString(36)}`);
}

/** Sine underline built from quadratic half-waves. */
export function wavePath(wave: WaveGeometry): string {
  const half = wave.wavelength / 2;
  const count = Math.max(2, Math.round(wave.width / half));
  const step = wave.width / count;
  let d = `M ${round4(wave.x)} ${round4(wave.y)} Q ${round4(wave.x + step / 2)} ${round4(wave.y - wave.amplitude * 2)} ${round4(wave.x + step)} ${round4(wave.y)}`;
  for (let i = 2; i <= count; i++) d += ` T ${round4(wave.x + step * i)} ${round4(wave.y)}`;
  return d;
}

export function overlayPaths(
  waves: readonly WaveGeometry[],
  arrows: readonly (ArrowGeometry & { readonly x: number; readonly width: number; readonly height: number })[],
): CodePathOverlay[] {
  const paths: CodePathOverlay[] = waves.map((wave) => ({
    d: wavePath(wave),
    fill: "none",
    stroke: wave.color,
    strokeWidth: round4(wave.strokeWidth),
    ...(wave.opacity < 1 ? { opacity: round4(wave.opacity) } : {}),
    layer: "over" as const,
  }));
  for (const arrow of arrows) {
    const middle = arrow.y + arrow.height / 2;
    const half = arrow.width * 0.55;
    paths.push({
      d: `M ${round4(arrow.x)} ${round4(middle - half)} L ${round4(arrow.x + arrow.width)} ${round4(middle)} L ${round4(arrow.x)} ${round4(middle + half)} Z`,
      fill: arrow.color,
      ...(arrow.opacity < 1 ? { opacity: round4(arrow.opacity) } : {}),
      layer: "over",
    });
  }
  return paths;
}

interface TokenStyle {
  readonly color: string;
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly underline?: boolean;
  readonly semanticId?: string;
  readonly actions?: readonly string[];
}

export function tokenStyle(side: SideGeometry, segment: CodeSegment, ctx: PaintContext): TokenStyle {
  const { palette, concepts } = side.prepared.step;
  const override =
    segment.tokenClass === "identifier" || segment.tokenClass === "keyword" ? palette : undefined;
  const entry = segment.entityId !== undefined ? side.prepared.params.get(segment.entityId) : undefined;
  let semantic: { semanticId: string; actions: readonly string[] } | undefined;
  if (ctx.semanticHits) {
    if (entry) {
      semantic = {
        semanticId: entry.param.semanticId ?? `${ctx.scope}-param-${entry.key}`,
        actions: entry.param.range ? ["click", "scrub"] : ["click"],
      };
    } else {
      const concept = concepts.find(
        (candidate) => candidate.line === segment.line && candidate.match !== undefined && String(candidate.match) === segment.text,
      );
      if (concept) semantic = { semanticId: concept.id, actions: ["click", "hover"] };
    }
  }
  return {
    color:
      (override && Object.hasOwn(override, segment.text) ? override[segment.text] : undefined) ??
      segment.color ??
      ctx.deps.tokenColor(ctx.theme, segment.kind),
    ...(segment.bold ? { bold: true } : {}),
    ...(segment.italic ? { italic: true } : {}),
    ...(segment.underline ? { underline: true } : {}),
    ...semantic,
  };
}

/** `text` clipped to what the reveal cursor has typed on its line. */
function revealedPart(side: SideGeometry, row: RowGeometry, start: number, text: string): string {
  const limit = side.prepared.revealed[row.line.line - 1]!;
  if (limit === Number.POSITIVE_INFINITY) return text;
  const offset = Array.from(row.line.text.slice(0, start)).length;
  return Array.from(text).slice(0, Math.max(0, limit - offset)).join("");
}

function lensColor(lens: LineLens, theme: CodeTheme): string {
  return lens.color ?? (lens.source === "values" ? theme.info : theme.tokens.comment);
}

const isFullyRevealed = (side: SideGeometry, line: number) =>
  side.prepared.revealed[line - 1] === Number.POSITIVE_INFINITY;

export function restingLines(side: SideGeometry, ctx: PaintContext): CodeLineRender[] {
  const out: CodeLineRender[] = [];
  const pillsAfter = new Map(side.pills.map((pill) => [pill.prepared.end, pill]));
  for (const row of side.rows) {
    const number = row.line.line;
    if (row.visibility > 0 && side.prepared.revealed[number - 1]! >= 0) {
      const runs: CodeRun[] = [];
      let column = 0;
      let lastKey: string | undefined;
      const pushGap = (to: number) => {
        if (to <= column) return;
        const gap = " ".repeat(to - column);
        const previous = runs[runs.length - 1];
        if (previous && previous.semanticId === undefined && previous.background === undefined) {
          runs[runs.length - 1] = { ...previous, text: previous.text + gap };
        } else {
          runs.push({ text: gap });
          lastKey = undefined;
        }
      };
      for (const segment of row.line.segments) {
        const text = revealedPart(side, row, segment.start, segment.text);
        if (!text) break;
        pushGap(segment.column);
        const style = tokenStyle(side, segment, ctx);
        const key = JSON.stringify(style);
        const previous = runs[runs.length - 1];
        if (previous && key === lastKey && style.semanticId === undefined) {
          runs[runs.length - 1] = { ...previous, text: previous.text + text };
        } else runs.push({ text, ...style });
        lastKey = key;
        column = segment.column + segment.width;
      }
      if (isFullyRevealed(side, number)) {
        for (const lens of side.prepared.lenses.get(number) ?? []) {
          pushGap(lens.column);
          runs.push({ text: lens.text, color: lensColor(lens, ctx.theme), italic: true });
          lastKey = undefined;
          column = lens.column + ctx.deps.stringCellWidth(lens.text);
        }
      }
      const opacity = row.visibility * row.dim;
      out.push({
        id: `l${number}`,
        lineNumber: number,
        y: round4(row.y),
        ...(opacity < 1 ? { opacity: round4(opacity) } : {}),
        runs,
      });
    }
    const pill = pillsAfter.get(number);
    if (pill && pill.opacity > 0) {
      out.push({
        id: safeId(pill.key),
        y: round4(pill.rect.y),
        ...(pill.opacity < 1 ? { opacity: round4(pill.opacity) } : {}),
        runs: [
          ...(pill.prepared.indent > 0 ? [{ text: " ".repeat(pill.prepared.indent) }] : []),
          { text: pill.prepared.label, color: ctx.theme.tokens.comment },
        ],
      });
    }
  }
  return out;
}

export function pillTokens(
  from: SideGeometry,
  to: SideGeometry,
  progress: number,
  ctx: PaintContext,
): CodeTokenRender[] {
  const items = (side: SideGeometry) =>
    side.pills.map((pill) => ({ key: pill.key, x: pill.textX, y: pill.rect.y, text: pill.prepared.label, opacity: pill.opacity }));
  return blendKeyed(items(from), items(to), progress, (a, b, p) => ({ ...b, x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p) }))
    .filter((item) => item.opacity > 0)
    .map((item) => ({
      id: safeId(item.key),
      text: item.text,
      x: round4(item.x),
      y: round4(item.y),
      opacity: round4(item.opacity),
      color: ctx.theme.tokens.comment,
    }));
}

/** Pill backgrounds, shared by resting and moving frames. */
export function pillRects(side: SideGeometry, theme: CodeTheme): KeyedRect[] {
  return side.pills
    .filter((pill) => pill.opacity > 0)
    .map((pill) => ({
      key: `${pill.key}-bg`,
      x: pill.rect.x,
      y: pill.rect.y + pill.rect.height * 0.08,
      width: pill.rect.width,
      height: pill.rect.height * 0.84,
      opacity: pill.opacity,
      paint: { fill: theme.surface, stroke: theme.border, strokeWidth: 1, radius: 6, layer: "under" as const },
    }));
}

interface Placed {
  readonly x: number;
  readonly y: number;
  readonly opacity: number;
}

function place(side: SideGeometry, segment: CodeSegment): Placed & { readonly row: RowGeometry } {
  const row = side.rows[segment.line - 1]!;
  return {
    row,
    x: side.gutterWidth + segment.column * side.metrics.cellWidth,
    y: row.y,
    opacity: row.visibility * row.dim,
  };
}

/**
 * FLIP tokens: `x`/`y` is where a token lands, `tx`/`ty` the remaining offset.
 * `progress` arrives already eased by the timeline.
 */
export function movingTokens(
  from: SideGeometry,
  to: SideGeometry,
  diff: CodeFrameDiff,
  progress: number,
  grid: MotionGrid,
  ctx: PaintContext,
): CodeTokenRender[] {
  const p = progress;
  const fitFrom = gridFit(from, grid);
  const fitTo = gridFit(to, grid);
  const pairedFrom = new Set(diff.linePairs.map((pair) => pair.from));
  const pairedTo = new Set(diff.linePairs.map((pair) => pair.to));
  const { cellWidth, lineHeightPx: lineHeight } = grid;
  const out: CodeTokenRender[] = [];

  const emit = (
    id: string,
    side: SideGeometry,
    segment: CodeSegment,
    row: RowGeometry,
    at: { x: number; y: number; tx?: number; ty?: number; scale?: number; opacity: number },
    struck = false,
  ) => {
    if (side.prepared.revealed[segment.line - 1]! < 0) return;
    const text = revealedPart(side, row, segment.start, segment.text);
    if (!text) return;
    const tx = round4(at.tx ?? 0);
    const ty = round4(at.ty ?? 0);
    out.push({
      id,
      text,
      x: round4(at.x),
      y: round4(at.y),
      ...(tx !== 0 ? { tx } : {}),
      ...(ty !== 0 ? { ty } : {}),
      ...(at.scale !== undefined && at.scale !== 1 ? { scale: round4(at.scale) } : {}),
      opacity: round4(at.opacity),
      ...tokenStyle(side, segment, ctx),
      ...(struck ? { strikethrough: true } : {}),
    });
  };

  for (const pair of diff.pairs) {
    if (pair.kind === "move") {
      const a = place(from, pair.from);
      const b = place(to, pair.to);
      if (a.opacity <= 0 && b.opacity <= 0) continue;
      // A substituted value may change in place; swap its text at the midpoint.
      const useFrom = pair.from.text !== pair.to.text && p < 0.5;
      emit(pair.id, useFrom ? from : to, useFrom ? pair.from : pair.to, useFrom ? a.row : b.row, {
        x: b.x,
        y: b.y,
        tx: (a.x - b.x) * (1 - p),
        ty: (a.y - b.y) * (1 - p),
        opacity: lerp(a.opacity, b.opacity, p),
      });
    } else if (pair.kind === "exit") {
      const placed = place(from, pair.from);
      const a = { ...placed, x: fitFrom.x(placed.x), y: fitFrom.y(placed.y) };
      if (a.opacity <= 0) continue;
      if (pairedFrom.has(pair.from.line)) {
        emit(pair.id, from, pair.from, a.row, { x: a.x, y: a.y, opacity: a.opacity * fadeOut(p) });
      } else {
        const gone = clamp01(p / 0.6);
        emit(
          pair.id,
          from,
          pair.from,
          a.row,
          { x: a.x, y: a.y, ty: -lineHeight * 0.3 * gone, scale: 1 - 0.12 * gone, opacity: a.opacity * (1 - gone) },
          true,
        );
      }
    } else {
      const placed = place(to, pair.to);
      const b = { ...placed, x: fitTo.x(placed.x), y: fitTo.y(placed.y) };
      if (b.opacity <= 0) continue;
      if (pairedTo.has(pair.to.line)) {
        emit(pair.id, to, pair.to, b.row, { x: b.x, y: b.y, opacity: b.opacity * fadeIn(p) });
      } else {
        const arrived = clamp01((p - 0.3) / 0.7);
        emit(pair.id, to, pair.to, b.row, {
          x: b.x,
          y: b.y,
          tx: -cellWidth * 2 * (1 - arrived),
          opacity: b.opacity * arrived,
        });
      }
    }
  }

  const lensItems = (side: SideGeometry, lineKey: (line: number) => number) =>
    [...side.prepared.lenses].flatMap(([line, lenses]) => {
      const row = side.rows[line - 1]!;
      if (row.visibility <= 0 || !isFullyRevealed(side, line)) return [];
      return lenses.map((lens) => ({
        key: `lens-${lineKey(line)}-${lens.key}-${lens.text}`,
        id: `lens-${lineKey(line)}-${safeId(lens.key)}`,
        text: lens.text,
        color: lensColor(lens, ctx.theme),
        x: side.gutterWidth + lens.column * side.metrics.cellWidth,
        y: row.y,
        opacity: row.visibility * row.dim,
      }));
    });
  const lineMap = new Map(diff.linePairs.map((pair) => [pair.from, pair.to]));
  const lenses = blendKeyed(
    // Unpaired source lines get negative keys so they cannot collide with targets.
    lensItems(from, (line) => lineMap.get(line) ?? -line),
    lensItems(to, (line) => line),
    p,
    (a, b, t) => ({ ...b, x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) }),
    {
      from: (item) => ({ ...item, x: fitFrom.x(item.x), y: fitFrom.y(item.y) }),
      to: (item) => ({ ...item, x: fitTo.x(item.x), y: fitTo.y(item.y) }),
    },
  );
  const ids = new Set<string>();
  for (const lens of lenses) {
    let id = lens.id;
    while (ids.has(id)) id = `${id}-out`;
    ids.add(id);
    out.push({
      id,
      text: lens.text,
      x: round4(lens.x),
      y: round4(lens.y),
      opacity: round4(lens.opacity),
      color: lens.color,
      italic: true,
    });
  }

  out.push(...pillTokens(from, to, p, ctx));
  return out;
}

interface KeyedCell extends CodeGutterCell {
  readonly key: string;
  readonly opacity: number;
  readonly color: string;
}

/** The line relative numbers count from. */
export function cursorLine(side: SideGeometry): number {
  const { step, caret } = side.prepared;
  return step.activeLine ?? caret?.line ?? step.focusLines[0] ?? 1;
}

function gutterCells(side: SideGeometry, ctx: PaintContext): KeyedCell[] {
  if (!ctx.lineNumbers) return [];
  const anchor = ctx.cursorLine ?? cursorLine(side);
  const { step } = side.prepared;
  return side.rows.flatMap((row) => {
    const line = row.line.line;
    if (row.visibility <= 0 || side.prepared.revealed[line - 1]! < 0) return [];
    const number = ctx.relativeNumbers && line !== anchor ? Math.abs(line - anchor) : line;
    const lit = line === step.activeLine || (ctx.relativeNumbers && line === anchor) || step.focusLines.includes(line);
    return [{
      key: String(line),
      line,
      y: row.y,
      text: " ".repeat(side.arrowCols) + String(number).padStart(side.digits, " "),
      color: lit ? ctx.theme.gutterActive : ctx.theme.gutter,
      opacity: row.visibility * row.dim,
    }];
  });
}

export function gutter(
  from: SideGeometry,
  to: SideGeometry,
  progress: number,
  grid: MotionGrid,
  ctx: PaintContext,
): CodeGutter | undefined {
  const width = grid.gutterWidth;
  const rows = (side: SideGeometry) => (cell: KeyedCell) => ({ ...cell, y: gridFit(side, grid).y(cell.y) });
  if (width <= 0) return undefined;
  const cells =
    from === to
      ? gutterCells(to, ctx)
      : blendKeyed(
          gutterCells(from, ctx),
          gutterCells(to, ctx),
          progress,
          (a, b, p) => ({ ...(p >= 0.5 ? b : a), y: lerp(a.y, b.y, p) }),
          { from: rows(from), to: rows(to) },
        );
  return {
    width: round4(width),
    color: ctx.theme.gutter,
    cells: cells.map(({ key: _key, opacity, y, ...cell }) => ({
      ...cell,
      y: round4(y),
      ...(opacity < 1 ? { opacity: round4(opacity) } : {}),
    })),
  };
}
