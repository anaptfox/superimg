//! A pure, deterministic Vim modal editor: no clock, no randomness, no I/O.
//!
//! One `press()` consumes one key token, so a caller can give every keystroke
//! its own moment. Columns are 0-based code point indices; lines are 1-based.
//!
//! Insert-mode `<CR>`, `o` and `O` copy the current indent (autoindent).
//! `insert()` is literal and never indents.

import type { CodeSelectionRange, KeystrokeSoundKind, VimMode } from "../types.js";

export interface VimPosition {
  /** 1-based line number. */
  readonly line: number;
  /** 0-based code point column. */
  readonly col: number;
}

export interface VimVisualAnchor extends VimPosition {
  readonly linewise: boolean;
}

export interface VimRegister {
  readonly text: string;
  readonly linewise: boolean;
}

export interface VimUndoEntry {
  readonly lines: readonly string[];
  readonly cursor: VimPosition;
}

export interface VimKeyToken {
  /** A single character, or a canonical special key such as `<Esc>`. */
  readonly key: string;
  /** Readable keycap text, e.g. `c`, `Esc`, `Space`. */
  readonly label: string;
}

export interface VimKeyResult {
  readonly sound: KeystrokeSoundKind;
  /** True while a multi-key command (`2`, `ci`, `:w`) is still incomplete. */
  readonly pending: boolean;
  /** True when this key continues the command started by the previous key. */
  readonly continues: boolean;
  /** True when this key completed a command (not plain insert-mode typing). */
  readonly command: boolean;
}

export type VimOperator = "d" | "c" | "y";

export interface VimPendingState {
  readonly count: string;
  readonly operator: VimOperator | null;
  readonly operatorCount: string;
  /** A prefix waiting for its next key: `f`, `t`, `r`, `g`, or text object `i`. */
  readonly prefix: "f" | "t" | "r" | "g" | "i" | null;
}

export interface VimSnapshot {
  readonly lines: readonly string[];
  readonly cursor: VimPosition;
  readonly mode: VimMode;
  readonly visualAnchor: VimVisualAnchor | null;
  readonly register: VimRegister;
  readonly commandBar: string;
  readonly title: string;
  readonly pending: VimPendingState;
  /** Column `j`/`k` try to return to; `null` means end of line (after `$`). */
  readonly desiredCol: number | null;
  readonly openChange: VimUndoEntry | null;
  readonly undoStack: readonly VimUndoEntry[];
}

export interface VimMachineOptions {
  readonly text?: string;
  readonly cursor?: VimPosition;
  readonly mode?: VimMode;
  /** File name reported by `:w`. */
  readonly title?: string;
  readonly tabSize?: number;
}

export interface VimMachine {
  readonly lines: readonly string[];
  readonly text: string;
  readonly cursor: VimPosition;
  readonly mode: VimMode;
  readonly visualAnchor: VimVisualAnchor | null;
  readonly register: VimRegister;
  readonly commandBar: string;
  /** Active visual selection in code point columns, end exclusive. */
  readonly selection: CodeSelectionRange | undefined;
  readonly undoDepth: number;

  press(token: VimKeyToken | string): VimKeyResult;
  /** Tokenizes `keys` and presses each one. */
  keys(keys: string): readonly VimKeyResult[];

  /** Inserts literal text at the cursor, entering INSERT mode if needed. */
  insert(text: string): void;
  /** Deletes the character before the cursor in INSERT (or COMMAND) mode. */
  backspace(): void;
  /** Replaces up to `count` characters before the cursor with `text`. */
  replaceBefore(count: number, text: string): void;
  /** Replaces the whole buffer as a single undoable change. */
  replaceAll(text: string): void;
  moveTo(line: number, col?: number): void;
  /** Switches mode without a keystroke and without moving the cursor left. */
  setMode(mode: "NORMAL" | "INSERT"): void;
  setTitle(title: string): void;

  snapshot(): VimSnapshot;
  restore(snapshot: VimSnapshot): void;
}

// ---------------------------------------------------------------------------
// Key tokens
// ---------------------------------------------------------------------------

const SPECIAL_KEYS: Readonly<Record<string, string>> = {
  esc: "<Esc>",
  cr: "<CR>",
  enter: "<CR>",
  return: "<CR>",
  bs: "<BS>",
  backspace: "<BS>",
  tab: "<Tab>",
  space: " ",
  lt: "<",
  left: "<Left>",
  right: "<Right>",
  up: "<Up>",
  down: "<Down>",
};

const KEY_LABELS: Readonly<Record<string, string>> = {
  "<Esc>": "Esc",
  "<CR>": "Enter",
  "<BS>": "Backspace",
  "<Tab>": "Tab",
  " ": "Space",
  "<Left>": "←",
  "<Right>": "→",
  "<Up>": "↑",
  "<Down>": "↓",
};

export function vimKeyToken(key: string): VimKeyToken {
  const canonical = key === "\n" || key === "\r" ? "<CR>" : key === "\t" ? "<Tab>" : key;
  return { key: canonical, label: KEY_LABELS[canonical] ?? canonical };
}

