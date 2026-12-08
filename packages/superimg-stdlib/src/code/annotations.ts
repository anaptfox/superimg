//! Comment directives (`// !focus`, `# !mark[x]`, ...) and line specs.
//!
//! A directive occupies its own comment line and targets the next source line.
//! A range is relative to that line: `(1:3)` is the next three lines and `(3)`
//! is the third line after the directive. Parsing removes directive lines and
//! reports every target as a 1-based line of the stripped code.
//!
//! Anything that is not a well-formed directive stays in the code, so a typo is
//! visible in the render instead of silently disappearing.

import { normalizeLang, tokenizeCode } from "./tokenize.js";
import { CodeLayoutError } from "./engine/deps.js";
import type {
  CodeAnchorSpec,
  CodeAnnotation,
  CodeConceptSpec,
  CodeDiffLine,
  CodeFold,
  LangName,
  LineSpec,
  ParsedDirectives,
  TokenKind,
} from "./types.js";

// ---------------------------------------------------------------------------
// Line specs
// ---------------------------------------------------------------------------

/**
 * Expand a `LineSpec` to sorted, unique, 1-based line numbers within
 * `1..totalLines`. Out-of-range lines are dropped and reversed ranges are
 * reordered. Throws on text that is not a line spec and on non-integers.
 */
export function parseLineSpec(spec: LineSpec, totalLines: number): number[] {
  const lines = new Set<number>();
  const add = (from: number, to: number): void => {
    if (!Number.isInteger(from) || !Number.isInteger(to)) {
      throw new CodeLayoutError(
        "INVALID_LINE_SPEC",
        `Invalid line spec ${JSON.stringify(spec)}: line numbers must be integers.`,
      );
    }
    const last = Math.min(Math.max(from, to), totalLines);
    for (let line = Math.max(Math.min(from, to), 1); line <= last; line++) lines.add(line);
  };

  if (typeof spec === "number") add(spec, spec);
  else if (typeof spec === "string") {
    for (const part of spec.split(",")) {
      if (part.trim() === "") continue;
      const range = /^\s*(\d+)\s*(?:(?:\.\.|[-:])\s*(\d+)\s*)?$/.exec(part);
      if (!range) {
        throw new CodeLayoutError(
          "INVALID_LINE_SPEC",
          `Invalid line spec ${JSON.stringify(spec)}: use forms like 3, "2-5", "2..5", or "1,3-4".`,
        );
      }
      add(Number(range[1]), Number(range[2] ?? range[1]));
    }
  } else {
    for (const item of spec) {
      if (typeof item === "number") add(item, item);
      else add(item[0], item[1]);
    }
  }
  return [...lines].sort((a, b) => a - b);
}

// ---------------------------------------------------------------------------
// Directive syntax
// ---------------------------------------------------------------------------

const HASH_COMMENT_LANGS: ReadonlySet<LangName> = new Set<LangName>(["python", "bash", "yaml", "text", "diff"]);
const LITERAL_KINDS: ReadonlySet<TokenKind> = new Set<TokenKind>(["string", "template", "regex"]);

