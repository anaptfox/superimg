//! Canonical public and internal types for `@foxworth/superimg/code`.

import type { VisualFrame } from "../scene-types.js";
import type { MediaBlendMode, MediaElement, MediaProps } from "../tree/node-types.js";
import type { BoxProps } from "../tree/primitives.js";
import type { TextMeasurer } from "../svg/measure.js";

export type {
  CodeRun,
  CodeLineRender,
  CodeTokenRender,
  CodeGutterCell,
  CodeGutter,
  CodeRectOverlay,
  CodePathOverlay,
  CodeCameraTransform,
  CodeHitRegion,
  StructuredCodeProps,
} from "../tree/structured-code.js";
export { isStructuredCodeProps } from "../tree/structured-code.js";

// ---------------------------------------------------------------------------
// Languages, Themes & Tokenization
// ---------------------------------------------------------------------------

export type LangName =
  | "typescript"
  | "ts"
  | "tsx"
  | "javascript"
  | "js"
  | "jsx"
  | "python"
  | "py"
  | "rust"
  | "rs"
  | "go"
  | "swift"
  | "json"
  | "html"
  | "css"
  | "bash"
  | "sh"
  | "shell"
  | "zsh"
  | "sql"
  | "diff"
  | "markdown"
  | "md"
  | "yaml"
  | "yml"
  | "text"
  | "plain";

export type ThemeName =
  | "tokyo-night"
  | "catppuccin-mocha"
  | "catppuccin-latte"
  | "rose-pine"
  | "gruvbox-dark"
  | "vitesse-dark"
  | "vitesse-light"
  | "one-dark-pro"
  | "night-owl"
  | "kanagawa"
  | "midnight"
  | "dark-plus"
  | "github-dark"
  | "github-light"
  | "dracula"
  | "nord";

export type TokenKind =
  | "plain"
  | "keyword"
  | "control"
  | "type"
  | "function"
  | "property"
  | "variable"
  | "string"
  | "template"
  | "number"
  | "boolean"
  | "comment"
  | "operator"
  | "punctuation"
  | "tag"
  | "attr"
  | "decorator"
  | "regex"
  | "diff-add"
  | "diff-del"
  | "diff-hunk";

export interface CodeTheme {
  readonly name: string;
  readonly appearance: "dark" | "light";
  readonly background: string;
  readonly foreground: string;
  readonly surface: string;
  readonly border: string;
  readonly gutter: string;
  readonly gutterActive: string;
  readonly selection: string;
  readonly lineHighlight: string;
  readonly cursor: string;
  readonly accent: string;
  readonly diffAddBg: string;
  readonly diffAddBorder: string;
  readonly diffDelBg: string;
  readonly diffDelBorder: string;
  readonly error: string;
  readonly warning: string;
  readonly info: string;
  readonly tokens: {
    readonly keyword: string;
    readonly control?: string;
    readonly type: string;
    readonly function: string;
    readonly property: string;
    readonly variable?: string;
    readonly string: string;
    readonly template?: string;
    readonly number: string;
    readonly boolean?: string;
    readonly comment: string;
    readonly operator: string;
    readonly punctuation: string;
    readonly tag: string;
    readonly attr: string;
    readonly decorator: string;
    readonly regex?: string;
    readonly diffAdd?: string;
    readonly diffDel?: string;
    readonly diffHunk?: string;
  };
  /** Standard 16 ANSI colors for terminal rendering (indices 0..15). */
  readonly ansi?: readonly string[];
}

export type ThemeInput = ThemeName | CodeTheme;

export interface LexToken {
  readonly text: string;
  readonly kind: TokenKind;
  readonly color?: string;
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly underline?: boolean;
}

export interface LexLine {
  readonly tokens: readonly LexToken[];
}

