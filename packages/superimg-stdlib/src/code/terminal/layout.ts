//! Structured terminal layout (`layoutTerminal()` & `Terminal()`).
//!
//! Emits a `MediaElement<"Code", StructuredCodeProps>` with exact monospace
//! cell geometry, seamless geometric paths for box-drawing & block elements,
//! smooth scrollback via `camera`, and optional clean chrome.

import { panelVisualFrame } from "../visual-frame.js";
import type { MediaElement } from "../../tree/node-types.js";
import { h } from "../../tree/h.js";
import { ensureStructuredCodeLowerer } from "../../tree/lower-code.js";
import { Fill, Frame, Stack, Text, type PadValue } from "../../tree/primitives.js";
import type {
  CodeLineRender,
  CodePathOverlay,
  CodeRectOverlay,
  CodeRun,
  StructuredCodeProps,
} from "../../tree/structured-code.js";
import { resolveTheme } from "../themes.js";
import type {
  AnchorRect,
  CodeTheme,
  TerminalFrame,
  TerminalLayout,
  TerminalLayoutInput,
  TerminalLayoutOptions,
  TerminalLine,
  TerminalProps,
  TerminalTimeline,
  ThemeInput,
} from "../types.js";
import {
  charCellWidth,
  geometricCharPath,
  isGeometricTerminalChar,
  splitGraphemes,
  stringCellWidth,
} from "../wcwidth.js";
import { parseAnsiLines } from "./ansi.js";

const DEFAULT_MONO_FONT = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

function normalizePad(pad: PadValue | undefined, fallback: number): { top: number; right: number; bottom: number; left: number } {
  if (typeof pad === "number" && Number.isFinite(pad)) {
    return { top: pad, right: pad, bottom: pad, left: pad };
  }
  if (pad && typeof pad === "object") {
    const x = pad.x ?? fallback;
    const y = pad.y ?? fallback;
    return {
      top: pad.top ?? y,
      right: pad.right ?? x,
      bottom: pad.bottom ?? y,
      left: pad.left ?? x,
    };
  }
  return { top: fallback, right: fallback, bottom: fallback, left: fallback };
}

function resolveTerminalFrame(
  input: TerminalLayoutInput,
  fallbackTheme: ThemeInput,
): { frame?: TerminalFrame; lines: readonly TerminalLine[]; theme: CodeTheme; title?: string } {
  if ("kind" in input && input.kind === "terminal-frame") {
    const theme = resolveTheme(input.theme ?? fallbackTheme);
    return { frame: input, lines: input.lines, theme, ...(input.title !== undefined ? { title: input.title } : {}) };
  }
  const source = "source" in input ? input.source : undefined;
  if (source) {
    const frame: TerminalFrame =
      source.kind === "terminal-timeline"
        ? (source as TerminalTimeline).sample(("at" in input && input.at !== undefined) ? input.at : 0)
        : (source as TerminalFrame);
    const theme = resolveTheme(("theme" in input ? input.theme : undefined) ?? frame.theme ?? fallbackTheme);
    const title = ("title" in input ? input.title : undefined) ?? frame.title;
    return { frame, lines: frame.lines, theme, ...(title !== undefined ? { title } : {}) };
  }
  const theme = resolveTheme(("theme" in input ? input.theme : undefined) ?? fallbackTheme);
  const rawText = "text" in input && typeof input.text === "string" ? input.text : "";
  const title = "title" in input ? input.title : undefined;
  return {
    lines: parseAnsiLines(rawText, theme.ansi),
    theme,
    ...(title !== undefined ? { title } : {}),
  };
}

function measureCellWidth(fontFamily: string, fontSize: number, measurer?: TerminalLayoutOptions["measurer"]): number {
  if (measurer) {
    const m = measurer.measure("0", { fontFamily, fontSize, fontWeight: 400 });
    if (m.exact && m.width > 0) return m.width;
  }
  return fontSize * 0.6;
}

