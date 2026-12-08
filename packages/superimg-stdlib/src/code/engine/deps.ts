//! Injectable engine helpers plus lightweight fallbacks.
//!
//! The full tokenizer, theme registry, directive parser and wcwidth tables live
//! beside the engine (`../tokenize`, `../themes`, `../annotations`,
//! `../wcwidth`). The engine never imports them: `code/index.ts` injects them
//! through `CodeEngineDeps`. The fallbacks here are deliberately small.

import type {
  CodeAnchorSpec,
  CodeAnnotation,
  CodeConceptSpec,
  CodeDiffLine,
  CodeFold,
  CodeTheme,
  LangName,
  LexLine,
  LexToken,
  LineSpec,
  ParsedDirectives,
  ThemeInput,
  TokenKind,
} from "../types.js";

export interface CodeEngineDeps {
  tokenizeCode(code: string, lang: LangName): readonly LexLine[];
  parseDirectives(code: string, lang: LangName): ParsedDirectives;
  /** Expands a `LineSpec` to sorted unique line numbers within `1..totalLines`. */
  parseLineSpec(spec: LineSpec, totalLines: number): readonly number[];
  resolveTheme(theme?: ThemeInput): CodeTheme;
  tokenColor(theme: CodeTheme, kind: TokenKind): string;
  /** Expands tabs to the next tab stop, measured from the start of `text`. */
  expandTabs(text: string, tabSize: number): string;
  /** Monospace cell count (UAX #11: 0, 1 or 2 per grapheme). */
  stringCellWidth(text: string): number;
}

export type CodeEngineErrorCode =
  | "DUPLICATE_ENTITY_ID"
  | "DUPLICATE_STEP_ID"
  | "UNKNOWN_STEP_ID"
  | "UNKNOWN_FOLD_ID"
  | "EMPTY_TIMELINE"
  | "MISSING_CODE"
  | "INVALID_DURATION"
  | "INVALID_DIFF"
  | "INVALID_LINE_SPEC"
  | "INVALID_SIZE"
  | "NO_CODE_BLOCKS";