/** Pre-tokenized code input (e.g. from build-time Shiki / Twoslash). */
export interface HighlightedCode {
  readonly kind: "highlighted-code";
  readonly lang?: LangName;
  readonly theme?: ThemeInput;
  readonly lines: readonly LexLine[];
  readonly annotations?: readonly CodeAnnotation[];
  readonly directives?: Omit<ParsedDirectives, "code" | "annotations">;
}

// ---------------------------------------------------------------------------
// Annotations, Folds, Anchors & Params
// ---------------------------------------------------------------------------

export type LineSpec =
  | number
  | string // e.g. "2-5", "1,3-4"
  | readonly (number | readonly [number, number])[];

export type AnnotationKind = "type" | "error" | "warning" | "inline" | "callout" | "mark";

export interface CodeAnnotation {
  readonly id?: string;
  readonly kind: AnnotationKind;
  /** 1-based source line number (or range [start, end]). */
  readonly line: number;
  readonly endLine?: number;
  /** Optional inline token / regex match within the line. */
  readonly match?: string | RegExp;
  readonly nth?: number;
  readonly text?: string;
  readonly color?: string;
  readonly placement?: "above" | "below" | "right" | "auto";
}

export interface CodeFold {
  readonly id: string;
  /** 1-based inclusive start and end source lines. */
  readonly startLine: number;
  readonly endLine: number;
  readonly label?: string;
  /** 0 = completely folded (pill), 1 = completely unfolded. Default: 0 when folded. */
  readonly open?: number;
}

export interface CodeAnchorSpec {
  readonly name: string;
  readonly line: number;
  readonly match?: string | RegExp;
}

export interface CodeConceptSpec {
  readonly id: string;
  readonly line: number;
  readonly match?: string | RegExp;
  readonly label?: string;
}

export interface CodeDiffLine {
  readonly line: number;
  readonly kind: "add" | "del";
}

export interface CodeParam {
  readonly value: string | number;
  readonly range?: readonly [number, number];
  readonly visual?: "pill" | "plain";
  readonly color?: string;
  readonly semanticId?: string;
}

export interface ParsedDirectives {
  /** Source code with directive comment lines stripped. */
  readonly code: string;
  /** 1-based lines focused via `// !focus`. Empty when no focus directive present. */
  readonly focusLines: readonly number[];
  readonly annotations: readonly CodeAnnotation[];
  readonly diffLines: readonly CodeDiffLine[];
  readonly folds: readonly CodeFold[];
  readonly anchors: readonly CodeAnchorSpec[];
  readonly concepts: readonly CodeConceptSpec[];
  /** Explicit entityId tags keyed by `line:match` from `// !entity[tok] id`. */
  readonly entities: Readonly<Record<string, string>>;
}

// ---------------------------------------------------------------------------
// Geometry & Query Types
// ---------------------------------------------------------------------------

export interface AnchorRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly baselineY?: number;
  /** True when the queried line/token is currently collapsed inside a fold pill. */
  readonly folded?: boolean;
  readonly foldId?: string;
}

export interface TokenAnchor extends AnchorRect {
  readonly text: string;
  readonly line: number;
  readonly column: number;
  readonly color?: string;
  readonly entityId?: string;
}

export interface CodeDiagnostic {
  readonly code: string;
  readonly message: string;
  readonly severity: "error" | "warning" | "info";
}

// ---------------------------------------------------------------------------
// Resolve, Audio & Duration Contracts (structurally compatible with ResolveResult)
// ---------------------------------------------------------------------------

export type DurationInput = number | string;

export type KeystrokeAudioProfile = "tactile-switch" | "topre" | "soft-laptop";

export type KeystrokeSoundKind =
  | "key"
  | "space"
  | "enter"
  | "backspace"
  | "escape"
  | "mode"
  | "autocomplete"
  | "error";

export interface KeystrokeSoundEvent {
  readonly timeSeconds: number;
  readonly kind: KeystrokeSoundKind;
  /** Optional key label for deterministic per-key acoustic variation. */
  readonly key?: string;
}

