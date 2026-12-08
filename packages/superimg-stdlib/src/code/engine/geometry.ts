//! Pixel geometry for one prepared step, in content coordinates: origin at the
//! Code node's padded box, gutter in `[0, gutterWidth)`, `y` at each row top.

import type {
  AnnotationKind,
  CodeAnnotation,
  CodeDiagnostic,
  CodeHitRegion,
  CodeRectOverlay,
  CodeTheme,
} from "../types.js";
import type { CodeEngineDeps } from "./deps.js";
import type { CodeSegment, SegmentedLine } from "./diff.js";
import type { PreparedFold, PreparedStep } from "./prepare.js";

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface GridMetrics {
  readonly fontSize: number;
  readonly lineHeightPx: number;
  readonly cellWidth: number;
  readonly ascent: number;
  readonly descent: number;
}

export interface RowGeometry {
  readonly line: SegmentedLine;
  readonly y: number;
  readonly visibility: number;
  /** Focus dimming, independent of folding. */
  readonly dim: number;
  readonly foldId?: string;
}

export interface PillGeometry {
  readonly key: string;
  readonly prepared: PreparedFold;
  readonly rect: Rect;
  readonly textX: number;
  readonly opacity: number;
}

export interface KeyedRect extends Rect {
  readonly key: string;
  readonly opacity: number;
  readonly paint: Omit<CodeRectOverlay, "id" | "x" | "y" | "width" | "height" | "opacity">;
}

export interface WaveGeometry {
  readonly key: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly amplitude: number;
  readonly wavelength: number;
  readonly strokeWidth: number;
  readonly color: string;
  readonly opacity: number;
}

export interface ArrowGeometry {
  readonly y: number;
  readonly color: string;
  readonly opacity: number;
}

export interface BadgeRequest {
  readonly key: string;
  readonly kind: AnnotationKind;
  /** Annotated text, in content coordinates. */
  readonly anchor: Rect;
  readonly text: string;
  readonly accent: string;
  readonly placement: NonNullable<CodeAnnotation["placement"]>;
}

export interface SideGeometry {
  readonly prepared: PreparedStep;
  readonly metrics: GridMetrics;
  readonly gutterWidth: number;
  readonly arrowCols: number;
  readonly digits: number;
  readonly contentWidth: number;
  readonly rowsHeight: number;
  readonly rows: readonly RowGeometry[];
  readonly pills: readonly PillGeometry[];
  readonly rects: readonly KeyedRect[];
  readonly waves: readonly WaveGeometry[];
  readonly arrow: ArrowGeometry | null;
  readonly badges: readonly BadgeRequest[];
  readonly hits: readonly CodeHitRegion[];
}

export interface GutterSpec {
  readonly arrowCols: number;
  readonly digits: number;
  readonly columns: number;
}

export function gutterSpec(prepared: PreparedStep, lineNumbers: boolean): GutterSpec {
  const arrowCols = prepared.step.activeLine !== undefined ? 2 : 0;
  const digits = lineNumbers ? Math.max(2, String(prepared.lines.length).length) : 0;
  return { arrowCols, digits, columns: arrowCols + (lineNumbers ? digits + 2 : 0) };
}

const IDENTIFIER_CHAR = /[\p{L}\p{N}_$]/u;

export interface TextRange {
  readonly start: number;
  readonly end: number;
}

/** All matches in a line. Identifier-like string queries respect word boundaries. */
export function findInLine(text: string, query: string | RegExp): TextRange[] {
  const out: TextRange[] = [];
  if (typeof query === "string") {
    if (!query) return out;
    const guardStart = IDENTIFIER_CHAR.test(query[0]!);
    const guardEnd = IDENTIFIER_CHAR.test(query[query.length - 1]!);
    for (let at = text.indexOf(query); at >= 0; at = text.indexOf(query, at + 1)) {
      const end = at + query.length;
      if (guardStart && IDENTIFIER_CHAR.test(text[at - 1] ?? "")) continue;
      if (guardEnd && IDENTIFIER_CHAR.test(text[end] ?? "")) continue;
      out.push({ start: at, end });
    }
    return out;
  }
  const flags = query.flags.replace("y", "");
  const global = new RegExp(query.source, flags.includes("g") ? flags : `${flags}g`);
  for (const match of text.matchAll(global)) {
    if (match[0].length > 0) out.push({ start: match.index, end: match.index + match[0].length });
  }
  return out;
}

