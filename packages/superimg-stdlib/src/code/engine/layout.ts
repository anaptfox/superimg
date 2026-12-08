//! `layoutCode()`: a code input becomes a queryable, structured media tree.
//!
//! Coordinate contract for the emitted `StructuredCodeProps`, matching the
//! HTML, SVG and DisplayList lowerers:
//!   - `lineHeight` is a multiplier of `fontSize` (`CodeLayout.lineHeightPx` is px).
//!   - All geometry is in content space: origin at the Code node's box inset by
//!     `pad`. The gutter spans `[0, gutter.width)`; `lines` start at
//!     `x = gutter.width`; token `x` already includes it; `y` is a row top.
//!   - `camera` is relative to the unpadded Code box and scales the padding too:
//!     `box + (x, y) + zoom * (pad + content)`.
//! Query results (`line`, `token`, ...) are post-camera, in the same space as
//! `bounds`, so they can position sibling overlays directly.

import { panelVisualFrame } from "../visual-frame.js";
import { h } from "../../tree/h.js";
import { ensureStructuredCodeLowerer } from "../../tree/lower-code.js";
import { Frame, type PadValue } from "../../tree/primitives.js";
import type {
  CodeCameraTransform,
  CodeDiagnostic,
  CodeFrame,
  CodeLayout,
  CodeLayoutInput,
  CodeLayoutOptions,
  CodeStepInput,
  HighlightedCode,
  LineSpec,
  ResolvedCodeStep,
  StructuredCodeProps,
  ThemeInput,
} from "../types.js";
import { frameCamera, interpolateLogZoomCamera } from "./camera.js";
import { badgeNode, chromeNodes, placeBadges, resolveChrome, type PlacedBadge } from "./chrome.js";
import { resolveEngineDeps, type CodeEngineDeps } from "./deps.js";
import { diffSegmentedFrames, type CodeFrameDiff } from "./diff.js";
import { completionPopup, editorCaret, editorSelection, keycapHud } from "./editor.js";
import {
  buildGeometry,
  gutterSpec,
  textRect,
  type GridMetrics,
  type Rect,
  type SideGeometry,
} from "./geometry.js";
import { prepareStep, type PreparedStep } from "./prepare.js";
import { createQueries } from "./query.js";
import {
  blendKeyed,
  blendRect,
  blendWave,
  clamp01,
  cursorLine,
  fitBox,
  gutter,
  lerp,
  movingTokens,
  overlayPaths,
  pillRects,
  rectOverlay,
  restingLines,
  round4,
  safeId,
  type MotionGrid,
  type PaintContext,
} from "./render.js";
import { createCodeSteps, mergeFolds } from "./steps.js";

export { interpolateLogZoomCamera } from "./camera.js";

const DEFAULT_FONT_FAMILY = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";
const MONOSPACE_RATIO = 0.6;

type InputObject<TState> = Exclude<CodeLayoutInput<TState>, string | HighlightedCode | CodeFrame<TState>>;

function applyOverrides<TState>(
  frame: CodeFrame<TState>,
  input: InputObject<TState>,
  deps: CodeEngineDeps,
): CodeFrame<TState> {
  const { focus, activeLine, values, annotations, folds, params, palette, title } = input;
  if ([focus, activeLine, values, annotations, folds, params, palette, title].every((value) => value === undefined)) {
    return frame;
  }
  const override = (step: ResolvedCodeStep<TState>): ResolvedCodeStep<TState> => ({
    ...step,
    ...(focus !== undefined ? { focusLines: deps.parseLineSpec(focus, step.lines.length) } : {}),
    ...(activeLine !== undefined ? { activeLine } : {}),
    ...(values !== undefined ? { values } : {}),
    ...(annotations !== undefined ? { annotations: [...step.annotations, ...annotations] } : {}),
    ...(folds !== undefined ? { folds: mergeFolds(step.folds, folds) } : {}),
    ...(params !== undefined ? { params: { ...step.params, ...params } } : {}),
    ...(palette !== undefined ? { palette: { ...step.palette, ...palette } } : {}),
    ...(title !== undefined ? { title } : {}),
  });
  const from = override(frame.from);
  const to = frame.from === frame.to ? from : override(frame.to);
  return {
    ...frame,
    from,
    to,
    ...(title !== undefined ? { title } : {}),
    ...(activeLine !== undefined ? { activeLine } : {}),
    ...(values !== undefined ? { values } : {}),
    ...(params !== undefined ? { params: { ...frame.params, ...params } } : {}),
  };
}