export interface KeystrokeAudioOptions {
  readonly profile?: KeystrokeAudioProfile;
  /** Gain in [0, 1] (default 0.5). */
  readonly volume?: number;
  /** Sample rate in Hz (default 22050 — crisp transients, compact WAV). */
  readonly sampleRate?: 16000 | 22050 | 44100;
  /** Deterministic seed for subtle organic micro-variations. */
  readonly seed?: number | string;
}

export interface TapeResolveOptions {
  /** Bake one data-URI WAV clip on the authored clock, up to 600 seconds. */
  readonly audio?: boolean | KeystrokeAudioOptions;
}

export interface CodeAudioClip {
  id: string;
  label?: string;
  showInTimeline: boolean;
  src: string;
  role: "sfx";
  at?: `${number}s`;
  volume?: number;
}

export interface CodeResolveResult {
  readonly duration: `${number}s`;
  readonly phases: Record<string, string>;
  readonly markers: Array<{ id: string; at: number | string; label?: string }>;
  readonly cues: Array<{ id: string; start: number | string; end: number | string; still?: number | string }>;
  readonly audio?: CodeAudioClip;
}

// ---------------------------------------------------------------------------
// Code Timeline (Steps / Diff / Markdown / Traces)
// ---------------------------------------------------------------------------

export interface CodeStepInput<TState = unknown> {
  readonly id?: string;
  /** Source code or pre-tokenized code. Omit to inherit previous step's code. */
  readonly code?: string | HighlightedCode;
  readonly lang?: LangName;
  readonly title?: string;
  readonly focus?: LineSpec;
  /** 1-based execution pointer line (for traces). */
  readonly activeLine?: number;
  /** Inline value lenses displayed at line ends (e.g. `{ mid: 3 }`). */
  readonly values?: Readonly<Record<string, unknown>>;
  readonly annotations?: readonly CodeAnnotation[];
  readonly folds?: readonly CodeFold[];
  /** Fold ids to collapse (`fold`) or expand (`unfold`) relative to directives. */
  readonly fold?: readonly string[];
  readonly unfold?: readonly string[];
  readonly params?: Readonly<Record<string, CodeParam>>;
  /** Optional per-identifier custom color overrides (e.g. shared semantic palette). */
  readonly palette?: Readonly<Record<string, string>>;
  readonly hold?: DurationInput;
  readonly transition?: DurationInput | "spring";
  readonly state?: TState;
}

export interface CodeTimelineOptions {
  readonly lang?: LangName;
  readonly theme?: ThemeInput;
  readonly defaultHold?: DurationInput;
  readonly defaultTransition?: DurationInput;
  readonly tabSize?: number;
}

export interface ResolvedCodeStep<TState = unknown> {
  readonly id: string;
  readonly index: number;
  readonly code: string;
  readonly lang: LangName;
  readonly title?: string;
  readonly startSeconds: number;
  readonly transitionSeconds: number;
  readonly holdSeconds: number;
  readonly endSeconds: number;
  readonly focusLines: readonly number[];
  readonly activeLine?: number;
  readonly values?: Readonly<Record<string, unknown>>;
  readonly annotations: readonly CodeAnnotation[];
  readonly diffLines: readonly CodeDiffLine[];
  readonly folds: readonly CodeFold[];
  readonly anchors: readonly CodeAnchorSpec[];
  readonly concepts: readonly CodeConceptSpec[];
  readonly entities: Readonly<Record<string, string>>;
  readonly params?: Readonly<Record<string, CodeParam>>;
  readonly palette?: Readonly<Record<string, string>>;
  readonly state?: TState;
  readonly lines: readonly LexLine[];
}

export type VimMode = "NORMAL" | "INSERT" | "VISUAL" | "COMMAND";

export interface CodeCursorState {
  /** 1-based line number. */
  readonly line: number;
  /** 0-based visual column. */
  readonly col: number;
  readonly style?: "block" | "bar" | "underline";
  readonly visible?: boolean;
  readonly mode?: VimMode;
}

