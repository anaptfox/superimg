//! Geometry queries over a laid-out code frame. During a transition they follow
//! the visually dominant side, interpolated toward its partner on the other.

import type { AnchorRect, CodeCameraTransform, CodeLayout, TokenAnchor } from "../types.js";
import type { CodeFrameDiff, CodeSegment } from "./diff.js";
import {
  columnsOf,
  findInLine,
  segmentsIn,
  textRect,
  type Rect,
  type SideGeometry,
  type TextRange,
} from "./geometry.js";
import { blendRect, round4, tokenStyle, type PaintContext } from "./render.js";

export interface QueryContext {
  readonly active: SideGeometry;
  /** The other end of a transition; equals `active` at rest. */
  readonly other: SideGeometry;
  readonly diff: CodeFrameDiff | undefined;
  readonly activeIsTarget: boolean;
  /** Weight of the active side's geometry in a blended query. */
  readonly weight: number;
  readonly camera: CodeCameraTransform;
  /** Content origin in the layout's outer space. */
  readonly origin: { readonly x: number; readonly y: number };
  /** Baseline offset from a row top. */
  readonly baseline: number;
  readonly viewportWidth: number;
  readonly paint: PaintContext;
}

export type CodeQueries = Pick<CodeLayout, "line" | "range" | "token" | "match" | "anchor"> & {
  anchored(rect: Rect): AnchorRect;
};

