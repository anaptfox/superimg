//! `@foxworth/superimg/code` — Unified Developer Code & Terminal Engine.
//!
//! 5 canonical exports:
//!   - `Code` / `code` (`code.steps`, `code.fromDiff`, `code.fromMarkdown`)
//!   - `Terminal` / `terminal` (`terminal.tape`, `terminal.fromCast`)
//!   - `layout` (polymorphic queryable geometry for Code and Terminal)

import type { MediaElement } from "../tree/node-types.js";
import { ensureStructuredCodeLowerer } from "../tree/lower-code.js";
import { parseDirectives, parseLineSpec } from "./annotations.js";
import { synthesizeKeystrokeAudio } from "./audio/keystroke-synth.js";
import {
  CodeLayoutError,
  createCodeFromDiff,
  createCodeFromMarkdown,
  createCodeSteps,
  diffCodeFrames as diffCodeFramesWithDeps,
  interpolateLogZoomCamera,
  layoutCode as layoutCodeWithDeps,
  parseDurationSeconds,
  parseUnifiedDiff,
  type CodeEngineDeps,
  type DiffCodeFramesOptions,
  type DiffInputLine,
  type FromDiffOptions,
  type FromMarkdownOptions,
} from "./engine/index.js";
import {
  createTerminalTape,
  highlightShellCommand,
  layoutTerminal,
  parseAnsiLines,
  parseAsciinemaCast,
  Terminal,
  type FromCastOptions,
  type TerminalTapeOptions,
} from "./terminal/index.js";
import { getThemes, resolveTheme, THEMES, tokenColor } from "./themes.js";
import { createCodeTape } from "./tape/tape.js";
import { fromHighlightedCode, getLangs, normalizeLang, tokenizeCode } from "./tokenize.js";
import type {
  CodeLayout,
  CodeLayoutInput,
  CodeLayoutOptions,
  CodeProps,
  CodeStepInput,
  CodeTapeOptions,
  CodeTimeline,
  CodeTimelineOptions,
  TerminalLayout,
  TerminalLayoutInput,
  TerminalLayoutOptions,
  TerminalTimeline,
} from "./types.js";
import { expandTabs, stringCellWidth } from "./wcwidth.js";

const CODE_ENGINE_DEPS: CodeEngineDeps = Object.freeze({
  tokenizeCode,
  parseDirectives,
  parseLineSpec,
  resolveTheme,
  tokenColor,
  expandTabs,
  stringCellWidth,
});

// ---------------------------------------------------------------------------
// Unified Timeline Builders (`code` & `terminal`)
// ---------------------------------------------------------------------------

export const code = {
  tape<TState = unknown>(initial?: string, opts?: CodeTapeOptions) {
    return createCodeTape<TState>(initial, opts, CODE_ENGINE_DEPS, (events, duration, audio) =>
      synthesizeKeystrokeAudio(events, duration, audio).clip,
    );
  },
  steps<TState = unknown>(
    steps: readonly CodeStepInput<TState>[],
    opts?: CodeTimelineOptions,
  ): CodeTimeline<TState> {
    return createCodeSteps(steps, opts, CODE_ENGINE_DEPS);
  },
  fromDiff(unifiedDiff: string, opts?: FromDiffOptions): CodeTimeline {
    return createCodeFromDiff(unifiedDiff, opts, CODE_ENGINE_DEPS);
  },
  fromMarkdown(markdown: string, opts?: FromMarkdownOptions): CodeTimeline<{ prose: string }> {
    return createCodeFromMarkdown(markdown, opts, CODE_ENGINE_DEPS);
  },
} as const;

export const terminal = {
  tape(opts?: TerminalTapeOptions) {
    return createTerminalTape(opts);
  },
  fromCast(asciinemaV2: string, opts?: FromCastOptions): TerminalTimeline {
    return parseAsciinemaCast(asciinemaV2, opts);
  },
} as const;

// ---------------------------------------------------------------------------
// Polymorphic Queryable `layout()` (Code & Terminal)
// ---------------------------------------------------------------------------

function isTerminalInput(input: CodeLayoutInput<unknown> | TerminalLayoutInput): input is TerminalLayoutInput {
  if (typeof input === "string") return false;
  if ("kind" in input && input.kind === "terminal-frame") return true;
  if ("source" in input && input.source && typeof input.source === "object" && "kind" in input.source) {
    const k = (input.source as { kind?: unknown }).kind;
    if (k === "terminal-frame" || k === "terminal-timeline") return true;
  }
  if ("text" in input && typeof input.text === "string" && !("code" in input) && !("source" in input)) {
    return true;
  }
  return false;
}

export function layout<TState = unknown>(
  input: CodeLayoutInput<TState>,
  opts: CodeLayoutOptions,
): CodeLayout<TState>;
export function layout(
  input: TerminalLayoutInput,
  opts: TerminalLayoutOptions,
): TerminalLayout;
export function layout(
  input: CodeLayoutInput<unknown> | TerminalLayoutInput,
  opts: CodeLayoutOptions | TerminalLayoutOptions,
): CodeLayout<unknown> | TerminalLayout {
  if (isTerminalInput(input)) {
    return layoutTerminal(input, opts as TerminalLayoutOptions);
  }
  return layoutCodeWithDeps(input as CodeLayoutInput<unknown>, opts as CodeLayoutOptions, CODE_ENGINE_DEPS);
}