export interface CodeSelectionRange {
  /** 1-based inclusive start line & 0-based start col. */
  readonly startLine: number;
  readonly startCol: number;
  /** 1-based inclusive end line & 0-based exclusive end col. */
  readonly endLine: number;
  readonly endCol: number;
  /** Linewise visual selection (`V`) spans full line width. */
  readonly linewise?: boolean;
}

export interface CodeCompletionItem {
  readonly label: string;
  readonly detail?: string;
  readonly kind?: "function" | "method" | "property" | "variable" | "type" | "keyword" | "snippet";
  /** Text inserted when accepted (defaults to `label`). */
  readonly insertText?: string;
}

export interface CodeCompletionMenu {
  readonly items: readonly CodeCompletionItem[];
  readonly selectedIndex: number;
  /** 1-based line and 0-based column where the popup anchors. */
  readonly line: number;
  readonly col: number;
}

export interface CodeKeycapEvent {
  readonly label: string;
  readonly timeSeconds: number;
  readonly highlight?: boolean;
}

export type CodeHudInput =
  | false
  | "keys"
  | {
      readonly style: "keys";
      readonly position?: "bottom-right" | "bottom-left" | "top-right";
      readonly maxKeys?: number;
    };

export interface CodeFrame<TState = unknown> {
  readonly kind: "code-frame";
  readonly from: ResolvedCodeStep<TState>;
  readonly to: ResolvedCodeStep<TState>;
  /** Transition progress in [0, 1]. 0 or 1 when resting on a step. */
  readonly progress: number;
  readonly stepIndex: number;
  readonly title?: string;
  readonly theme?: ThemeInput;
  readonly lang: LangName;
  readonly state?: TState;
  readonly activeLine?: number;
  readonly values?: Readonly<Record<string, unknown>>;
  readonly params?: Readonly<Record<string, CodeParam>>;
  readonly tabSize?: number;
  /** Live editor caret (set by `code.tape()`). */
  readonly cursor?: CodeCursorState;
  /** Live Vim modal state (set by `code.tape({ vim: true })`). */
  readonly vimMode?: VimMode;
  /** Bottom Vim command-line text (e.g. `:w` or `"src/alloc.rs" written`). */
  readonly commandBar?: string;
  /** Active visual selection range. */
  readonly selection?: CodeSelectionRange;
  /** Active autocomplete popup anchored at cursor. */
  readonly completionMenu?: CodeCompletionMenu;
  /** Recent keystroke events for `hud: "keys"`. */
  readonly hudKeys?: readonly CodeKeycapEvent[];
  /** Sample timestamp in seconds (used for HUD fade / cursor blink). */
  readonly timeSeconds?: number;
}

export interface CodeTimeline<TState = unknown> {
  readonly kind: "code-timeline";
  readonly lang: LangName;
  readonly theme: ThemeInput;
  readonly steps: readonly ResolvedCodeStep<TState>[];
  readonly durationSeconds: number;
  resolve(opts?: TapeResolveOptions): CodeResolveResult;
  sample(at: number | { readonly seconds: number } | { readonly step: number | string }): CodeFrame<TState>;
}

// ---------------------------------------------------------------------------
// Live Editor Tape & Vim Mode (`code.tape()`)
// ---------------------------------------------------------------------------

export interface CodeTapeOptions {
  readonly lang?: LangName;
  readonly theme?: ThemeInput;
  readonly title?: string;
  readonly tabSize?: number;
  /** Typing speed in words per minute (default 95). */
  readonly wpm?: number;
  /** Deterministic seed for natural cadence & optional typos. */
  readonly seed?: number | string;
  /** Start in Vim modal mode (`NORMAL` by default when true). */
  readonly vim?: boolean;
  /** Initial cursor position (1-based line, 0-based col). */
  readonly cursor?: { readonly line: number; readonly col: number };
  /** Keyframe snapshot interval in events (default 32). */
  readonly keyframeInterval?: number;
}