/**
 * Splits a Vim key string into one token per physical keystroke. `<...>` is a
 * special key only when the name is known, so `i<div><Esc>` types `<div>`.
 */
export function tokenizeVimKeys(keys: string): VimKeyToken[] {
  const out: VimKeyToken[] = [];
  const text = keys.replace(/\r\n/g, "\n");
  let at = 0;
  while (at < text.length) {
    if (text[at] === "<") {
      const match = /^<([A-Za-z]+)>/.exec(text.slice(at, at + 12));
      const special = match ? SPECIAL_KEYS[match[1]!.toLowerCase()] : undefined;
      if (special !== undefined) {
        out.push(vimKeyToken(special));
        at += match![0].length;
        continue;
      }
    }
    const char = String.fromCodePoint(text.codePointAt(at)!);
    out.push(vimKeyToken(char));
    at += char.length;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------

const chars = (line: string): string[] => Array.from(line);
const size = (line: string): number => chars(line).length;
const slice = (line: string, from: number, to?: number): string => chars(line).slice(from, to).join("");
const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
const indentOf = (line: string): string => /^[ \t]*/.exec(line)![0];

function firstNonBlank(line: string): number {
  const at = chars(line).findIndex((char) => char !== " " && char !== "\t");
  return at < 0 ? Math.max(0, size(line) - 1) : at;
}

/** 0 blank, 1 keyword character, 2 punctuation. */
function charClass(char: string | undefined): 0 | 1 | 2 {
  if (char === undefined || /\s/.test(char)) return 0;
  return /[\p{L}\p{N}_]/u.test(char) ? 1 : 2;
}

const splitLines = (text: string): string[] => text.replace(/\r\n?/g, "\n").split("\n");

/** Exclusive-end character range; `col` may equal the line length. */
interface Range {
  readonly start: VimPosition;
  readonly end: VimPosition;
}

const before = (a: VimPosition, b: VimPosition): boolean => a.line < b.line || (a.line === b.line && a.col < b.col);

// ---------------------------------------------------------------------------
// Word motions (pure over a buffer)
// ---------------------------------------------------------------------------

type Buffer = readonly (readonly string[])[];

/** One position forward, visiting `col === length` as the line break. */
function step(buffer: Buffer, at: VimPosition, direction: 1 | -1): VimPosition | undefined {
  const col = at.col + direction;
  if (col >= 0 && col <= buffer[at.line - 1]!.length) return { line: at.line, col };
  const line = at.line + direction;
  if (line < 1 || line > buffer.length) return undefined;
  return { line, col: direction === 1 ? 0 : buffer[line - 1]!.length };
}

const classAt = (buffer: Buffer, at: VimPosition) => charClass(buffer[at.line - 1]![at.col]);
const isEmptyLine = (buffer: Buffer, at: VimPosition) => buffer[at.line - 1]!.length === 0;

function nextWordStart(buffer: Buffer, from: VimPosition): VimPosition | undefined {
  let at: VimPosition = from;
  const startClass = classAt(buffer, at);
  if (startClass !== 0) {
    while (at.col < buffer[at.line - 1]!.length && classAt(buffer, at) === startClass) at = { line: at.line, col: at.col + 1 };
    if (classAt(buffer, at) !== 0) return at;
  }
  for (;;) {
    if (classAt(buffer, at) !== 0) return at;
    // An empty line counts as a word.
    if (isEmptyLine(buffer, at) && at.line !== from.line) return at;
    const next = step(buffer, at, 1);
    if (!next) return undefined;
    at = next;
  }
}

function previousWordStart(buffer: Buffer, from: VimPosition): VimPosition | undefined {
  let at = step(buffer, from, -1);
  while (at && classAt(buffer, at) === 0) {
    if (isEmptyLine(buffer, at)) return at;
    at = step(buffer, at, -1);
  }
  if (!at) return from.line === 1 && from.col === 0 ? undefined : { line: 1, col: 0 };
  const kind = classAt(buffer, at);
  while (at.col > 0 && charClass(buffer[at.line - 1]![at.col - 1]) === kind) at = { line: at.line, col: at.col - 1 };
  return at;
}

function nextWordEnd(buffer: Buffer, from: VimPosition): VimPosition | undefined {
  let at = step(buffer, from, 1);
  while (at && classAt(buffer, at) === 0) at = step(buffer, at, 1);
  if (!at) return undefined;
  const kind = classAt(buffer, at);
  while (charClass(buffer[at.line - 1]![at.col + 1]) === kind) at = { line: at.line, col: at.col + 1 };
  return at;
}

// ---------------------------------------------------------------------------
// Brackets & text objects
// ---------------------------------------------------------------------------

const OPEN_TO_CLOSE: Readonly<Record<string, string>> = { "(": ")", "[": "]", "{": "}" };
const CLOSE_TO_OPEN: Readonly<Record<string, string>> = { ")": "(", "]": "[", "}": "{" };
const BLOCK_OBJECTS: Readonly<Record<string, string>> = {
  "(": "(", ")": "(", b: "(", "{": "{", "}": "{", B: "{", "[": "[", "]": "[",
};
const QUOTES = new Set(['"', "'", "`"]);

/** The bracket matching `target`, scanning from just past `from` with nesting. */
function scanBracket(
  buffer: Buffer,
  from: VimPosition,
  direction: 1 | -1,
  target: string,
  nest: string,
): VimPosition | undefined {
  let depth = 0;
  for (let at = step(buffer, from, direction); at; at = step(buffer, at, direction)) {
    const char = buffer[at.line - 1]![at.col];
    if (char === nest) depth++;
    else if (char === target) {
      if (depth === 0) return at;
      depth--;
    }
  }
  return undefined;
}

function matchingBracket(buffer: Buffer, at: VimPosition): VimPosition | undefined {
  const char = buffer[at.line - 1]![at.col]!;
  const close = OPEN_TO_CLOSE[char];
  if (close !== undefined) return scanBracket(buffer, at, 1, close, char);
  const open = CLOSE_TO_OPEN[char];
  return open !== undefined ? scanBracket(buffer, at, -1, open, char) : undefined;
}

function enclosingBlock(buffer: Buffer, at: VimPosition, open: string): { open: VimPosition; close: VimPosition } | undefined {
  const close = OPEN_TO_CLOSE[open]!;
  const line = buffer[at.line - 1]!;
  let start: VimPosition | undefined;
  if (line[at.col] === open) start = at;
  else start = scanBracket(buffer, at, -1, open, close);
  if (!start) {
    // Outside any block: seek the next one opening later on this line.
    const col = line.indexOf(open, at.col);
    if (col < 0) return undefined;
    start = { line: at.line, col };
  }
  const end = scanBracket(buffer, start, 1, close, open);
  return end ? { open: start, close: end } : undefined;
}

function quoteSpan(line: readonly string[], col: number, quote: string): readonly [number, number] | undefined {
  const marks: number[] = [];
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "\\") i++;
    else if (line[i] === quote) marks.push(i);
  }
  for (let i = 0; i + 1 < marks.length; i += 2) {
    if (col <= marks[i + 1]!) return [marks[i]!, marks[i + 1]!];
  }
  return undefined;
}