// ---------------------------------------------------------------------------
// Declarative `Code()` Component
// ---------------------------------------------------------------------------

export function Code<TState = unknown>(props: CodeProps<TState> = {}): MediaElement {
  ensureStructuredCodeLowerer();
  if (props.width === "fill") {
    throw new CodeLayoutError(
      "INVALID_SIZE",
      'Code() requires a numeric width (got "fill"); pass an explicit pixel width (e.g. width: 960).',
    );
  }
  if (props.height === "fill") {
    throw new CodeLayoutError(
      "INVALID_SIZE",
      'Code() requires a numeric height when set (got "fill"); omit height to fit content or pass a pixel number.',
    );
  }
  const numericWidth = typeof props.width === "number" ? props.width : 960;
  const numericHeight = typeof props.height === "number" ? props.height : undefined;

  const result = layoutCodeWithDeps<TState>(
    {
      ...(props.source !== undefined ? { source: props.source } : {}),
      ...(props.code !== undefined ? { code: props.code } : {}),
      ...(props.at !== undefined ? { at: props.at } : {}),
      ...(props.step !== undefined ? { step: props.step } : {}),
      ...(props.lang !== undefined ? { lang: props.lang } : {}),
      ...(props.theme !== undefined ? { theme: props.theme } : {}),
      ...(props.title !== undefined ? { title: props.title } : {}),
      ...(props.focus !== undefined ? { focus: props.focus } : {}),
      ...(props.activeLine !== undefined ? { activeLine: props.activeLine } : {}),
      ...(props.values !== undefined ? { values: props.values } : {}),
      ...(props.annotations !== undefined ? { annotations: props.annotations } : {}),
      ...(props.folds !== undefined ? { folds: props.folds } : {}),
      ...(props.params !== undefined ? { params: props.params } : {}),
      ...(props.palette !== undefined ? { palette: props.palette } : {}),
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
      ...(props.minFontSize !== undefined ? { minFontSize: props.minFontSize } : {}),
      ...(props.maxFontSize !== undefined ? { maxFontSize: props.maxFontSize } : {}),
      ...(props.lineHeight !== undefined ? { lineHeight: props.lineHeight } : {}),
      ...(props.pad !== undefined ? { pad: props.pad } : {}),
      ...(props.radius !== undefined ? { radius: props.radius } : {}),
      ...(props.lineNumbers !== undefined ? { lineNumbers: props.lineNumbers } : {}),
      ...(props.ligatures !== undefined ? { ligatures: props.ligatures } : {}),
      ...(props.tabSize !== undefined ? { tabSize: props.tabSize } : {}),
      ...(props.chrome !== undefined ? { chrome: props.chrome } : {}),
      ...(props.hud !== undefined ? { hud: props.hud } : {}),
      ...(props.camera !== undefined ? { camera: props.camera } : {}),
      ...(props.reveal !== undefined ? { reveal: props.reveal } : {}),
      ...(props.dimOpacity !== undefined ? { dimOpacity: props.dimOpacity } : {}),
      ...(props.measurer !== undefined ? { measurer: props.measurer } : {}),
      ...(props.semanticHits !== undefined ? { semanticHits: props.semanticHits } : {}),
    },
    CODE_ENGINE_DEPS,
  );

  if (
    props.motion !== undefined ||
    props.style !== undefined ||
    props.opacity !== undefined ||
    props.blendMode !== undefined ||
    props.className !== undefined
  ) {
    return {
      ...result.artwork,
      props: {
        ...result.artwork.props,
        ...(props.motion !== undefined ? { motion: props.motion } : {}),
        ...(props.style !== undefined ? { style: props.style } : {}),
        ...(props.opacity !== undefined ? { opacity: props.opacity } : {}),
        ...(props.blendMode !== undefined ? { blendMode: props.blendMode } : {}),
        ...(props.className !== undefined ? { className: props.className } : {}),
      },
    };
  }
  return result.artwork;
}

export function diffCodeFrames(
  fromLines: readonly DiffInputLine[] | readonly import("./types.js").LexLine[],
  toLines: readonly DiffInputLine[] | readonly import("./types.js").LexLine[],
  opts: DiffCodeFramesOptions = {},
) {
  return diffCodeFramesWithDeps(fromLines, toLines, {
    ...opts,
    deps: { ...CODE_ENGINE_DEPS, ...opts.deps },
  });
}

export {
  Terminal,
  layoutTerminal,
  THEMES,
  getThemes,
  resolveTheme,
  tokenColor,
  getLangs,
  normalizeLang,
  tokenizeCode,
  fromHighlightedCode,
  parseDirectives,
  parseLineSpec,
  parseAnsiLines,
  highlightShellCommand,
  parseUnifiedDiff,
  interpolateLogZoomCamera,
  parseDurationSeconds,
  CodeLayoutError,
};

export type {
  FromDiffOptions,
  FromMarkdownOptions,
  FromCastOptions,
  TerminalTapeOptions,
  CodeEngineDeps,
};
export type * from "./types.js";