export interface CodeTapeTypeOptions {
  readonly wpm?: number;
  /** Optional probability (0..0.15) of a seeded single-char typo + immediate backspace recovery. */
  readonly typoRate?: number;
}

export interface CodeTapeAutocompleteOptions {
  /** Index to highlight before accepting (default 0). */
  readonly pick?: number;
  /** How long to display the menu before moving/accepting (default "0.65s"). */
  readonly hold?: DurationInput;
  /** Number of characters before cursor to replace on accept (default 0). */
  readonly replaceChars?: number;
}

export interface CodeTapeMorphOptions {
  readonly transition?: DurationInput | "spring";
  readonly hold?: DurationInput;
  readonly focus?: LineSpec;
  readonly title?: string;
  readonly annotations?: readonly CodeAnnotation[];
  readonly activeLine?: number;
  readonly values?: Readonly<Record<string, unknown>>;
  readonly palette?: Readonly<Record<string, string>>;
}

export interface CodeTapeTraceOptions {
  readonly focus?: LineSpec;
  readonly activeLine?: number;
  readonly values?: Readonly<Record<string, unknown>>;
  readonly annotations?: readonly CodeAnnotation[];
  readonly folds?: readonly CodeFold[];
  readonly palette?: Readonly<Record<string, string>>;
  readonly hold?: DurationInput;
}

export interface CodeTapeTimeline<TState = unknown> extends CodeTimeline<TState> {
  readonly soundEvents: readonly KeystrokeSoundEvent[];
  resolve(opts?: TapeResolveOptions): CodeResolveResult;
}

export interface CodeTapeBuilder<TState = unknown> extends CodeTapeTimeline<TState> {
  type(text: string, opts?: CodeTapeTypeOptions): CodeTapeBuilder<TState>;
  backspace(count?: number, opts?: { readonly wpm?: number }): CodeTapeBuilder<TState>;
  pause(duration: DurationInput): CodeTapeBuilder<TState>;
  wait(duration: DurationInput): CodeTapeBuilder<TState>;
  hold(duration: DurationInput): CodeTapeBuilder<TState>;
  moveTo(line: number, col?: number): CodeTapeBuilder<TState>;
  vim(keys: string, opts?: { readonly keyDelay?: DurationInput; readonly wpm?: number }): CodeTapeBuilder<TState>;
  autocomplete(items: readonly CodeCompletionItem[], opts?: CodeTapeAutocompleteOptions): CodeTapeBuilder<TState>;
  morph(targetCode: string, opts?: CodeTapeMorphOptions): CodeTapeBuilder<TState>;
  trace(opts: CodeTapeTraceOptions): CodeTapeBuilder<TState>;
  mark(id: string, label?: string): CodeTapeBuilder<TState>;
}

// ---------------------------------------------------------------------------
// Chrome, Camera & Layout Options
// ---------------------------------------------------------------------------

export interface CodeChromeOptions {
  readonly style?: "minimal" | "window" | "nvim";
  readonly title?: string;
  readonly subtitle?: string;
  readonly mode?: "NORMAL" | "INSERT" | "VISUAL" | "COMMAND";
  readonly branch?: string;
  readonly diffStats?: { readonly added: number; readonly removed: number };
}

export type CodeChromeInput = false | "minimal" | "window" | "nvim" | CodeChromeOptions;

export type CodeCameraInput =
  | false
  | "auto"
  | {
      readonly focus?: "auto" | "cursor" | LineSpec | AnchorRect;
      readonly padding?: number;
      readonly zoom?: number;
      readonly maxZoom?: number;
    };