export function columnsOf(text: string, range: TextRange, deps: CodeEngineDeps): { from: number; to: number } {
  const from = deps.stringCellWidth(text.slice(0, range.start));
  return { from, to: from + deps.stringCellWidth(text.slice(range.start, range.end)) };
}

export function segmentsIn(line: SegmentedLine, range: TextRange): CodeSegment[] {
  return line.segments.filter(
    (segment) => segment.start < range.end && segment.start + segment.text.length > range.start,
  );
}

export function textRect(
  side: Pick<SideGeometry, "rows" | "gutterWidth" | "metrics">,
  line: number,
  range: TextRange | undefined,
  deps: CodeEngineDeps,
): Rect | undefined {
  const row = side.rows[line - 1];
  if (!row) return undefined;
  const { cellWidth, lineHeightPx } = side.metrics;
  const columns = range
    ? columnsOf(row.line.text, range, deps)
    : { from: row.line.segments[0]?.column ?? 0, to: deps.stringCellWidth(row.line.text) };
  return {
    x: side.gutterWidth + columns.from * cellWidth,
    y: row.y,
    width: Math.max(1, columns.to - columns.from) * cellWidth,
    height: lineHeightPx * row.visibility,
  };
}

export interface GeometryOptions {
  readonly scope: string;
  readonly theme: CodeTheme;
  readonly deps: CodeEngineDeps;
  readonly lineNumbers: boolean;
  readonly viewportWidth: number;
  readonly dimOpacity: number;
  readonly semanticHits: boolean;
}