const BLOCK_FORMS: readonly RegExp[] = [
  /^\s*\/\*\s*(!(?:(?!\*\/).)*?)\s*\*\/\s*$/,
  /^\s*\{\s*\/\*\s*(!(?:(?!\*\/).)*?)\s*\*\/\s*\}\s*$/,
  /^\s*<!--\s*(!(?:(?!-->).)*?)\s*-->\s*$/,
];
const LINE_FORM = /^\s*(\/\/|#|--)\s*(!.*?)\s*$/;

/** The `!...` body of a line that is nothing but a directive-style comment. */
function commentBody(line: string, lang: LangName): string | undefined {
  const single = LINE_FORM.exec(line);
  if (single) {
    const [, prefix, body] = single;
    if (prefix === "#" && !HASH_COMMENT_LANGS.has(lang)) return undefined;
    if (prefix === "--" && lang !== "sql") return undefined;
    return body;
  }
  for (const form of BLOCK_FORMS) {
    const block = form.exec(line);
    if (block) return block[1];
  }
  return undefined;
}

interface Selector {
  /** Text between the brackets as written. */
  readonly source: string;
  readonly match: string | RegExp;
}

function toMatch(source: string): string | RegExp {
  const literal = /^\/(.+)\/([a-z]*)$/.exec(source);
  if (!literal) return source;
  try {
    return new RegExp(literal[1]!, literal[2]);
  } catch {
    return source;
  }
}

/** Parse a leading `[...]`, allowing nested brackets and `/regex/` bodies. */
function readSelector(text: string): { selector: Selector; length: number } | undefined {
  const found = /^\[(\/(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\[])+\/[a-z]*)\]/.exec(text);
  if (found) {
    const source = found[1]!;
    return { selector: { source, match: toMatch(source) }, length: found[0].length };
  }
  let depth = 0;
  for (let index = 0; index < text.length; index++) {
    if (text[index] === "[") depth++;
    else if (text[index] === "]" && --depth === 0) {
      const source = text.slice(1, index);
      if (source === "") return undefined;
      return { selector: { source, match: toMatch(source) }, length: index + 1 };
    }
  }
  return undefined;
}

interface Directive {
  readonly name: string;
  readonly range: readonly [number, number] | undefined;
  readonly selector: Selector | undefined;
  readonly args: string;
}

function parseDirective(body: string): Directive | undefined {
  const head = /^!([a-z]+)/.exec(body);
  if (!head) return undefined;
  let rest = body.slice(head[0].length);
  let range: [number, number] | undefined;
  let selector: Selector | undefined;
  for (;;) {
    const bounds: RegExpExecArray | null = range ? null : /^\(\s*(\d+)\s*(?::\s*(\d+)\s*)?\)/.exec(rest);
    if (bounds) {
      const first = Number(bounds[1]);
      const second = Number(bounds[2] ?? bounds[1]);
      if (first < 1 || second < 1) return undefined;
      range = [Math.min(first, second), Math.max(first, second)];
      rest = rest.slice(bounds[0].length);
      continue;
    }
    const read = !selector && rest.startsWith("[") ? readSelector(rest) : undefined;
    if (!read) break;
    selector = read.selector;
    rest = rest.slice(read.length);
  }
  if (rest !== "" && !/^\s/.test(rest)) return undefined;
  return { name: head[1]!, range, selector, args: rest.trim() };
}

// ---------------------------------------------------------------------------
// Directive meaning
// ---------------------------------------------------------------------------

/** A directive's effect, applied once target lines are known in stripped code. */
type Effect =
  | { readonly type: "focus" }
  | { readonly type: "diff"; readonly kind: "add" | "del" }
  | { readonly type: "annotation"; readonly annotation: Omit<CodeAnnotation, "line" | "endLine"> }
  | { readonly type: "anchor"; readonly anchor: Omit<CodeAnchorSpec, "line"> }
  | { readonly type: "concept"; readonly concept: Omit<CodeConceptSpec, "line"> }
  | { readonly type: "entity"; readonly match: string; readonly entityId: string }
  | { readonly type: "fold"; readonly id: string | undefined; readonly label: string }
  | { readonly type: "endfold"; readonly id: string | undefined };

const SINGLE_WORD = /^\S+$/;

/** Returns undefined for unknown names and for arguments a directive does not accept. */
function interpret({ name, range, selector, args }: Directive): Effect | undefined {
  const match = selector ? { match: selector.match } : {};
  switch (name) {
    case "focus":
      return !selector && args === "" ? { type: "focus" } : undefined;
    case "diff":
      if (selector || (args !== "+" && args !== "-")) return undefined;
      return { type: "diff", kind: args === "+" ? "add" : "del" };
    case "mark":
      return { type: "annotation", annotation: { kind: "mark", ...match, ...(args ? { color: args } : {}) } };
    case "callout":
    case "error":
    case "warning":
      if (name === "callout" && args === "") return undefined;
      return { type: "annotation", annotation: { kind: name, ...match, ...(args ? { text: args } : {}) } };
    case "type":
    case "inline": {
      const text = name === "inline" ? args.replace(/^=>\s*/, "") : args;
      return text ? { type: "annotation", annotation: { kind: name, ...match, text } } : undefined;
    }
    case "anchor":
      return !range && SINGLE_WORD.test(args) ? { type: "anchor", anchor: { name: args, ...match } } : undefined;
    case "concept": {
      if (range || !selector) return undefined;
      const colon = selector.source.indexOf(":");
      const id = (colon === -1 ? selector.source : selector.source.slice(0, colon)).trim();
      const token = colon === -1 ? "" : selector.source.slice(colon + 1);
      if (!id) return undefined;
      return {
        type: "concept",
        concept: { id, ...(token ? { match: toMatch(token) } : {}), ...(args ? { label: args } : {}) },
      };
    }
    case "entity":
      if (range || !selector || !SINGLE_WORD.test(args)) return undefined;
      return { type: "entity", match: selector.source, entityId: args };
    case "fold":
      return range ? undefined : { type: "fold", id: selector?.source, label: args };
    case "endfold":
      return !range && args === "" ? { type: "endfold", id: selector?.source } : undefined;
    default:
      return undefined;
  }
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

/**
 * Line indexes that sit inside a multi-line string, where directive-looking text
 * is data. Candidates are lexed as a placeholder so that quotes in a directive
 * message cannot open a string of their own.
 */
function literalLines(lines: readonly string[], candidates: ReadonlyMap<number, Effect>, lang: LangName): Set<number> {
  const probe = lines.map((line, index) => (candidates.has(index) ? `${/^\s*/.exec(line)![0]}_:` : line));
  const lexed = tokenizeCode(probe.join("\n"), lang);
  const result = new Set<number>();
  for (const index of candidates.keys()) {
    const first = lexed[index]?.tokens.find((token) => token.text.trim() !== "");
    if (first && LITERAL_KINDS.has(first.kind)) result.add(index);
  }
  return result;
}

interface Targeted {
  readonly effect: Effect;
  /** First and last target in stripped code, before clamping to its length. */
  readonly from: number;
  readonly to: number;
}

interface OpenFold {
  readonly id: string;
  readonly label: string;
  readonly startLine: number;
}

export function parseDirectives(source: string, lang?: LangName): ParsedDirectives {
  const language = normalizeLang(lang);
  const lines = source.replace(/\r\n?/g, "\n").split("\n");

  const candidates = new Map<number, Effect>();
  const ranges = new Map<number, readonly [number, number]>();
  lines.forEach((line, index) => {
    const body = commentBody(line, language);
    const directive = body === undefined ? undefined : parseDirective(body);
    const effect = directive && interpret(directive);
    if (!effect) return;
    candidates.set(index, effect);
    if (directive.range) ranges.set(index, directive.range);
  });
  if (candidates.size > 0) {
    for (const index of literalLines(lines, candidates, language)) candidates.delete(index);
  }

  const output: string[] = [];
  const targeted: Targeted[] = [];
  const openFolds: OpenFold[] = [];
  const closedFolds: CodeFold[] = [];
  let foldCount = 0;
  const closeFold = (position: number): void => {
    const [fold] = openFolds.splice(position, 1);
    if (!fold || output.length < fold.startLine) return;
    const { id, label, startLine } = fold;
    closedFolds.push({ id, startLine, endLine: output.length, ...(label ? { label } : {}) });
  };

  lines.forEach((line, index) => {
    const effect = candidates.get(index);
    if (!effect) {
      output.push(line);
      return;
    }
    const base = output.length + 1;
    if (effect.type === "fold") {
      foldCount++;
      openFolds.push({ id: effect.id ?? `fold-${foldCount}`, label: effect.label, startLine: base });
    } else if (effect.type === "endfold") {
      let position = openFolds.length - 1;
      while (effect.id !== undefined && position >= 0 && openFolds[position]!.id !== effect.id) position--;
      if (position >= 0) closeFold(position);
    } else {
      const [first, last] = ranges.get(index) ?? [1, 1];
      targeted.push({ effect, from: base + first - 1, to: base + last - 1 });
    }
  });

  // The empty string after a final newline is not a line anything can target.
  const total = output.length > 1 && output[output.length - 1] === "" ? output.length - 1 : output.length;
  while (openFolds.length > 0) closeFold(openFolds.length - 1);

  const focus = new Set<number>();
  const annotations: CodeAnnotation[] = [];
  const diffLines: CodeDiffLine[] = [];
  const anchors: CodeAnchorSpec[] = [];
  const concepts: CodeConceptSpec[] = [];
  const entities: Record<string, string> = {};

  for (const { effect, from, to } of targeted) {
    // A directive with no line after it has no target.
    if (from > total) continue;
    const end = Math.min(to, total);
    switch (effect.type) {
      case "focus":
        for (let line = from; line <= end; line++) focus.add(line);
        break;
      case "diff":
        for (let line = from; line <= end; line++) diffLines.push({ line, kind: effect.kind });
        break;
      case "annotation":
        annotations.push({ ...effect.annotation, line: from, ...(end > from ? { endLine: end } : {}) });
        break;
      case "anchor":
        anchors.push({ ...effect.anchor, line: from });
        break;
      case "concept":
        concepts.push({ ...effect.concept, line: from });
        break;
      case "entity":
        entities[`${from}:${effect.match}`] = effect.entityId;
        break;
    }
  }

  const folds = closedFolds
    .filter((fold) => fold.startLine <= total)
    .map((fold) => ({ ...fold, endLine: Math.min(fold.endLine, total) }))
    .sort((a, b) => a.startLine - b.startLine || b.endLine - a.endLine);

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