export interface CodeLayoutOptions {
  readonly id?: string;
  readonly width: number;
  readonly height?: number;
  readonly x?: number;
  readonly y?: number;
  readonly theme?: ThemeInput;
  readonly fontFamily?: string;
  readonly fontSize?: number | "auto";
  readonly minFontSize?: number;
  readonly maxFontSize?: number;
  readonly lineHeight?: number;
  readonly pad?: BoxProps["pad"];
  readonly radius?: number | string;
  readonly lineNumbers?: boolean | "relative";
  readonly ligatures?: boolean;
  readonly tabSize?: number;
  readonly chrome?: CodeChromeInput;
  readonly hud?: CodeHudInput;
  readonly camera?: CodeCameraInput;
  readonly reveal?: number;
  readonly dimOpacity?: number;
  readonly measurer?: TextMeasurer;
  readonly semanticHits?: boolean;
}

export type PanelAnchors = Readonly<Record<string, AnchorRect | undefined | null>>;

export interface CodeLayout<TState = unknown> {
  readonly artwork: MediaElement;
  readonly bounds: AnchorRect;
  readonly contentBounds: AnchorRect;
  readonly fontSize: number;
  readonly lineHeightPx: number;
  readonly cellWidth: number;
  readonly state: TState | undefined;
  readonly cursor: AnchorRect | null;
  readonly diagnostics: readonly CodeDiagnostic[];
  line(lineNumber: number): AnchorRect | undefined;
  range(fromLine: number, toLine: number): AnchorRect | undefined;
  token(query: string | RegExp | { readonly match: string | RegExp; readonly line?: number; readonly nth?: number }): TokenAnchor | undefined;
  match(pattern: RegExp | string, nth?: number): TokenAnchor | undefined;
  anchor(name: string): AnchorRect | undefined;
  /** Name queried rectangles as anchors in the panel’s local scene space. */
  toVisualFrame(anchors?: PanelAnchors): VisualFrame;
}

// ---------------------------------------------------------------------------
// Terminal Types
// ---------------------------------------------------------------------------

export interface TerminalStyledSpan {
  readonly text: string;
  readonly fg?: string;
  readonly bg?: string;
  readonly bold?: boolean;
  readonly dim?: boolean;
  readonly italic?: boolean;
  readonly underline?: boolean;
  readonly strikethrough?: boolean;
  readonly inverse?: boolean;
}

export interface TerminalLine {
  readonly spans: readonly TerminalStyledSpan[];
}

export interface TerminalCursor {
  readonly row: number;
  readonly col: number;
  readonly visible: boolean;
  readonly style?: "block" | "bar" | "underline";
}

export interface TerminalFrame {
  readonly kind: "terminal-frame";
  readonly lines: readonly TerminalLine[];
  readonly cursor: TerminalCursor | null;
  readonly timeSeconds: number;
  readonly title?: string;
  readonly theme?: ThemeInput;
}

export interface TerminalTimeline {
  readonly kind: "terminal-timeline";
  readonly theme: ThemeInput;
  readonly title?: string;
  readonly durationSeconds: number;
  resolve(opts?: TapeResolveOptions): CodeResolveResult;
  sample(at: number | { readonly seconds: number }): TerminalFrame;
}

export interface TerminalLayoutOptions {
  readonly id?: string;
  readonly width: number;
  readonly height?: number;
  readonly x?: number;
  readonly y?: number;
  readonly theme?: ThemeInput;
  readonly fontFamily?: string;
  readonly fontSize?: number | "auto";
  readonly minFontSize?: number;
  readonly maxFontSize?: number;
  readonly lineHeight?: number;
  readonly pad?: BoxProps["pad"];
  readonly radius?: number | string;
  readonly chrome?: false | "minimal" | "window" | { readonly style?: "minimal" | "window"; readonly title?: string };
  readonly cols?: number;
  readonly rows?: number;
  readonly measurer?: TextMeasurer;
}

export interface TerminalLayout {
  readonly artwork: MediaElement;
  readonly bounds: AnchorRect;
  readonly fontSize: number;
  readonly lineHeightPx: number;
  readonly cellWidth: number;
  readonly cursor: AnchorRect | null;
  readonly diagnostics: readonly CodeDiagnostic[];
  line(row: number): AnchorRect | undefined;
  cell(row: number, col: number): AnchorRect | undefined;
  /** Name queried terminal cells or rows as anchors in local scene space. */
  toVisualFrame(anchors?: PanelAnchors): VisualFrame;
}