type TextObject = { readonly range: Range; readonly linewise: false } | { readonly lines: readonly [number, number]; readonly linewise: true };

function innerObject(buffer: Buffer, at: VimPosition, name: string, count: number): TextObject | undefined {
  const line = buffer[at.line - 1]!;
  const charwise = (start: VimPosition, end: VimPosition): TextObject => ({ range: { start, end }, linewise: false });

  if (name === "w") {
    if (line.length === 0) return charwise({ line: at.line, col: 0 }, { line: at.line, col: 0 });
    let start = Math.min(at.col, line.length - 1);
    const kind = charClass(line[start]);
    while (start > 0 && charClass(line[start - 1]) === kind) start--;
    let end = start;
    for (let i = 0; i < count; i++) {
      if (end === line.length) return undefined;
      const run = charClass(line[end]);
      while (end < line.length && charClass(line[end]) === run) end++;
    }
    return charwise({ line: at.line, col: start }, { line: at.line, col: end });
  }

  if (QUOTES.has(name)) {
    const span = quoteSpan(line, at.col, name);
    return span ? charwise({ line: at.line, col: span[0] + 1 }, { line: at.line, col: span[1] }) : undefined;
  }

  const open = BLOCK_OBJECTS[name];
  if (open === undefined) return undefined;
  let block = enclosingBlock(buffer, at, open);
  for (let i = 1; i < count && block; i++) {
    const parent = scanBracket(buffer, block.open, -1, open, OPEN_TO_CLOSE[open]!);
    block = parent ? enclosingBlock(buffer, parent, open) : undefined;
  }
  if (!block) return undefined;
  const opensLine = block.open.col === buffer[block.open.line - 1]!.length - 1;
  const closesLine = buffer[block.close.line - 1]!.slice(0, block.close.col).every((char) => charClass(char) === 0);
  if (opensLine && closesLine && block.close.line > block.open.line) {
    // `{` and `}` on their own line edges: the inner object is whole lines.
    if (block.close.line - block.open.line >= 2) {
      return { lines: [block.open.line + 1, block.close.line - 1], linewise: true };
    }
    const empty = { line: block.open.line, col: block.open.col + 1 };
    return charwise(empty, empty);
  }
  return charwise({ line: block.open.line, col: block.open.col + 1 }, block.close);
}

// ---------------------------------------------------------------------------
// Machine
// ---------------------------------------------------------------------------

const IDLE: VimPendingState = Object.freeze({ count: "", operator: null, operatorCount: "", prefix: null });
const OPERATORS = new Set<string>(["d", "c", "y"]);

type MotionKind = "exclusive" | "inclusive" | "linewise";

interface Motion {
  readonly target: VimPosition;
  readonly kind: MotionKind;
  /** Set when `j`/`k` must keep the remembered column. */
  readonly vertical?: boolean;
  /** Set by `$` so later vertical moves stick to the line end. */
  readonly toEnd?: boolean;
}

/** `ok` completed, `wait` needs more keys, `fail` is a beep. */
type Outcome = "ok" | "wait" | "fail";