export class CodeLayoutError extends Error {
  readonly code: CodeEngineErrorCode;
  constructor(code: CodeEngineErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = "CodeLayoutError";
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Cell width & tabs
// ---------------------------------------------------------------------------

const WIDE_RANGES: readonly (readonly [number, number])[] = [
  [0x1100, 0x115f],
  [0x2e80, 0x303e],
  [0x3041, 0x33ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xa000, 0xa4cf],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe30, 0xfe4f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x1f300, 0x1f64f],
  [0x1f900, 0x1f9ff],
  [0x20000, 0x3fffd],
];

function codePointCells(point: number): number {
  if (point === 0x200d || (point >= 0x0300 && point <= 0x036f) || (point >= 0xfe00 && point <= 0xfe0f)) return 0;
  for (const [low, high] of WIDE_RANGES) {
    if (point >= low && point <= high) return 2;
  }
  return 1;
}

function fallbackStringCellWidth(text: string): number {
  let cells = 0;
  for (const char of text) cells += codePointCells(char.codePointAt(0)!);
  return cells;
}

function fallbackExpandTabs(text: string, tabSize: number): string {
  if (!text.includes("\t")) return text;
  const size = Math.max(1, Math.floor(tabSize));
  let column = 0;
  let out = "";
  for (const char of text) {
    if (char === "\t") {
      const spaces = size - (column % size);
      out += " ".repeat(spaces);
      column += spaces;
    } else {
      out += char;
      column += codePointCells(char.codePointAt(0)!);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Line specs
// ---------------------------------------------------------------------------

function fallbackParseLineSpec(spec: LineSpec, totalLines: number): readonly number[] {
  const lines = new Set<number>();
  const addRange = (a: number, b: number) => {
    if (!Number.isFinite(a) || !Number.isFinite(b)) return;
    for (let n = Math.max(1, Math.min(a, b)); n <= Math.min(totalLines, Math.max(a, b)); n++) lines.add(n);
  };
  if (typeof spec === "number") addRange(spec, spec);
  else if (typeof spec === "string") {
    for (const part of spec.split(",")) {
      const match = /^\s*(\d+)\s*(?:(?:-|\.\.|:)\s*(\d+))?\s*$/.exec(part);
      if (match) addRange(Number(match[1]), Number(match[2] ?? match[1]));
    }
  } else {
    for (const entry of spec) {
      if (typeof entry === "number") addRange(entry, entry);
      else addRange(entry[0], entry[1]);
    }
  }
  return [...lines].sort((a, b) => a - b);
}

// ---------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------

const CONTROL_WORDS = new Set(
  "if else for while do switch case break continue return throw try catch finally await yield match loop".split(" "),
);
const KEYWORDS = new Set(
  ("const let var function class extends implements interface type enum import export from as new delete typeof " +
    "instanceof in of default async static public private protected readonly this super void def lambda pass with " +
    "fn pub mut impl struct trait use mod crate self func package defer go select chan map range guard protocol " +
    "extension SELECT FROM WHERE").split(" "),
);
const HASH_COMMENT_LANGS = new Set<LangName>(["python", "py", "bash", "sh", "shell", "zsh", "yaml", "yml"]);
const NO_SLASH_COMMENT_LANGS = new Set<LangName>([
  "python", "py", "bash", "sh", "shell", "zsh", "yaml", "yml", "json", "html", "markdown", "md", "text", "plain", "diff", "sql",
]);

function fallbackTokenizeCode(code: string, lang: LangName): readonly LexLine[] {
  const lines: LexToken[][] = [[]];
  const push = (text: string, kind: TokenKind) => {
    text.split("\n").forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part) lines[lines.length - 1]!.push({ text: part, kind });
    });
  };
  if (lang === "text" || lang === "plain") {
    push(code, "plain");
    return lines.map((tokens) => ({ tokens }));
  }
  const parts = [
    NO_SLASH_COMMENT_LANGS.has(lang) ? undefined : String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`,
    HASH_COMMENT_LANGS.has(lang) ? String.raw`#[^\n]*` : undefined,
    lang === "sql" ? String.raw`--[^\n]*` : undefined,
  ].filter(Boolean);
  const comment = parts.length > 0 ? parts.join("|") : "(?!)";
  const pattern = new RegExp(
    `(${comment})` +
      "|(\"(?:\\\\.|[^\"\\\\\\n])*\"?|'(?:\\\\.|[^'\\\\\\n])*'?|`(?:\\\\[\\s\\S]|[^`\\\\])*`?)" +
      String.raw`|(\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?[a-zA-Z]*)` +
      String.raw`|([\p{L}_$][\p{L}\p{N}_$]*)` +
      String.raw`|(\s+)` +
      String.raw`|(=>|===|!==|==|!=|<=|>=|&&|\|\||\?\?|\?\.|\+\+|--|->|::|\+=|-=|\*=|\/=|\.\.\.|[+\-*\/%=<>!&|^~?])` +
      String.raw`|([\s\S])`,
    "gu",
  );
  for (const match of code.matchAll(pattern)) {
    const [text, commentText, stringText, numberText, word, space, operator] = match;
    if (commentText !== undefined) push(text, "comment");
    else if (stringText !== undefined) push(text, text.startsWith("`") ? "template" : "string");
    else if (numberText !== undefined) push(text, "number");
    else if (word !== undefined) {
      const rest = code.slice(match.index + text.length);
      const kind: TokenKind = CONTROL_WORDS.has(text)
        ? "control"
        : KEYWORDS.has(text)
          ? "keyword"
          : text === "true" || text === "false"
            ? "boolean"
            : /^\s*\(/.test(rest)
              ? "function"
              : /^\p{Lu}/u.test(text)
                ? "type"
                : code[match.index - 1] === "."
                  ? "property"
                  : "variable";
      push(text, kind);
    } else if (space !== undefined) push(text, "plain");
    else if (operator !== undefined) push(text, "operator");
    else push(text, "punctuation");
  }
  return lines.map((tokens) => ({ tokens }));
}

// ---------------------------------------------------------------------------
// Directives
// ---------------------------------------------------------------------------

const DIRECTIVE = /(?:\/\/|#|--)\s*!([a-z]+)(?:\[([^\]]*)\])?(?:[ \t]+([^\n]*?))?\s*$/;

function fallbackParseDirectives(code: string, _lang: LangName): ParsedDirectives {
  const output: string[] = [];
  const focus = new Set<number>();
  const annotations: CodeAnnotation[] = [];
  const diffLines: CodeDiffLine[] = [];
  const folds: CodeFold[] = [];
  const anchors: CodeAnchorSpec[] = [];
  const concepts: CodeConceptSpec[] = [];
  const entities: Record<string, string> = {};
  const openFolds: { startLine: number; id: string; label?: string }[] = [];

  for (const raw of code.replace(/\r\n/g, "\n").split("\n")) {
    const found = DIRECTIVE.exec(raw);
    if (!found) {
      output.push(raw);
      continue;
    }
    const [, name, arg, rest = ""] = found;
    const before = raw.slice(0, found.index).trimEnd();
    const standalone = before.trim() === "";
    // A standalone directive targets the next emitted line.
    const line = output.length + 1;
    const match = arg ? { match: arg } : {};
    let consumed = true;
    switch (name) {
      case "focus":
        focus.add(line);
        break;
      case "mark":
      case "callout":
      case "error":
      case "warning":
      case "type":
      case "inline":
        annotations.push({ kind: name, line, ...match, ...(rest ? { text: rest } : {}) });
        break;
      case "diff":
        diffLines.push({ line, kind: rest.startsWith("-") || arg === "-" || arg === "del" ? "del" : "add" });
        break;
      case "fold":
        openFolds.push({ startLine: line, id: arg || `fold-${folds.length + openFolds.length + 1}`, ...(rest ? { label: rest } : {}) });
        break;
      case "endfold": {
        const open = openFolds.pop();
        if (open) folds.push({ ...open, endLine: standalone ? output.length : line });
        break;
      }
      case "anchor":
        anchors.push({ name: rest || arg || `anchor-${line}`, line, ...(rest && arg ? { match: arg } : {}) });
        break;
      case "concept":
        concepts.push({ id: rest || arg || `concept-${line}`, line, ...(rest && arg ? { match: arg } : {}) });
        break;
      case "entity":
        if (arg && rest) entities[`${line}:${arg}`] = rest.trim();
        break;
      default:
        consumed = false;
    }
    if (!consumed) output.push(raw);
    else if (!standalone) output.push(before);
  }

  return {
    code: output.join("\n"),
    focusLines: [...focus].sort((a, b) => a - b),
    annotations,
    diffLines,
    folds,
    anchors,
    concepts,
    entities,
  };
}

// ---------------------------------------------------------------------------
// Themes
// ---------------------------------------------------------------------------

const DARK_THEME: CodeTheme = {
  name: "tokyo-night",
  appearance: "dark",
  background: "#1a1b26",
  foreground: "#c0caf5",
  surface: "#24283b",
  border: "#2f334d",
  gutter: "#565f89",
  gutterActive: "#c0caf5",
  selection: "#33467c",
  lineHighlight: "#292e42",
  cursor: "#c0caf5",
  accent: "#7aa2f7",
  diffAddBg: "#1f3b33",
  diffAddBorder: "#73daca",
  diffDelBg: "#3f2430",
  diffDelBorder: "#f7768e",
  error: "#f7768e",
  warning: "#e0af68",
  info: "#7dcfff",
  tokens: {
    keyword: "#bb9af7",
    type: "#2ac3de",
    function: "#7aa2f7",
    property: "#73daca",
    string: "#9ece6a",
    number: "#ff9e64",
    comment: "#737aa2",
    operator: "#89ddff",
    punctuation: "#a9b1d6",
    tag: "#f7768e",
    attr: "#e0af68",
    decorator: "#e0af68",
  },
};

const LIGHT_THEME: CodeTheme = {
  name: "github-light",
  appearance: "light",
  background: "#ffffff",
  foreground: "#1f2328",
  surface: "#f6f8fa",
  border: "#d0d7de",
  gutter: "#6e7781",
  gutterActive: "#1f2328",
  selection: "#b6d7ff",
  lineHighlight: "#eef2f7",
  cursor: "#1f2328",
  accent: "#0969da",
  diffAddBg: "#dafbe1",
  diffAddBorder: "#1a7f37",
  diffDelBg: "#ffebe9",
  diffDelBorder: "#cf222e",
  error: "#cf222e",
  warning: "#9a6700",
  info: "#0969da",
  tokens: {
    keyword: "#cf222e",
    type: "#953800",
    function: "#8250df",
    property: "#0550ae",
    string: "#0a3069",
    number: "#0550ae",
    comment: "#6e7781",
    operator: "#cf222e",
    punctuation: "#1f2328",
    tag: "#116329",
    attr: "#0550ae",
    decorator: "#8250df",
  },
};

function fallbackResolveTheme(theme?: ThemeInput): CodeTheme {
  if (theme && typeof theme === "object") return theme;
  return theme !== undefined && /light|latte/.test(theme) ? LIGHT_THEME : DARK_THEME;
}

function fallbackTokenColor(theme: CodeTheme, kind: TokenKind): string {
  const t = theme.tokens;
  switch (kind) {
    case "plain":
      return theme.foreground;
    case "control":
      return t.control ?? t.keyword;
    case "variable":
      return t.variable ?? theme.foreground;
    case "template":
      return t.template ?? t.string;
    case "boolean":
      return t.boolean ?? t.number;
    case "regex":
      return t.regex ?? t.string;
    case "diff-add":
      return t.diffAdd ?? theme.diffAddBorder;
    case "diff-del":
      return t.diffDel ?? theme.diffDelBorder;
    case "diff-hunk":
      return t.diffHunk ?? theme.info;
    default:
      return t[kind];
  }
}

export const FALLBACK_CODE_ENGINE_DEPS: CodeEngineDeps = Object.freeze({
  tokenizeCode: fallbackTokenizeCode,
  parseDirectives: fallbackParseDirectives,
  parseLineSpec: fallbackParseLineSpec,
  resolveTheme: fallbackResolveTheme,
  tokenColor: fallbackTokenColor,
  expandTabs: fallbackExpandTabs,
  stringCellWidth: fallbackStringCellWidth,
});

export function resolveEngineDeps(deps?: Partial<CodeEngineDeps>): CodeEngineDeps {
  return deps ? { ...FALLBACK_CODE_ENGINE_DEPS, ...deps } : FALLBACK_CODE_ENGINE_DEPS;
}