function resolveInput<TState>(
  input: CodeLayoutInput<TState>,
  opts: CodeLayoutOptions,
  deps: CodeEngineDeps,
): CodeFrame<TState> {
  const theme = (explicit?: ThemeInput) => {
    const chosen = opts.theme ?? explicit;
    return chosen !== undefined ? { theme: chosen } : {};
  };
  const timelineOptions = (explicit?: ThemeInput) => ({
    ...theme(explicit),
    ...(opts.tabSize !== undefined ? { tabSize: opts.tabSize } : {}),
  });
  const single = (step: CodeStepInput<TState>, explicit?: ThemeInput) =>
    createCodeSteps<TState>([step], timelineOptions(explicit), deps).sample({ step: 0 });

  if (typeof input === "string") return single({ code: input });
  if ("kind" in input) {
    return input.kind === "highlighted-code" ? single({ code: input }) : input;
  }
  if (input.source) {
    const { source } = input;
    const frame =
      source.kind === "code-timeline"
        ? source.sample(input.step !== undefined ? { step: input.step } : (input.at ?? 0))
        : source;
    return { ...applyOverrides(frame, input, deps), ...(input.theme !== undefined ? { theme: input.theme } : {}) };
  }
  const { source: _source, at: _at, step: _step, theme: inputTheme, code, ...step } = input;
  return single({ ...step, code: code ?? "" }, inputTheme);
}

function resolvePadding(pad: PadValue | undefined, fallback: number) {
  if (typeof pad === "number") return { top: pad, right: pad, bottom: pad, left: pad };
  if (!pad) return { top: fallback, right: fallback, bottom: fallback, left: fallback };
  return {
    top: pad.top ?? pad.y ?? 0,
    right: pad.right ?? pad.x ?? 0,
    bottom: pad.bottom ?? pad.y ?? 0,
    left: pad.left ?? pad.x ?? 0,
  };
}

interface Side {
  readonly geometry: SideGeometry;
  readonly camera: CodeCameraTransform;
  readonly badges: readonly PlacedBadge[];
  readonly contentHeight: number;
}