// ---------------------------------------------------------------------------
// Declarative Component Props (`Code()` & `Terminal()`)
// ---------------------------------------------------------------------------

export interface CodeProps<TState = unknown> extends BoxProps {
  readonly opacity?: number;
  readonly blendMode?: MediaBlendMode;
  /** Raw source string or pre-tokenized HighlightedCode. */
  readonly code?: string | HighlightedCode;
  /** Unified CodeTimeline or sampled CodeFrame. */
  readonly source?: CodeTimeline<TState> | CodeFrame<TState>;
  /** Clock time in seconds (used when `source` is a `CodeTimeline`). */
  readonly at?: number;
  /** Step index (fractional allowed, e.g. `1.35`) or step id (used when `source` is a `CodeTimeline`). */
  readonly step?: number | string;
  readonly lang?: LangName;
  readonly theme?: ThemeInput;
  readonly title?: string;
  readonly fontFamily?: string;
  readonly fontSize?: number | "auto";
  readonly minFontSize?: number;
  readonly maxFontSize?: number;
  readonly lineHeight?: number;
  readonly lineNumbers?: boolean | "relative";
  readonly ligatures?: boolean;
  readonly tabSize?: number;
  readonly focus?: LineSpec;
  readonly activeLine?: number;
  readonly values?: Readonly<Record<string, unknown>>;
  readonly annotations?: readonly CodeAnnotation[];
  readonly folds?: readonly CodeFold[];
  readonly params?: Readonly<Record<string, CodeParam>>;
  readonly palette?: Readonly<Record<string, string>>;
  readonly chrome?: CodeChromeInput;
  readonly hud?: CodeHudInput;
  readonly camera?: CodeCameraInput;
  /** Character reveal progress (0..1) with zero syntax flicker. */
  readonly reveal?: number;
  readonly dimOpacity?: number;
  readonly measurer?: TextMeasurer;
  readonly semanticHits?: boolean;
}

export interface TerminalProps extends BoxProps {
  readonly source?: TerminalTimeline | TerminalFrame;
  /** Raw ANSI text to display directly without a timeline. */
  readonly text?: string;
  readonly at?: number;
  readonly theme?: ThemeInput;
  readonly title?: string;
  readonly fontFamily?: string;
  readonly fontSize?: number | "auto";
  readonly minFontSize?: number;
  readonly maxFontSize?: number;
  readonly lineHeight?: number;
  readonly chrome?: false | "minimal" | "window" | { readonly style?: "minimal" | "window"; readonly title?: string };
  readonly cols?: number;
  readonly rows?: number;
  readonly measurer?: TextMeasurer;
}

export type CodeLayoutInput<TState = unknown> =
  | string
  | HighlightedCode
  | CodeFrame<TState>
  | {
      readonly source?: CodeTimeline<TState> | CodeFrame<TState>;
      readonly code?: string | HighlightedCode;
      readonly at?: number;
      readonly step?: number | string;
      readonly lang?: LangName;
      readonly theme?: ThemeInput;
      readonly title?: string;
      readonly focus?: LineSpec;
      readonly activeLine?: number;
      readonly values?: Readonly<Record<string, unknown>>;
      readonly annotations?: readonly CodeAnnotation[];
      readonly folds?: readonly CodeFold[];
      readonly params?: Readonly<Record<string, CodeParam>>;
      readonly palette?: Readonly<Record<string, string>>;
    };

export type TerminalLayoutInput =
  | TerminalFrame
  | {
      readonly source?: TerminalTimeline | TerminalFrame;
      readonly text?: string;
      readonly at?: number;
      readonly title?: string;
      readonly theme?: ThemeInput;
    };

export type CodeMediaProps = MediaProps;