export function createVimMachine(opts: VimMachineOptions = {}): VimMachine {
  const tabSize = Math.max(1, Math.floor(opts.tabSize ?? 2));

  // `lines` is replaced, never mutated, so snapshots can share it.
  let lines: readonly string[] = Object.freeze(splitLines(opts.text ?? ""));
  let cursor: VimPosition = { line: 1, col: 0 };
  let mode: VimMode = opts.mode ?? "NORMAL";
  let visualAnchor: VimVisualAnchor | null = null;
  let register: VimRegister = { text: "", linewise: false };
  let commandBar = "";
  let title = opts.title ?? "[No Name]";
  let pending: VimPendingState = IDLE;
  let desiredCol: number | null = 0;
  /** The pre-change state of a change that has not modified the buffer yet. */
  let openChange: VimUndoEntry | null = null;
  let undoStack: readonly VimUndoEntry[] = [];

  const lineAt = (n: number): string => lines[n - 1]!;
  const buffer = (): Buffer => lines.map(chars);

  const maxCol = (line: number, forMode: VimMode = mode): number => {
    const length = size(lineAt(line));
    return forMode === "INSERT" ? length : Math.max(0, length - 1);
  };
  const clampPosition = (at: VimPosition, forMode: VimMode = mode): VimPosition => {
    const line = clamp(Math.trunc(at.line), 1, lines.length);
    return { line, col: clamp(Math.trunc(at.col), 0, maxCol(line, forMode)) };
  };
  const place = (at: VimPosition): void => {
    cursor = clampPosition(at);
    desiredCol = cursor.col;
  };

  // ---- Undo ----------------------------------------------------------------

  /** Opens one undo unit; it is recorded only if the buffer then changes. */
  const beginChange = (): void => {
    openChange = { lines, cursor };
  };
  const endChange = (): void => {
    openChange = null;
  };
  const setLines = (next: string[]): void => {
    if (next.length === 0) next = [""];
    if (next.length === lines.length && next.every((line, i) => line === lines[i])) return;
    if (openChange) {
      undoStack = [...undoStack, openChange];
      openChange = null;
    }
    lines = Object.freeze(next);
  };
  const splice = (start: number, count: number, ...insert: string[]): void => {
    const next = [...lines];
    next.splice(start - 1, count, ...insert);
    setLines(next);
  };

  // ---- Primitive edits -----------------------------------------------------

  const textIn = ({ start, end }: Range): string => {
    if (start.line === end.line) return slice(lineAt(start.line), start.col, end.col);
    return [
      slice(lineAt(start.line), start.col),
      ...lines.slice(start.line, end.line - 1),
      slice(lineAt(end.line), 0, end.col),
    ].join("\n");
  };
  const removeRange = ({ start, end }: Range): void => {
    splice(start.line, end.line - start.line + 1, slice(lineAt(start.line), 0, start.col) + slice(lineAt(end.line), end.col));
  };
  /** Inserts at `at` and returns the position just past the inserted text. */
  const insertAt = (at: VimPosition, text: string): VimPosition => {
    const parts = splitLines(text);
    const head = slice(lineAt(at.line), 0, at.col);
    const tail = slice(lineAt(at.line), at.col);
    const out = [...parts];
    out[0] = head + out[0]!;
    const endCol = size(out[out.length - 1]!);
    out[out.length - 1] += tail;
    splice(at.line, 1, ...out);
    return { line: at.line + parts.length - 1, col: endCol };
  };

  const enterInsert = (at: VimPosition): void => {
    mode = "INSERT";
    visualAnchor = null;
    commandBar = "";
    cursor = clampPosition(at, "INSERT");
    desiredCol = cursor.col;
  };
  const enterNormal = (): void => {
    mode = "NORMAL";
    visualAnchor = null;
    endChange();
    place(cursor);
  };

  // ---- Operators -----------------------------------------------------------

  const operateLines = (operator: VimOperator, from: number, to: number): void => {
    const first = clamp(Math.min(from, to), 1, lines.length);
    const last = clamp(Math.max(from, to), 1, lines.length);
    register = { text: lines.slice(first - 1, last).join("\n"), linewise: true };
    if (operator === "y") {
      if (first < cursor.line) cursor = clampPosition({ line: first, col: cursor.col });
      return;
    }
    beginChange();
    if (operator === "d") {
      splice(first, last - first + 1);
      const line = Math.min(first, lines.length);
      place({ line, col: firstNonBlank(lineAt(line)) });
      endChange();
    } else {
      const indent = indentOf(lineAt(first));
      splice(first, last - first + 1, indent);
      enterInsert({ line: first, col: size(indent) });
    }
  };

  const operateRange = (operator: VimOperator, range: Range): void => {
    const text = textIn(range);
    if (text !== "") register = { text, linewise: false };
    if (operator === "y") {
      place(range.start);
      return;
    }
    beginChange();
    removeRange(range);
    if (operator === "c") enterInsert(range.start);
    else {
      place(range.start);
      endChange();
    }
  };

  // ---- Motions -------------------------------------------------------------

  const findOnLine = (char: string, count: number, till: boolean): Motion | undefined => {
    const line = chars(lineAt(cursor.line));
    let col = cursor.col;
    for (let i = 0; i < count; i++) {
      col = line.indexOf(char, col + 1);
      if (col < 0) return undefined;
    }
    return { target: { line: cursor.line, col: till ? col - 1 : col }, kind: "inclusive" };
  };

  const motion = (key: string, count: number, explicit: boolean, forOperator: boolean): Motion | undefined => {
    const { line, col } = cursor;
    const length = size(lineAt(line));
    const to = (target: VimPosition, kind: MotionKind = "exclusive"): Motion => ({ target, kind });
    const vertical = (targetLine: number): Motion => ({
      target: clampPosition({ line: targetLine, col: desiredCol ?? Number.MAX_SAFE_INTEGER }),
      kind: "linewise",
      vertical: true,
    });
    /** Applies `move` up to `count` times; `reached` counts the successes. */
    const repeat = (move: (b: Buffer, at: VimPosition) => VimPosition | undefined) => {
      const b = buffer();
      let at: VimPosition = cursor;
      for (let i = 0; i < count; i++) {
        const next = move(b, at);
        if (!next) return { target: i > 0 ? at : undefined, reached: i };
        at = next;
      }
      return { target: at, reached: count };
    };

    switch (key) {
      case "h":
      case "<Left>":
        return to({ line, col: Math.max(0, col - count) });
      case "l":
      case " ":
      case "<Right>":
        return to({ line, col: Math.min(forOperator ? length : maxCol(line), col + count) });
      case "j":
      case "<Down>":
        return line === lines.length ? undefined : vertical(Math.min(lines.length, line + count));
      case "k":
      case "<Up>":
        return line === 1 ? undefined : vertical(Math.max(1, line - count));
      case "w": {
        const { target, reached } = repeat(nextWordStart);
        // Running out of words lands past the last character, so `dw` takes it.
        return to(target && reached === count ? target : { line: lines.length, col: size(lineAt(lines.length)) });
      }
      case "b": {
        const { target } = repeat(previousWordStart);
        return target && to(target);
      }
      case "e": {
        const { target } = repeat(nextWordEnd);
        return target && to(target, "inclusive");
      }
      case "0":
        return to({ line, col: 0 });
      case "^":
        return to({ line, col: firstNonBlank(lineAt(line)) });
      case "$": {
        const targetLine = Math.min(lines.length, line + count - 1);
        return { target: { line: targetLine, col: Math.max(0, size(lineAt(targetLine)) - 1) }, kind: "inclusive", toEnd: true };
      }
      case "%": {
        if (explicit) {
          if (count > 100) return undefined;
          const targetLine = Math.ceil((lines.length * count) / 100);
          return to({ line: targetLine, col: firstNonBlank(lineAt(targetLine)) }, "linewise");
        }
        const text = chars(lineAt(line));
        const found = text.findIndex((char, i) => i >= col && (char in OPEN_TO_CLOSE || char in CLOSE_TO_OPEN));
        const target = found < 0 ? undefined : matchingBracket(buffer(), { line, col: found });
        return target && to(target, "inclusive");
      }
      case "gg":
      case "G": {
        const fallback = key === "gg" ? 1 : lines.length;
        const targetLine = clamp(explicit ? count : fallback, 1, lines.length);
        return to({ line: targetLine, col: firstNonBlank(lineAt(targetLine)) }, "linewise");
      }
      default:
        return undefined;
    }
  };

  const applyMotion = (found: Motion): void => {
    const keep = desiredCol;
    cursor = clampPosition(found.target);
    desiredCol = found.vertical ? keep : found.toEnd ? null : cursor.col;
  };

  const operateMotion = (operator: VimOperator, key: string, found: Motion, count: number): void => {
    if (found.kind === "linewise") {
      operateLines(operator, cursor.line, found.target.line);
      return;
    }
    let target = found.target;
    if (key === "w" && count >= 1) {
      // `dw` on a line's last word stops at the line end instead of joining.
      const b = buffer();
      let previous: VimPosition = cursor;
      for (let i = 1; i < count; i++) previous = nextWordStart(b, previous) ?? previous;
      if (target.line > previous.line) {
        if (size(lineAt(cursor.line)) === 0 && previous.line === cursor.line) {
          operateLines(operator, cursor.line, cursor.line);
          return;
        }
        target = { line: previous.line, col: size(lineAt(previous.line)) };
      }
    }
    const [start, end] = before(target, cursor) ? [target, cursor] : [cursor, target];
    operateRange(operator, {
      start,
      end: found.kind === "inclusive" ? { line: end.line, col: Math.min(size(lineAt(end.line)), end.col + 1) } : end,
    });
  };

  /** `cw` on a word changes to the word end and keeps the trailing space. */
  const changeWord = (count: number): Motion => {
    const b = buffer();
    const text = b[cursor.line - 1]!;
    const kind = charClass(text[cursor.col]);
    let at: VimPosition = cursor;
    while (charClass(text[at.col + 1]) === kind) at = { line: at.line, col: at.col + 1 };
    for (let i = 1; i < count; i++) at = nextWordEnd(b, at) ?? at;
    return { target: at, kind: "inclusive" };
  };

  // ---- Visual --------------------------------------------------------------

  const visualRange = (): { start: VimPosition; end: VimPosition; linewise: boolean } | undefined => {
    if (!visualAnchor) return undefined;
    const anchor = { line: visualAnchor.line, col: visualAnchor.col };
    const [start, end] = before(cursor, anchor) ? [cursor, anchor] : [anchor, cursor];
    if (visualAnchor.linewise) {
      return { start: { line: start.line, col: 0 }, end: { line: end.line, col: size(lineAt(end.line)) }, linewise: true };
    }
    return { start, end: { line: end.line, col: Math.min(size(lineAt(end.line)), end.col + 1) }, linewise: false };
  };

  const operateSelection = (operator: VimOperator): void => {
    const range = visualRange()!;
    mode = "NORMAL";
    visualAnchor = null;
    cursor = clampPosition(range.start);
    if (range.linewise) operateLines(operator, range.start.line, range.end.line);
    else operateRange(operator, range);
  };

  // ---- Single-key commands -------------------------------------------------

  const paste = (key: "p" | "P", count: number): Outcome => {
    if (register.text === "" && !register.linewise) return "fail";
    beginChange();
    if (register.linewise) {
      const block = splitLines(register.text);
      const pasted = Array.from({ length: count }, () => block).flat();
      const at = key === "p" ? cursor.line + 1 : cursor.line;
      splice(at, 0, ...pasted);
      place({ line: at, col: firstNonBlank(lineAt(at)) });
    } else {
      const length = size(lineAt(cursor.line));
      const at = { line: cursor.line, col: key === "p" && length > 0 ? cursor.col + 1 : cursor.col };
      const text = register.text.repeat(count);
      const end = insertAt(at, text);
      place(text.includes("\n") ? at : { line: end.line, col: end.col - 1 });
    }
    endChange();
    return "ok";
  };

  const undo = (count: number): Outcome => {
    if (undoStack.length === 0) return "fail";
    const index = Math.max(0, undoStack.length - count);
    const entry = undoStack[index]!;
    undoStack = undoStack.slice(0, index);
    openChange = null;
    lines = entry.lines;
    place(entry.cursor);
    return "ok";
  };

  const replaceChar = (key: string, count: number): Outcome => {
    const char = key === "<CR>" ? "\n" : key === "<Tab>" ? "\t" : key;
    if (chars(char).length !== 1 || cursor.col + count > size(lineAt(cursor.line))) return "fail";
    beginChange();
    const start = cursor;
    removeRange({ start, end: { line: start.line, col: start.col + count } });
    const end = insertAt(start, char.repeat(count));
    place(char === "\n" ? end : { line: end.line, col: end.col - 1 });
    endChange();
    return "ok";
  };

  const openLine = (below: boolean): void => {
    beginChange();
    const indent = indentOf(lineAt(cursor.line));
    const at = below ? cursor.line + 1 : cursor.line;
    splice(at, 0, indent);
    enterInsert({ line: at, col: size(indent) });
  };

  const command = (key: string, count: number): Outcome => {
    const length = size(lineAt(cursor.line));
    const toLineEnd = (): Range => {
      const lastLine = Math.min(lines.length, cursor.line + count - 1);
      return { start: cursor, end: { line: lastLine, col: size(lineAt(lastLine)) } };
    };
    switch (key) {
      case "i":
        beginChange();
        enterInsert(cursor);
        return "ok";
      case "a":
        beginChange();
        enterInsert({ line: cursor.line, col: length > 0 ? cursor.col + 1 : 0 });
        return "ok";
      case "I":
        beginChange();
        enterInsert({ line: cursor.line, col: lineAt(cursor.line).trim() === "" ? length : firstNonBlank(lineAt(cursor.line)) });
        return "ok";
      case "A":
        beginChange();
        enterInsert({ line: cursor.line, col: length });
        return "ok";
      case "o":
        openLine(true);
        return "ok";
      case "O":
        openLine(false);
        return "ok";
      case "x":
        if (length === 0) return "fail";
        operateRange("d", { start: cursor, end: { line: cursor.line, col: Math.min(length, cursor.col + count) } });
        return "ok";
      case "D":
        operateRange("d", toLineEnd());
        return "ok";
      case "C":
        operateRange("c", toLineEnd());
        return "ok";
      case "p":
      case "P":
        return paste(key, count);
      case "u":
        return undo(count);
      case "v":
      case "V":
        mode = "VISUAL";
        commandBar = "";
        visualAnchor = { line: cursor.line, col: cursor.col, linewise: key === "V" };
        return "ok";
      case ":":
        mode = "COMMAND";
        commandBar = ":";
        return "ok";
      default:
        return "fail";
    }
  };

  // ---- Key dispatch --------------------------------------------------------

  const normalKey = (key: string): Outcome => {
    const { prefix, operator } = pending;
    const visual = mode === "VISUAL";
    const explicit = pending.count !== "" || pending.operatorCount !== "";
    const count = Math.min(9999, (Number(pending.count) || 1) * (Number(pending.operatorCount) || 1));
    const wait = (patch: Partial<VimPendingState>): Outcome => {
      pending = { ...pending, ...patch };
      return "wait";
    };
    const move = (name: string, found: Motion | undefined): Outcome => {
      if (!found) return "fail";
      if (operator) operateMotion(operator, name, found, count);
      else applyMotion(found);
      return "ok";
    };

    if (key === "<Esc>") {
      if (visual) enterNormal();
      return "ok";
    }

    if (prefix === "r") return replaceChar(key, count);
    if (prefix === "f" || prefix === "t") {
      const char = key === "<Tab>" ? "\t" : key;
      return move(prefix, findOnLine(char, count, prefix === "t"));
    }
    if (prefix === "g") return key === "g" ? move("gg", motion("gg", count, explicit, operator !== null)) : "fail";
    if (prefix === "i") {
      const object = innerObject(buffer(), cursor, key, count);
      if (!object) return "fail";
      if (visual) {
        const [start, end] = object.linewise
          ? [{ line: object.lines[0], col: 0 }, { line: object.lines[1], col: maxCol(object.lines[1]) }]
          : [object.range.start, { line: object.range.end.line, col: Math.max(0, object.range.end.col - 1) }];
        visualAnchor = { ...start, linewise: object.linewise };
        cursor = clampPosition(end);
        desiredCol = cursor.col;
      } else if (object.linewise) operateLines(operator!, object.lines[0], object.lines[1]);
      else operateRange(operator!, object.range);
      return "ok";
    }

    if (/^\d$/.test(key)) {
      const digits = operator ? pending.operatorCount : pending.count;
      if (key !== "0" || digits !== "") {
        return wait(operator ? { operatorCount: digits + key } : { count: digits + key });
      }
    }
    if (key === "f" || key === "t" || key === "g") return wait({ prefix: key });
    if (key === "i" && (operator || visual)) return wait({ prefix: "i" });

    if (visual) {
      if (key === "d" || key === "x") operateSelection("d");
      else if (key === "y") operateSelection("y");
      else if (key === "c" || key === "s") operateSelection("c");
      else if (key === "v" || key === "V") {
        const linewise = key === "V";
        if (visualAnchor!.linewise === linewise) enterNormal();
        else visualAnchor = { ...visualAnchor!, linewise };
      } else if (key === "o") {
        const anchor = visualAnchor!;
        visualAnchor = { ...cursor, linewise: anchor.linewise };
        place(anchor);
      } else return move(key, motion(key, count, explicit, false));
      return "ok";
    }

    if (operator) {
      if (key === operator) {
        operateLines(operator, cursor.line, cursor.line + count - 1);
        return "ok";
      }
      if (key === "w" && operator === "c" && charClass(chars(lineAt(cursor.line))[cursor.col]) !== 0) {
        return move("e", changeWord(count));
      }
      return move(key, motion(key, count, explicit, true));
    }
    if (key === "r") return wait({ prefix: "r" });
    if (OPERATORS.has(key)) return wait({ operator: key as VimOperator });

    const found = motion(key, count, explicit, false);
    if (found) {
      applyMotion(found);
      return "ok";
    }
    return command(key, count);
  };

  const insertKey = (key: string): Outcome => {
    switch (key) {
      case "<Esc>":
        mode = "NORMAL";
        endChange();
        place({ line: cursor.line, col: cursor.col - 1 });
        return "ok";
      case "<CR>": {
        const indent = indentOf(slice(lineAt(cursor.line), 0, cursor.col));
        insertText(`\n${indent}`);
        return "ok";
      }
      case "<Tab>": {
        insertText(" ".repeat(tabSize - (cursor.col % tabSize)));
        return "ok";
      }
      case "<BS>":
        deleteBackward();
        return "ok";
      case "<Left>":
      case "<Right>":
      case "<Up>":
      case "<Down>": {
        const dx = key === "<Left>" ? -1 : key === "<Right>" ? 1 : 0;
        const dy = key === "<Up>" ? -1 : key === "<Down>" ? 1 : 0;
        place({ line: cursor.line + dy, col: cursor.col + dx });
        // Moving the cursor ends the undo unit; further typing starts another.
        beginChange();
        return "ok";
      }
      default:
        insertText(key);
        return "ok";
    }
  };

  const execute = (source: string): Outcome => {
    const name = source.trim();
    mode = "NORMAL";
    if (name === "w" || name === "write" || name === "wq" || name === "x") commandBar = `"${title}" written`;
    else if (name === "" || name === "q" || name === "q!") commandBar = "";
    else if (/^\d+$/.test(name)) {
      commandBar = "";
      const line = clamp(Number(name), 1, lines.length);
      place({ line, col: firstNonBlank(lineAt(line)) });
    } else {
      commandBar = `E492: Not an editor command: ${name}`;
      return "fail";
    }
    return "ok";
  };

  const commandKey = (key: string): Outcome => {
    if (key === "<Esc>") {
      mode = "NORMAL";
      commandBar = "";
      return "ok";
    }
    if (key === "<CR>") return execute(commandBar.slice(1));
    if (key === "<BS>") {
      commandBar = slice(commandBar, 0, -1);
      if (commandBar !== "") return "wait";
      mode = "NORMAL";
      return "ok";
    }
    if (chars(key).length !== 1) return "fail";
    commandBar += key;
    return "wait";
  };

  function insertText(text: string): void {
    cursor = insertAt(cursor, text);
    desiredCol = cursor.col;
  }

  function deleteBackward(): void {
    const { line, col } = cursor;
    if (col > 0) {
      removeRange({ start: { line, col: col - 1 }, end: cursor });
      cursor = { line, col: col - 1 };
    } else if (line > 1) {
      const start = { line: line - 1, col: size(lineAt(line - 1)) };
      removeRange({ start, end: cursor });
      cursor = start;
    }
    desiredCol = cursor.col;
  }

  /** Programmatic typing: switch to INSERT where the cursor already is. */
  const ensureInsert = (): void => {
    if (mode === "INSERT") return;
    pending = IDLE;
    beginChange();
    enterInsert(cursor);
  };

  const press = (input: VimKeyToken | string): VimKeyResult => {
    const { key } = typeof input === "string" ? vimKeyToken(input) : input;
    const startMode = mode;
    const typing = startMode === "INSERT" && key !== "<Esc>";
    const continues =
      (startMode === "COMMAND" && key !== "<CR>" && key !== "<Esc>") ||
      pending.count !== "" || pending.operator !== null || pending.prefix !== null;

    const outcome =
      startMode === "INSERT" ? insertKey(key) : startMode === "COMMAND" ? commandKey(key) : normalKey(key);
    if (outcome !== "wait") pending = IDLE;

    let sound: KeystrokeSoundKind;
    if (outcome === "fail") sound = "error";
    else if (key === "<Esc>") sound = "escape";
    else if (key === "<CR>") sound = "enter";
    else if (key === "<BS>") sound = "backspace";
    else if (mode !== startMode) sound = "mode";
    else if (key === " ") sound = "space";
    else sound = "key";

    return { sound, pending: outcome === "wait", continues, command: !typing && outcome === "ok" };
  };

  cursor = clampPosition(opts.cursor ?? cursor);
  desiredCol = cursor.col;
  if (mode === "INSERT") beginChange();

  const machine: VimMachine = {
    get lines() {
      return lines;
    },
    get text() {
      return lines.join("\n");
    },
    get cursor() {
      return cursor;
    },
    get mode() {
      return mode;
    },
    get visualAnchor() {
      return visualAnchor;
    },
    get register() {
      return register;
    },
    get commandBar() {
      return commandBar;
    },
    get selection() {
      const range = visualRange();
      if (!range) return undefined;
      return {
        startLine: range.start.line,
        startCol: range.start.col,
        endLine: range.end.line,
        endCol: range.end.col,
        ...(range.linewise ? { linewise: true } : {}),
      };
    },
    get undoDepth() {
      return undoStack.length;
    },
    press,
    keys: (keys) => tokenizeVimKeys(keys).map(press),
    insert(text) {
      if (mode === "COMMAND") {
        commandBar += text;
        return;
      }
      ensureInsert();
      insertText(text);
    },
    backspace() {
      if (mode === "COMMAND") {
        commandKey("<BS>");
        return;
      }
      ensureInsert();
      deleteBackward();
    },
    replaceBefore(count, text) {
      ensureInsert();
      const start = { line: cursor.line, col: Math.max(0, cursor.col - Math.max(0, Math.trunc(count))) };
      const next = [...lines];
      const head = slice(lineAt(cursor.line), 0, start.col);
      const parts = splitLines(text);
      const tail = slice(lineAt(cursor.line), cursor.col);
      parts[0] = head + parts[0]!;
      const endCol = size(parts[parts.length - 1]!);
      parts[parts.length - 1] += tail;
      next.splice(cursor.line - 1, 1, ...parts);
      setLines(next);
      cursor = { line: start.line + parts.length - 1, col: endCol };
      desiredCol = endCol;
    },
    replaceAll(text) {
      const wasInsert = mode === "INSERT";
      pending = IDLE;
      visualAnchor = null;
      commandBar = "";
      if (!wasInsert) mode = "NORMAL";
      beginChange();
      setLines(splitLines(text));
      place(cursor);
      endChange();
      if (wasInsert) beginChange();
    },
    moveTo(line, col) {
      pending = IDLE;
      place({ line, col: col ?? Number.MAX_SAFE_INTEGER });
      if (mode === "INSERT") beginChange();
    },
    setMode(next) {
      pending = IDLE;
      commandBar = "";
      if (next === "INSERT") {
        if (mode !== "INSERT") ensureInsert();
      } else enterNormal();
    },
    setTitle(next) {
      title = next;
    },
    snapshot() {
      return Object.freeze({
        lines,
        cursor,
        mode,
        visualAnchor,
        register,
        commandBar,
        title,
        pending,
        desiredCol,
        openChange,
        undoStack,
      });
    },
    restore(snapshot) {
      ({ lines, cursor, mode, visualAnchor, register, commandBar, title, pending, desiredCol, openChange, undoStack } =
        snapshot);
    },
  };

  return machine;
}