function defaultScope(frame: CodeFrame<unknown>, opts: CodeLayoutOptions): string {
  // Deterministic 32-bit FNV-1a hash so multiple id-less Code panels never collide in the DOM.
  let hash = 0x811c9dc5;
  const feed = (value: string) => {
    for (let i = 0; i < value.length; i++) {
      hash ^= value.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    hash ^= 0xff;
    hash = Math.imul(hash, 0x01000193);
  };
  feed(frame.from.code);
  feed(frame.to.code);
  feed(String(opts.x ?? 0));
  feed(String(opts.y ?? 0));
  feed(String(opts.width));
  feed(frame.title ?? "");
  return `c${(hash >>> 0).toString(36)}`;
}

export function layoutCode<TState = unknown>(
  input: CodeLayoutInput<TState>,
  opts: CodeLayoutOptions,
  engineDeps?: Partial<CodeEngineDeps>,
): CodeLayout<TState> {
  ensureStructuredCodeLowerer();
  const deps = resolveEngineDeps(engineDeps);
  const frame = resolveInput(input, opts, deps);
  const diagnostics: CodeDiagnostic[] = [];
  const scope = safeId(opts.id ?? defaultScope(frame, opts));
  const themeInput = opts.theme ?? frame.theme;
  const theme = deps.resolveTheme(themeInput);
  const fontFamily = opts.fontFamily ?? DEFAULT_FONT_FAMILY;
  const lineHeight = opts.lineHeight ?? 1.55;
  const tabSize = opts.tabSize ?? frame.tabSize ?? 2;
  const pad = resolvePadding(opts.pad, 20);
  const vimMode = frame.vimMode ?? frame.cursor?.mode;
  const chrome = resolveChrome(opts.chrome, opts.width, vimMode !== undefined);
  const top = chrome?.top ?? 0;
  const bottom = chrome?.bottom ?? 0;
  const originX = opts.x ?? 0;
  const originY = opts.y ?? 0;
  const viewportWidth = Math.max(1, opts.width - pad.left - pad.right);
  const viewportHeight =
    opts.height !== undefined ? Math.max(1, opts.height - top - bottom - pad.top - pad.bottom) : undefined;
  const lineNumbers = opts.lineNumbers !== undefined && opts.lineNumbers !== false;

  const progress = clamp01(frame.progress);
  const resting = frame.from === frame.to || progress <= 0 || progress >= 1;

  // ---- Metrics -------------------------------------------------------------

  const measure = (fontSize: number) => {
    const measured = opts.measurer?.measure("M", { fontFamily, fontSize });
    if (measured && measured.exact && measured.width > 0) return measured;
    if (measured) {
      diagnostics.push({
        code: "INEXACT_METRICS",
        severity: "info",
        message: `no exact metrics for ${fontFamily}; using a ${MONOSPACE_RATIO}em cell`,
      });
    }
    return { width: fontSize * MONOSPACE_RATIO, ascent: fontSize * 0.8, descent: fontSize * 0.2 };
  };
  const ratio = measure(100).width / 100;

  const metricsFor = (prepared: PreparedStep): GridMetrics => {
    let fontSize: number;
    if (typeof opts.fontSize === "number") fontSize = opts.fontSize;
    else {
      const min = opts.minFontSize ?? 16;
      const max = Math.max(min, opts.maxFontSize ?? 40);
      const columns = gutterSpec(prepared, lineNumbers).columns + prepared.columns;
      const byWidth = viewportWidth / (columns * ratio);
      const byHeight = viewportHeight !== undefined ? viewportHeight / (prepared.rows * lineHeight) : max;
      fontSize = Math.min(max, Math.max(min, Math.floor(Math.min(byWidth, byHeight))));
      while (
        viewportHeight !== undefined &&
        fontSize > min &&
        prepared.rows * Math.round(fontSize * lineHeight) > viewportHeight
      ) {
        fontSize--;
      }
    }
    const measured = measure(fontSize);
    return {
      fontSize,
      lineHeightPx: Math.round(fontSize * lineHeight),
      cellWidth: measured.width,
      ascent: measured.ascent,
      descent: measured.descent,
    };
  };

  // ---- Sides ---------------------------------------------------------------

  const cameraFor = (geometry: SideGeometry): CodeCameraTransform => {
    const identity = { x: 0, y: 0, zoom: 1 };
    if (!opts.camera) return identity;
    const options = opts.camera === "auto" ? {} : opts.camera;
    const focus = options.focus ?? "auto";
    const { step, caret } = geometry.prepared;
    let target: Rect | undefined;
    if (typeof focus === "object" && !Array.isArray(focus) && "width" in focus) {
      target = { x: focus.x - originX - pad.left, y: focus.y - originY - top - pad.top, width: focus.width, height: focus.height };
    } else {
      let lines: readonly number[];
      if (focus === "cursor") {
        const line = frame.cursor?.line ?? caret?.line ?? step.activeLine;
        lines = line !== undefined ? [line] : [];
      } else if (focus === "auto") {
        lines = [...step.focusLines, ...(step.activeLine !== undefined ? [step.activeLine] : [])];
      } else lines = deps.parseLineSpec(focus as LineSpec, geometry.prepared.lines.length);
      const rects = lines.flatMap((line) => {
        let rect = textRect(geometry, line, undefined, deps);
        if (!rect) return [];
        for (const lens of geometry.prepared.lenses.get(line) ?? []) {
          const end = geometry.gutterWidth + (lens.column + deps.stringCellWidth(lens.text)) * geometry.metrics.cellWidth;
          rect = { ...rect, width: Math.max(rect.width, end - rect.x) };
        }
        const row = geometry.rows[line - 1]!;
        // A folded target resolves to its pill.
        const pill = row.visibility === 0 ? geometry.pills.find((p) => p.prepared.fold.id === row.foldId) : undefined;
        return [pill?.rect ?? rect];
      });
      if (rects.length > 0) {
        const y = Math.min(...rects.map((rect) => rect.y));
        target = {
          // Starting at zero keeps line numbers in shot.
          x: 0,
          y,
          width: Math.max(...rects.map((rect) => rect.x + rect.width)),
          height: Math.max(...rects.map((rect) => rect.y + rect.height)) - y,
        };
        if (
          focus === "cursor" &&
          frame.cursor &&
          (target.width + geometry.metrics.cellWidth) * (options.zoom ?? 1) > viewportWidth
        ) {
          const { cellWidth, lineHeightPx } = geometry.metrics;
          target = {
            x: geometry.gutterWidth + frame.cursor.col * cellWidth,
            y,
            width: cellWidth,
            height: lineHeightPx,
          };
        }
      }
    }
    const cursorWidth = focus === "cursor" && frame.cursor
      ? geometry.gutterWidth + (frame.cursor.col + 1) * geometry.metrics.cellWidth
      : 0;
    return frameCamera(target, {
      viewport: { width: viewportWidth, height: viewportHeight ?? geometry.rowsHeight },
      content: { width: Math.max(geometry.contentWidth, cursorWidth), height: geometry.rowsHeight },
      padding: options.padding ?? geometry.metrics.lineHeightPx,
      ...(options.zoom !== undefined ? { zoom: options.zoom } : {}),
      ...(options.maxZoom !== undefined ? { maxZoom: options.maxZoom } : {}),
    });
  };

  const buildSide = (step: ResolvedCodeStep<TState>): Side => {
    const prepared = prepareStep(step, { tabSize, reveal: clamp01(opts.reveal ?? 1), deps }, diagnostics);
    const metrics = metricsFor(prepared);
    const geometry = buildGeometry(
      prepared,
      metrics,
      {
        scope,
        theme,
        deps,
        lineNumbers,
        viewportWidth,
        dimOpacity: clamp01(opts.dimOpacity ?? 0.32),
        semanticHits: opts.semanticHits === true,
      },
      diagnostics,
    );
    const camera = cameraFor(geometry);
    const view = (rect: Rect): Rect => ({
      x: camera.x + camera.zoom * rect.x,
      y: camera.y + camera.zoom * rect.y,
      width: camera.zoom * rect.width,
      height: camera.zoom * rect.height,
    });
    const codeRects = geometry.rows.flatMap((row) => {
      if (row.visibility <= 0 || row.line.segments.length === 0) return [];
      return [view(textRect(geometry, row.line.line, undefined, deps)!)];
    });
    const badges = placeBadges(
      geometry.badges.map((request) => {
        const row = geometry.rows.find((candidate) => request.anchor.y === candidate.y && candidate.visibility > 0)!;
        const end = geometry.gutterWidth + deps.stringCellWidth(row.line.text) * metrics.cellWidth;
        return { ...request, anchor: view(request.anchor), lineEndX: camera.x + camera.zoom * end };
      }),
      [...codeRects, ...geometry.pills.filter((pill) => pill.opacity > 0).map((pill) => view(pill.rect))],
      {
        left: -pad.left,
        top: -pad.top,
        right: viewportWidth + pad.right,
        bottom: viewportHeight !== undefined ? viewportHeight + pad.bottom : Number.POSITIVE_INFINITY,
      },
      metrics.fontSize * camera.zoom,
      deps,
    );
    // Auto height grows to hold badges that hang below the last row.
    const contentHeight =
      viewportHeight ?? Math.max(geometry.rowsHeight, ...badges.map((badge) => badge.y + badge.height));
    if (!opts.camera) {
      if (geometry.contentWidth > viewportWidth + 0.5) {
        diagnostics.push({ code: "CODE_OVERFLOW_X", severity: "warning", message: "the longest line is wider than the code box" });
      }
      if (geometry.rowsHeight > contentHeight + 0.5) {
        diagnostics.push({ code: "CODE_OVERFLOW_Y", severity: "warning", message: "the code is taller than the code box" });
      }
    }
    return { geometry, camera, badges, contentHeight };
  };

  const fromSide = resting ? undefined : buildSide(frame.from);
  const onlySide = resting ? buildSide(progress <= 0 && frame.from !== frame.to ? frame.from : frame.to) : undefined;
  const a: Side = fromSide ?? onlySide!;
  const b: Side = onlySide ?? buildSide(frame.to);
  const p = resting ? 1 : progress;
  const active = resting || p >= 0.5 ? b : a;
  const diff: CodeFrameDiff | undefined = resting
    ? undefined
    : diffSegmentedFrames(a.geometry.prepared.lines, b.geometry.prepared.lines);

  const metric = (key: keyof GridMetrics) => lerp(a.geometry.metrics[key], b.geometry.metrics[key], p);
  const fontSize = round4(metric("fontSize"));
  const lineHeightPx = round4(metric("lineHeightPx"));
  const cellWidth = round4(metric("cellWidth"));
  const contentHeight = lerp(a.contentHeight, b.contentHeight, p);
  const contentWidth = lerp(a.geometry.contentWidth, b.geometry.contentWidth, p);
  const camera = resting ? b.camera : interpolateLogZoomCamera(a.camera, b.camera, p);
  const height = opts.height ?? round4(top + pad.top + contentHeight + pad.bottom + bottom);

  // ---- Paint ---------------------------------------------------------------

  const paint: PaintContext = {
    scope,
    theme,
    deps,
    semanticHits: opts.semanticHits === true,
    relativeNumbers: opts.lineNumbers === "relative",
    lineNumbers,
    ...(frame.cursor ? { cursorLine: frame.cursor.line } : {}),
  };

  const grid: MotionGrid = {
    gutterWidth: lerp(a.geometry.gutterWidth, b.geometry.gutterWidth, p),
    cellWidth,
    lineHeightPx,
  };
  const sideRects = (side: Side) => [...side.geometry.rects, ...pillRects(side.geometry, theme)];
  const rects = (
    resting
      ? sideRects(b)
      : blendKeyed(sideRects(a), sideRects(b), p, blendRect, {
          from: fitBox(a.geometry, grid),
          to: fitBox(b.geometry, grid),
        })
  )
    .filter((rect) => rect.opacity > 0)
    .map((rect) => rectOverlay(rect, scope));
  const caret = active.geometry.prepared.caret;
  const editorGrid = { side: active.geometry, cellWidth, lineHeight: lineHeightPx };
  let cursorLocal: Rect | null = null;
  if (frame.selection) {
    rects.push(...editorSelection(editorGrid, frame.selection, { scope, width: viewportWidth, camera, theme, deps }));
  }
  if (frame.cursor) {
    cursorLocal = editorCaret(editorGrid, frame.cursor) ?? null;
    if (cursorLocal && frame.cursor.visible !== false) {
      rects.push({
        ...cursorLocal,
        id: `${scope}-caret`,
        fill: theme.cursor,
        ...(frame.cursor.style === "block" ? { opacity: 0.48 } : {}),
        layer: "over",
      });
    }
  } else if (caret) {
    cursorLocal = {
      x: active.geometry.gutterWidth + caret.column * active.geometry.metrics.cellWidth,
      y: active.geometry.rows[caret.line - 1]!.y,
      width: Math.max(2, Math.round(cellWidth * 0.14)),
      height: lineHeightPx,
    };
    rects.push({
      id: `${scope}-caret`,
      x: round4(cursorLocal.x),
      y: round4(cursorLocal.y),
      width: cursorLocal.width,
      height: round4(cursorLocal.height),
      fill: theme.cursor,
      layer: "over",
    });
  } else {
    const line = active.geometry.prepared.step.activeLine;
    const row = line !== undefined ? active.geometry.rows[line - 1] : undefined;
    if (row && row.visibility > 0) {
      cursorLocal = {
        x: active.geometry.gutterWidth + (row.line.segments[0]?.column ?? 0) * cellWidth,
        y: row.y,
        width: cellWidth,
        height: lineHeightPx,
      };
    }
  }

  const waves = (
    resting
      ? b.geometry.waves
      : blendKeyed(a.geometry.waves, b.geometry.waves, p, blendWave, {
          from: fitBox(a.geometry, grid),
          to: fitBox(b.geometry, grid),
        })
  ).filter((wave) => wave.opacity > 0);
  const arrowsOf = (side: Side) =>
    side.geometry.arrow
      ? [{
          key: "arrow",
          ...side.geometry.arrow,
          x: side.geometry.metrics.cellWidth * 0.35,
          width: side.geometry.metrics.cellWidth,
          height: side.geometry.metrics.lineHeightPx,
        }]
      : [];
  const arrows = resting
    ? arrowsOf(b)
    : blendKeyed(arrowsOf(a), arrowsOf(b), p, (from, to, t) => ({ ...to, y: lerp(from.y, to.y, t) }));
  const paths = overlayPaths(waves, arrows.filter((arrow) => arrow.opacity > 0));

  const gutterProps = gutter(a.geometry, b.geometry, p, grid, paint);
  const hitRegions = active.geometry.hits.map((hit) => ({
    ...hit,
    x: round4(hit.x),
    y: round4(hit.y),
    width: round4(hit.width),
    height: round4(hit.height),
  }));

  const source = active.geometry.prepared.lines
    .flatMap((line, i) => {
      const limit = active.geometry.prepared.revealed[i]!;
      if (limit < 0) return [];
      return [limit === Number.POSITIVE_INFINITY ? line.text : Array.from(line.text).slice(0, limit).join("")];
    })
    .join("\n");

  const codeHeight = round4(height - top - bottom);
  const codeProps: StructuredCodeProps = {
    id: `${scope}-surface`,
    x: 0,
    y: top,
    width: opts.width,
    height: codeHeight,
    pad,
    overflow: "hidden",
    codeScope: scope,
    fontFamily,
    fontSize,
    lineHeight: Math.round((lineHeightPx / fontSize) * 1e6) / 1e6,
    cellWidth,
    ligatures: opts.ligatures ?? false,
    tabSize,
    background: theme.background,
    foreground: theme.foreground,
    contentWidth: round4(contentWidth),
    contentHeight: round4(contentHeight),
    // The engine frames the padded viewport; lowerers scale about the box corner.
    ...(opts.camera
      ? {
          camera: {
            x: round4(camera.x + pad.left * (1 - camera.zoom)),
            y: round4(camera.y + pad.top * (1 - camera.zoom)),
            zoom: round4(camera.zoom),
          },
        }
      : {}),
    ...(gutterProps ? { gutter: gutterProps } : {}),
    ...(rects.length > 0 ? { rects } : {}),
    ...(paths.length > 0 ? { paths } : {}),
    ...(diff
      ? { tokens: movingTokens(a.geometry, b.geometry, diff, p, grid, paint) }
      : { lines: restingLines(b.geometry, paint) }),
    ...(hitRegions.length > 0 ? { hitRegions } : {}),
    code: source,
    lang: frame.lang,
    theme: theme.name,
  };

  const badges = (resting ? b.badges : blendKeyed(a.badges, b.badges, p, blendRect)).filter(
    (badge) => badge.opacity > 0,
  );
  const position = frame.cursor?.line ?? cursorLine(active.geometry);
  const decorations = chrome
    ? chromeNodes(chrome, {
        width: opts.width,
        height,
        theme,
        fontFamily,
        title: frame.title,
        lang: frame.lang,
        line: position,
        column:
          (frame.cursor?.col ?? caret?.column ?? active.geometry.rows[position - 1]?.line.segments[0]?.column ?? 0) + 1,
        ...(vimMode !== undefined ? { vimMode } : {}),
        ...(frame.commandBar !== undefined ? { commandBar: frame.commandBar } : {}),
        deps,
      })
    : [];
  const editorContext = {
    scope,
    theme,
    fontFamily,
    fontSize,
    deps,
    viewport: { x: pad.left, y: top + pad.top, width: viewportWidth, height: codeHeight - pad.top - pad.bottom },
  };
  const popup = frame.completionMenu && completionPopup(frame.completionMenu, editorGrid, camera, editorContext);
  const keycaps = keycapHud(frame, opts.hud, editorContext);

  // The wrapper is unconditional so node identity survives badges coming and going.
  const artwork = Frame(
    {
      ...(opts.id !== undefined ? { id: opts.id } : {}),
      x: originX,
      y: originY,
      width: opts.width,
      height,
      radius: opts.radius ?? 12,
      overflow: "hidden",
      fill: theme.background,
    },
    h<"Code", StructuredCodeProps>("Code", codeProps),
    ...decorations,
    ...badges.map((badge) =>
      badgeNode(badge, `${scope}-${safeId(badge.key)}`, { x: pad.left, y: top + pad.top }, theme, fontFamily),
    ),
    ...(keycaps ? [keycaps] : []),
    ...(popup ? [popup] : []),
  );

  // ---- Queries -------------------------------------------------------------

  const queries = createQueries({
    active: active.geometry,
    other: (active === b ? a : b).geometry,
    diff,
    activeIsTarget: active === b,
    weight: resting ? 1 : active === b ? p : 1 - p,
    camera: opts.camera ? camera : { x: 0, y: 0, zoom: 1 },
    origin: { x: originX + pad.left, y: originY + top + pad.top },
    baseline: (lineHeightPx - metric("ascent") - metric("descent")) / 2 + metric("ascent"),
    viewportWidth,
    paint,
  });

  return {
    artwork,
    bounds: { x: originX, y: originY, width: opts.width, height },
    contentBounds: {
      x: originX + pad.left,
      y: originY + top + pad.top,
      width: viewportWidth,
      height: round4(codeHeight - pad.top - pad.bottom),
    },
    fontSize,
    lineHeightPx,
    cellWidth,
    state: frame.state,
    cursor: cursorLocal ? queries.anchored(cursorLocal) : null,
    diagnostics: [...new Map(diagnostics.map((item) => [`${item.code}:${item.message}`, item])).values()],
    line: queries.line,
    range: queries.range,
    token: queries.token,
    match: queries.match,
    anchor: queries.anchor,
    toVisualFrame: (anchors) => panelVisualFrame(artwork, opts.width, height, anchors, { x: originX, y: originY }, opts.measurer),
  };
}