export function buildGeometry(
  prepared: PreparedStep,
  metrics: GridMetrics,
  opts: GeometryOptions,
  diagnostics: CodeDiagnostic[],
): SideGeometry {
  const { theme, deps } = opts;
  const { step } = prepared;
  const { cellWidth, lineHeightPx, fontSize } = metrics;
  const gutter = gutterSpec(prepared, opts.lineNumbers);
  const gutterWidth = gutter.columns * cellWidth;
  const contentWidth = Math.max(opts.viewportWidth, gutterWidth + prepared.columns * cellWidth);
  const focus = new Set(step.focusLines);
  const dimFor = (lines: readonly number[]) =>
    focus.size === 0 || lines.some((line) => focus.has(line)) ? 1 : opts.dimOpacity;

  const rows: RowGeometry[] = [];
  const pills: PillGeometry[] = [];
  let y = 0;
  for (let index = 0; index < prepared.lines.length; index++) {
    const { factor, foldId } = prepared.visibility[index]!;
    rows.push({
      line: prepared.lines[index]!,
      y,
      visibility: factor,
      dim: dimFor([index + 1]),
      ...(foldId !== undefined ? { foldId } : {}),
    });
    y += lineHeightPx * factor;
    const fold = prepared.folds.find((candidate) => candidate.end === index + 1);
    if (!fold) continue;
    // A pill appears once the reveal cursor has finished the line above it.
    let above = fold.start - 2;
    while (above >= 0 && prepared.visibility[above]!.factor <= 0) above--;
    const reached = above < 0 || prepared.revealed[above] === Number.POSITIVE_INFINITY;
    const textX = gutterWidth + fold.indent * cellWidth;
    const pillY = y;
    pills.push({
      key: `fold-${fold.fold.id}`,
      prepared: fold,
      textX,
      opacity: reached ? 1 - fold.open : 0,
      rect: {
        x: textX - cellWidth * 0.5,
        y: pillY,
        width: (deps.stringCellWidth(fold.label) + 1) * cellWidth,
        height: lineHeightPx,
      },
    });
    y += lineHeightPx * (1 - fold.open);
  }

  const side = { rows, gutterWidth, metrics };
  const rects: KeyedRect[] = [];
  const waves: WaveGeometry[] = [];
  const badges: BadgeRequest[] = [];
  const hits: CodeHitRegion[] = [];

  /** Rows that are on screen and reached by the reveal cursor. */
  const onScreen = (line: number) => {
    const row = rows[line - 1];
    return row !== undefined && row.visibility > 0 && prepared.revealed[line - 1]! >= 0;
  };
  const band = (key: string, line: number, endLine: number, paint: KeyedRect["paint"], opacity = 1) => {
    const covered = rows.slice(line - 1, endLine).filter((row) => onScreen(row.line.line));
    const first = covered[0];
    const last = covered[covered.length - 1];
    if (!first || !last) return;
    rects.push({
      key,
      x: 0,
      y: first.y,
      width: contentWidth,
      height: last.y + lineHeightPx * last.visibility - first.y,
      opacity: opacity * Math.max(...covered.map((row) => row.visibility)),
      paint: { layer: "under", ...paint },
    });
  };

  // Focus bands, one per contiguous run so a band can slide between steps.
  const focused = [...focus].sort((a, b) => a - b);
  for (let i = 0, run = 0; i < focused.length; run++) {
    let j = i;
    while (focused[j + 1] === focused[j]! + 1) j++;
    band(`focus-${run}`, focused[i]!, focused[j]!, { fill: theme.lineHighlight });
    i = j + 1;
  }

  for (const diff of step.diffLines) {
    const add = diff.kind === "add";
    band(`diff-${diff.kind}-${diff.line}`, diff.line, diff.line, {
      fill: add ? theme.diffAddBg : theme.diffDelBg,
      borderLeft: { width: 3, color: add ? theme.diffAddBorder : theme.diffDelBorder },
    });
  }

  let arrow: ArrowGeometry | null = null;
  const active = step.activeLine;
  if (active !== undefined) {
    if (onScreen(active)) {
      band("active", active, active, { fill: theme.selection, borderLeft: { width: 3, color: theme.accent } }, 0.55);
      arrow = { y: rows[active - 1]!.y, color: theme.accent, opacity: rows[active - 1]!.visibility };
    } else {
      diagnostics.push({
        code: rows[active - 1] ? "ACTIVE_LINE_HIDDEN" : "ACTIVE_LINE_OUT_OF_RANGE",
        severity: "info",
        message: `activeLine ${active} is not visible`,
      });
    }
  }

  const seen = new Map<string, number>();
  for (const annotation of step.annotations) {
    if (annotation.kind === "inline") continue;
    const row = rows[annotation.line - 1];
    if (!row) {
      diagnostics.push({
        code: "ANNOTATION_OUT_OF_RANGE",
        severity: "warning",
        message: `${annotation.kind} annotation targets missing line ${annotation.line}`,
      });
      continue;
    }
    if (row.visibility <= 0) {
      diagnostics.push({
        code: "ANNOTATION_FOLDED",
        severity: "info",
        message: `${annotation.kind} annotation on line ${annotation.line} is inside a fold`,
      });
      continue;
    }
    if (prepared.revealed[annotation.line - 1]! !== Number.POSITIVE_INFINITY) continue;

    let range: TextRange | undefined;
    if (annotation.match !== undefined) {
      range = findInLine(row.line.text, annotation.match)[annotation.nth ?? 0];
      if (!range) {
        diagnostics.push({
          code: "ANNOTATION_MATCH_NOT_FOUND",
          severity: "warning",
          message: `"${annotation.match}" is not on line ${annotation.line}`,
        });
      }
    }
    const anchor = textRect(side, annotation.line, range, deps)!;
    const identity = annotation.id ?? `${annotation.kind}:${annotation.text ?? ""}:${String(annotation.match ?? "")}`;
    const occurrence = seen.get(identity) ?? 0;
    seen.set(identity, occurrence + 1);
    const key = `note-${identity}-${occurrence}`;
    const accent =
      annotation.color ??
      (annotation.kind === "error"
        ? theme.error
        : annotation.kind === "warning"
          ? theme.warning
          : annotation.kind === "type"
            ? theme.info
            : theme.accent);

    if (annotation.kind === "mark") {
      if (range) {
        rects.push({
          key,
          x: anchor.x - 2,
          y: anchor.y,
          width: anchor.width + 4,
          height: anchor.height,
          opacity: 0.24 * row.visibility,
          paint: { fill: accent, radius: 4, layer: "under" },
        });
      } else {
        band(
          key,
          annotation.line,
          annotation.endLine ?? annotation.line,
          { fill: accent, borderLeft: { width: 3, color: accent } },
          0.18,
        );
      }
      continue;
    }

    if (annotation.kind === "error" || annotation.kind === "warning") {
      const amplitude = Math.max(1.5, fontSize * 0.1);
      waves.push({
        key,
        x: anchor.x,
        y: anchor.y + anchor.height - amplitude - 1,
        width: anchor.width,
        amplitude,
        wavelength: Math.max(4, fontSize * 0.45),
        strokeWidth: Math.max(1.25, fontSize * 0.08),
        color: accent,
        opacity: row.visibility,
      });
    }
    if (annotation.text) {
      badges.push({
        key,
        kind: annotation.kind,
        anchor,
        text: annotation.text,
        accent,
        placement: annotation.placement ?? "auto",
      });
    }
  }

  // Parameter pills and semantic hit targets.
  for (const row of rows) {
    const line = row.line.line;
    if (!onScreen(line)) continue;
    for (const segment of row.line.segments) {
      const entry = segment.entityId !== undefined ? prepared.params.get(segment.entityId) : undefined;
      if (prepared.revealed[line - 1]! < Array.from(row.line.text.slice(0, segment.start + segment.text.length)).length) {
        continue;
      }
      const rect = {
        x: gutterWidth + segment.column * cellWidth,
        y: row.y,
        width: segment.width * cellWidth,
        height: lineHeightPx * row.visibility,
      };
      if (entry && entry.param.visual !== "plain") {
        rects.push({
          key: `pill-${segment.entityId}`,
          x: rect.x - 3,
          y: rect.y + rect.height * 0.08,
          width: rect.width + 6,
          height: rect.height * 0.84,
          opacity: 0.22 * row.visibility,
          paint: { fill: entry.param.color ?? theme.accent, radius: 6, layer: "under" },
        });
      }
      if (!opts.semanticHits) continue;
      if (entry) {
        hits.push({
          nodeId: entry.param.semanticId ?? `${opts.scope}-param-${entry.key}`,
          actions: entry.param.range ? ["click", "scrub"] : ["click"],
          ...rect,
        });
      } else if (segment.tokenClass === "identifier") {
        hits.push({ nodeId: `${opts.scope}-token-L${line}C${segment.column}`, actions: ["click"], ...rect });
      }
    }
  }
  if (opts.semanticHits) {
    for (const concept of step.concepts) {
      if (!onScreen(concept.line)) continue;
      const row = rows[concept.line - 1]!;
      const range = concept.match !== undefined ? findInLine(row.line.text, concept.match)[0] : undefined;
      if (concept.match !== undefined && !range) continue;
      const limit = prepared.revealed[concept.line - 1]!;
      if (limit < Array.from(row.line.text.slice(0, range?.end ?? row.line.text.length)).length) continue;
      hits.push({ nodeId: concept.id, actions: ["click", "hover"], ...textRect(side, concept.line, range, deps)! });
    }
    for (const pill of pills) {
      if (pill.opacity > 0) {
        hits.push({ nodeId: `${opts.scope}-${pill.key}`, actions: ["click"], ...pill.rect });
      }
    }
  }

  return {
    prepared,
    metrics,
    gutterWidth,
    arrowCols: gutter.arrowCols,
    digits: gutter.digits,
    contentWidth,
    rowsHeight: y,
    rows,
    pills,
    rects,
    waves,
    arrow,
    badges,
    hits,
  };
}