export function layoutTerminal(
  input: TerminalLayoutInput,
  opts: TerminalLayoutOptions,
): TerminalLayout {
  ensureStructuredCodeLowerer();
  const { frame, lines, theme, title: inferredTitle } = resolveTerminalFrame(
    input,
    opts.theme ?? "tokyo-night",
  );
  const chromeSpec = opts.chrome === undefined ? "minimal" : opts.chrome;
  const chromeStyle =
    chromeSpec === false
      ? false
      : typeof chromeSpec === "string"
        ? chromeSpec
        : (chromeSpec.style ?? "minimal");
  const chromeTitle =
    (typeof chromeSpec === "object" && chromeSpec ? chromeSpec.title : undefined) ??
    inferredTitle ??
    "terminal";
  const chromeHeaderH = chromeStyle === false ? 0 : chromeStyle === "window" ? 44 : 38;

  const width = Math.max(120, opts.width);
  const pad = normalizePad(opts.pad, 20);
  const lineHeightMult = opts.lineHeight ?? 1.45;
  const fontFamily = opts.fontFamily ?? DEFAULT_MONO_FONT;

  let maxLineCells = opts.cols ?? 24;
  for (let i = 0; i < lines.length; i++) {
    let cells = 0;
    for (const s of lines[i]!.spans) cells += stringCellWidth(s.text);
    if (cells > maxLineCells) maxLineCells = cells;
  }
  const innerW = Math.max(80, width - pad.left - pad.right);
  const autoFsByWidth = innerW / Math.max(1, maxLineCells * 0.6);

  let fontSize: number;
  if (opts.fontSize === "auto") {
    const targetRows = opts.rows ?? Math.max(lines.length, 4);
    const innerH = opts.height !== undefined ? Math.max(40, opts.height - chromeHeaderH - pad.top - pad.bottom) : undefined;
    const autoFsByHeight = innerH !== undefined ? innerH / (targetRows * lineHeightMult) : 28;
    fontSize = Math.round(Math.max(12, Math.min(28, Math.min(autoFsByWidth, autoFsByHeight))));
  } else {
    fontSize = opts.fontSize ?? 20;
  }

  const lineHeightPx = Math.round(fontSize * lineHeightMult);
  const cellWidth = measureCellWidth(fontFamily, fontSize, opts.measurer);
  const contentHeight = Math.max(1, lines.length) * lineHeightPx;
  const viewportHeight =
    opts.height !== undefined
      ? Math.max(lineHeightPx + pad.top + pad.bottom, opts.height - chromeHeaderH)
      : Math.max(lineHeightPx * 3, contentHeight) + pad.top + pad.bottom;
  const totalHeight = viewportHeight + chromeHeaderH;

  const visibleInnerH = Math.max(lineHeightPx, viewportHeight - pad.top - pad.bottom);
  const scrollY = Math.max(0, contentHeight - visibleInnerH);
  const firstVisibleRow = Math.max(0, Math.floor(scrollY / lineHeightPx) - 1);
  const lastVisibleRow = Math.min(lines.length - 1, Math.ceil((scrollY + visibleInnerH) / lineHeightPx) + 1);

  const rects: CodeRectOverlay[] = [];
  const paths: CodePathOverlay[] = [];
  const renderLines: CodeLineRender[] = [];

  for (let row = firstVisibleRow; row <= lastVisibleRow; row++) {
    const line = lines[row]!;
    const y = row * lineHeightPx;
    let col = 0;
    const runs: CodeRun[] = [];

    for (const span of line.spans) {
      const inv = Boolean(span.inverse);
      const fg = inv ? (span.bg ?? theme.background) : (span.fg ?? theme.foreground);
      const bg = inv ? (span.fg ?? theme.foreground) : span.bg;
      const opacity = span.dim ? 0.58 : undefined;
      const graphemes = splitGraphemes(span.text);
      const spanStartCol = col;
      let textOut = "";

      for (const g of graphemes) {
        const w = charCellWidth(g);
        const gx = col * cellWidth;
        if (w === 1 && isGeometricTerminalChar(g)) {
          const geom = geometricCharPath(g, gx, y, cellWidth, lineHeightPx);
          if (geom) {
            paths.push({
              d: geom.d,
              ...(geom.mode === "fill" ? { fill: fg } : { stroke: fg, strokeWidth: geom.strokeWidth ?? 1 }),
              ...(opacity !== undefined ? { opacity } : {}),
              layer: "over",
            });
            textOut += " ";
            col += 1;
            continue;
          }
        }
        textOut += g;
        col += w;
      }

      const spanCells = col - spanStartCol;
      if (bg && spanCells > 0) {
        const rx = Math.round(spanStartCol * cellWidth);
        const rxEnd = Math.round((spanStartCol + spanCells) * cellWidth);
        rects.push({
          x: rx,
          y: Math.round(y),
          width: Math.max(1, rxEnd - rx),
          height: lineHeightPx,
          fill: bg,
          layer: "under",
        });
      }

      if (textOut.length > 0) {
        runs.push({
          text: textOut,
          color: fg,
          ...(span.bold ? { bold: true } : {}),
          ...(span.italic ? { italic: true } : {}),
          ...(span.underline ? { underline: true } : {}),
          ...(span.strikethrough ? { strikethrough: true } : {}),
          ...(opacity !== undefined ? { opacity } : {}),
        });
      }
    }

    renderLines.push({
      id: `r${row}`,
      lineNumber: row + 1,
      y,
      runs,
    });
  }

  let cursorRect: AnchorRect | null = null;
  if (frame?.cursor) {
    const cx = Math.round(frame.cursor.col * cellWidth);
    const cy = Math.round(frame.cursor.row * lineHeightPx);
    const style = frame.cursor.style ?? "block";
    const cw = style === "bar" ? Math.max(2, Math.round(fontSize * 0.12)) : Math.max(1, Math.round((frame.cursor.col + 1) * cellWidth) - cx);
    const ch = style === "underline" ? Math.max(2, Math.round(fontSize * 0.12)) : lineHeightPx;
    const cursorY = style === "underline" ? cy + lineHeightPx - ch : cy;
    cursorRect = { x: pad.left + cx, y: pad.top + cursorY - scrollY, width: cw, height: ch };
    if (frame.cursor.visible) {
      rects.push({
        x: cx,
        y: cursorY,
        width: cw,
        height: ch,
        fill: theme.cursor,
        opacity: style === "block" ? 0.85 : 1,
        radius: 1,
        layer: "over",
      });
    }
  }

  const scope = (opts.id ?? "term").replace(/[^a-zA-Z0-9_-]/g, "_");
  const codeProps: StructuredCodeProps = {
    ...(opts.id !== undefined ? { id: chromeStyle === false ? opts.id : `${opts.id}-body` } : {}),
    codeScope: scope,
    width,
    height: viewportHeight,
    pad,
    ...(chromeStyle === false && opts.x !== undefined ? { x: opts.x } : {}),
    ...(chromeStyle === false && opts.y !== undefined ? { y: opts.y } : {}),
    ...(chromeStyle === false && opts.radius !== undefined ? { radius: opts.radius } : {}),
    fontFamily,
    fontSize,
    lineHeight: lineHeightMult,
    cellWidth,
    ligatures: false,
    background: theme.background,
    foreground: theme.foreground,
    contentWidth: maxLineCells * cellWidth + pad.left + pad.right,
    contentHeight: contentHeight + pad.top + pad.bottom,
    ...(scrollY > 0 ? { camera: { x: 0, y: -scrollY, zoom: 1 } } : {}),
    ...(rects.length > 0 ? { rects } : {}),
    ...(paths.length > 0 ? { paths } : {}),
    lines: renderLines,
    code: lines.map((l) => l.spans.map((s) => s.text).join("")).join("\n"),
    lang: "bash",
    theme: theme.name,
  };

  const codeNode = h("Code", codeProps) as MediaElement<"Code", StructuredCodeProps>;

  let artwork: MediaElement;
  if (chromeStyle === false) {
    artwork = codeNode;
  } else {
    const radius = opts.radius ?? 12;
    const headerChildren: MediaElement[] =
      chromeStyle === "window"
        ? [
            Stack(
              { direction: "row", gap: 8, align: "center" },
              Fill({ width: 12, height: 12, radius: 6, color: "#ff5f56" }),
              Fill({ width: 12, height: 12, radius: 6, color: "#ffbd2e" }),
              Fill({ width: 12, height: 12, radius: 6, color: "#27ca40" }),
            ),
            Text(
              { variant: "label", size: 15, color: theme.gutterActive, fontFamily },
              chromeTitle,
            ),
          ]
        : [
            Fill({ width: 8, height: 8, radius: 4, color: theme.accent }),
            Text(
              { variant: "label", size: 14, color: theme.gutterActive, fontFamily },
              chromeTitle,
            ),
          ];

    artwork = Frame(
      {
        ...(opts.id !== undefined ? { id: opts.id } : {}),
        ...(opts.x !== undefined ? { x: opts.x } : {}),
        ...(opts.y !== undefined ? { y: opts.y } : {}),
        width,
        height: totalHeight,
        fill: theme.background,
        radius,
        overflow: "hidden",
        style: { border: `1px solid ${theme.border}` },
      },
      Stack(
        { width: "fill", height: "fill", direction: "column" },
        Stack(
          {
            direction: "row",
            width: "fill",
            height: chromeHeaderH,
            fill: theme.surface,
            pad: { x: 16 },
            gap: 12,
            align: "center",
          },
          ...headerChildren,
        ),
        Fill({ width: "fill", height: 1, color: theme.border }),
        codeNode,
      ),
    );
  }

  const bounds: AnchorRect = {
    x: opts.x ?? 0,
    y: opts.y ?? 0,
    width,
    height: totalHeight,
  };

  return {
    artwork,
    bounds,
    fontSize,
    lineHeightPx,
    cellWidth,
    cursor: cursorRect
      ? { ...cursorRect, y: cursorRect.y + chromeHeaderH }
      : null,
    diagnostics: [],
    toVisualFrame: (anchors) => panelVisualFrame(artwork, width, totalHeight, anchors, { x: 0, y: 0 }, opts.measurer),
    line(row: number): AnchorRect | undefined {
      if (row < 0 || row >= lines.length) return undefined;
      return {
        x: pad.left,
        y: chromeHeaderH + pad.top + row * lineHeightPx - scrollY,
        width: Math.max(0, width - pad.left - pad.right),
        height: lineHeightPx,
      };
    },
    cell(row: number, col: number): AnchorRect | undefined {
      if (row < 0 || row >= lines.length || col < 0) return undefined;
      return {
        x: pad.left + col * cellWidth,
        y: chromeHeaderH + pad.top + row * lineHeightPx - scrollY,
        width: cellWidth,
        height: lineHeightPx,
      };
    },
  };
}