export function createQueries(ctx: QueryContext): CodeQueries {
  const { active, other, diff, activeIsTarget, weight, camera, viewportWidth, paint } = ctx;
  const { deps } = paint;
  const resting = diff === undefined;
  const toOther = new Map<number, number>(
    diff?.linePairs.map((pair) => (activeIsTarget ? [pair.to, pair.from] : [pair.from, pair.to])) ?? [],
  );
  const segmentPartner = new Map<CodeSegment, CodeSegment>();
  for (const pair of diff?.pairs ?? []) {
    if (pair.kind !== "move") continue;
    if (activeIsTarget) segmentPartner.set(pair.to, pair.from);
    else segmentPartner.set(pair.from, pair.to);
  }
  const mix = (mine: Rect, theirs: Rect): Rect => blendRect(theirs, mine, weight);

  const outer = (rect: Rect): AnchorRect => ({
    x: round4(ctx.origin.x + camera.x + camera.zoom * rect.x),
    y: round4(ctx.origin.y + camera.y + camera.zoom * rect.y),
    width: round4(camera.zoom * rect.width),
    height: round4(camera.zoom * rect.height),
  });
  const anchored = (rect: Rect): AnchorRect => {
    const result = outer(rect);
    return { ...result, baselineY: round4(result.y + ctx.baseline * camera.zoom) };
  };

  const pillFor = (foldId: string): Rect | undefined => {
    const mine = active.pills.find((pill) => pill.prepared.fold.id === foldId);
    const theirs = other.pills.find((pill) => pill.prepared.fold.id === foldId);
    if (!mine) return undefined;
    return theirs && !resting ? mix(mine.rect, theirs.rect) : mine.rect;
  };

  /** Applies fold state: collapsed rows report the pill, opening rows grow out of it. */
  const throughFold = (line: number, rect: Rect): AnchorRect => {
    const row = active.rows[line - 1]!;
    const pill = row.foldId !== undefined && row.visibility < 1 ? pillFor(row.foldId) : undefined;
    if (!pill) return anchored(rect);
    if (row.visibility <= 0) return { ...anchored(pill), folded: true, foldId: row.foldId! };
    return anchored(blendRect(pill, rect, row.visibility));
  };

  const lineLocal = (side: SideGeometry, line: number): Rect | undefined => {
    const row = side.rows[line - 1];
    if (!row) return undefined;
    const x = side.gutterWidth;
    return {
      x,
      y: row.y,
      width: Math.max(side.metrics.cellWidth, viewportWidth - x),
      height: side.metrics.lineHeightPx * row.visibility,
    };
  };

  const line = (lineNumber: number): AnchorRect | undefined => {
    const mine = lineLocal(active, lineNumber);
    if (!mine) return undefined;
    const partner = toOther.get(lineNumber);
    const theirs = partner !== undefined ? lineLocal(other, partner) : undefined;
    return throughFold(lineNumber, theirs ? mix(mine, theirs) : mine);
  };

  const range = (fromLine: number, toLine: number): AnchorRect | undefined => {
    const found: AnchorRect[] = [];
    for (let n = Math.min(fromLine, toLine); n <= Math.max(fromLine, toLine); n++) {
      const rect = line(n);
      if (rect) found.push(rect);
    }
    const first = found[0];
    if (!first) return undefined;
    const x = Math.min(...found.map((rect) => rect.x));
    const y = Math.min(...found.map((rect) => rect.y));
    const foldId = first.foldId;
    return {
      x,
      y,
      width: round4(Math.max(...found.map((rect) => rect.x + rect.width)) - x),
      height: round4(Math.max(...found.map((rect) => rect.y + rect.height)) - y),
      ...(foldId !== undefined && found.every((rect) => rect.folded && rect.foldId === foldId)
        ? { folded: true, foldId }
        : {}),
    };
  };

  const tokenAt = (lineNumber: number, found: TextRange): TokenAnchor => {
    const row = active.rows[lineNumber - 1]!;
    let rect = textRect(active, lineNumber, found, deps)!;
    const segment = segmentsIn(row.line, found)[0];
    const partner = segment ? segmentPartner.get(segment) : undefined;
    if (segment && partner) {
      // Stay glued to the glyphs while they fly.
      const position = (side: SideGeometry, token: CodeSegment) => ({
        x: side.gutterWidth + token.column * side.metrics.cellWidth,
        y: side.rows[token.line - 1]!.y,
      });
      const mine = position(active, segment);
      const theirs = position(other, partner);
      rect = {
        ...rect,
        x: rect.x + (theirs.x - mine.x) * (1 - weight),
        y: rect.y + (theirs.y - mine.y) * (1 - weight),
      };
    }
    return {
      ...throughFold(lineNumber, rect),
      text: row.line.text.slice(found.start, found.end),
      line: lineNumber,
      column: columnsOf(row.line.text, found, deps).from + 1,
      ...(segment ? { color: tokenStyle(active, segment, paint).color } : {}),
      ...(segment?.entityId !== undefined ? { entityId: segment.entityId } : {}),
    };
  };

  /** `nth` is 0-based and counts matches in reading order. */
  const search = (pattern: string | RegExp, nth = 0, onlyLine?: number): TokenAnchor | undefined => {
    let remaining = nth;
    for (const row of active.rows) {
      if (onlyLine !== undefined && row.line.line !== onlyLine) continue;
      const matches = findInLine(row.line.text, pattern);
      if (remaining < matches.length) {
        const found = matches[remaining];
        return found ? tokenAt(row.line.line, found) : undefined;
      }
      remaining -= matches.length;
    }
    return undefined;
  };

  const named = (lineNumber: number, match: string | RegExp | undefined, nth = 0): AnchorRect | undefined =>
    match === undefined ? line(lineNumber) : search(match, nth, lineNumber);

  const { step } = active.prepared;
  return {
    anchored,
    line,
    range,
    token(query) {
      if (typeof query === "string" || query instanceof RegExp) return search(query);
      return search(query.match, query.nth, query.line);
    },
    match: (pattern, nth) => search(pattern, nth),
    anchor(name) {
      const anchor = step.anchors.find((candidate) => candidate.name === name);
      if (anchor) return named(anchor.line, anchor.match);
      const concept = step.concepts.find((candidate) => candidate.id === name);
      if (concept) return named(concept.line, concept.match);
      const annotation = step.annotations.find((candidate) => candidate.id === name);
      if (annotation) return named(annotation.line, annotation.match, annotation.nth);
      const fold = active.prepared.folds.find((candidate) => candidate.fold.id === name);
      if (!fold) return undefined;
      if (fold.open >= 1) return range(fold.start, fold.end);
      const pill = pillFor(name);
      return pill ? { ...anchored(pill), folded: true, foldId: name } : undefined;
    },
  };
}