/** Declarative `Terminal` component — thin wrapper over `layoutTerminal().artwork`. */
export function Terminal(props: TerminalProps): MediaElement {
  const numericWidth = typeof props.width === "number" ? props.width : 900;
  const numericHeight = typeof props.height === "number" ? props.height : undefined;
  const result = layoutTerminal(
    {
      ...(props.source !== undefined ? { source: props.source } : {}),
      ...(props.text !== undefined ? { text: props.text } : {}),
      ...(props.at !== undefined ? { at: props.at } : {}),
      ...(props.title !== undefined ? { title: props.title } : {}),
      ...(props.theme !== undefined ? { theme: props.theme } : {}),
    },
    {
      ...(props.id !== undefined ? { id: props.id } : {}),
      width: numericWidth,
      ...(numericHeight !== undefined ? { height: numericHeight } : {}),
      ...(props.x !== undefined ? { x: props.x } : {}),
      ...(props.y !== undefined ? { y: props.y } : {}),
      ...(props.theme !== undefined ? { theme: props.theme } : {}),
      ...(props.fontFamily !== undefined ? { fontFamily: props.fontFamily } : {}),
      ...(props.fontSize !== undefined ? { fontSize: props.fontSize } : {}),
      ...(props.lineHeight !== undefined ? { lineHeight: props.lineHeight } : {}),
      ...(props.pad !== undefined ? { pad: props.pad } : {}),
      ...(props.radius !== undefined ? { radius: props.radius } : {}),
      ...(props.chrome !== undefined ? { chrome: props.chrome } : {}),
      ...(props.cols !== undefined ? { cols: props.cols } : {}),
      ...(props.rows !== undefined ? { rows: props.rows } : {}),
      ...(props.measurer !== undefined ? { measurer: props.measurer } : {}),
    },
  );
  if (props.width === "fill" || props.height === "fill" || props.motion !== undefined || props.style !== undefined) {
    return {
      ...result.artwork,
      props: {
        ...result.artwork.props,
        ...(props.width === "fill" ? { width: "fill" } : {}),
        ...(props.height === "fill" ? { height: "fill" } : {}),
        ...(props.motion !== undefined ? { motion: props.motion } : {}),
        ...(props.style !== undefined ? { style: props.style } : {}),
      },
    };
  }
  return result.artwork;
}
