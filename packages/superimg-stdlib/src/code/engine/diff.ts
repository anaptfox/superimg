//! Magic Move token identity (3 tiers) and unified diff parsing.
//!
//!   1. Explicit author `entityId` (duplicates within one frame throw).
//!   2. Line-level LCS anchors first, then identifier/literal matching inside
//!      corresponding lines (TokenKind + column proximity). Only identifiers and
//!      literals may cross lines. Punctuation travels with its own line or
//!      crossfades in place. Whitespace is never a token.
//!   3. Deterministic left-to-right tie-break.

import type { LexLine, LexToken, TokenKind } from "../types.js";
import { CodeLayoutError, FALLBACK_CODE_ENGINE_DEPS, type CodeEngineDeps } from "./deps.js";

/** A `LexToken` that may carry an author identity (params, directives). */
export interface DiffInputToken extends LexToken {
  readonly entityId?: string;
}

export interface DiffInputLine {
  readonly tokens: readonly DiffInputToken[];
}

export type TokenClass = "identifier" | "literal" | "keyword" | "comment" | "punctuation";

/** One visible (non-whitespace) token positioned on the monospace grid. */
export interface CodeSegment {
  readonly text: string;
  readonly kind: TokenKind;
  readonly tokenClass: TokenClass;
  /** 1-based line number. */
  readonly line: number;
  /** 0-based cell column. */
  readonly column: number;
  /** Width in cells. */
  readonly width: number;
  /** Index of this segment within its line. */
  readonly index: number;
  /** UTF-16 offset within the reconstructed (tab-expanded) line text. */
  readonly start: number;
  readonly entityId?: string;
  readonly color?: string;
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly underline?: boolean;
}

export interface SegmentOptions {
  readonly tabSize?: number;
  /** Author entity ids keyed by `line:match`. */
  readonly entities?: Readonly<Record<string, string>>;
  readonly deps?: Partial<Pick<CodeEngineDeps, "expandTabs" | "stringCellWidth">>;
}

export interface SegmentedLine {
  readonly line: number;
  /** Tab-expanded line text, without trailing whitespace. */
  readonly text: string;
  readonly segments: readonly CodeSegment[];
}

const LITERAL_KINDS = new Set<TokenKind>(["string", "template", "number", "boolean", "regex"]);
const UNSPLIT_KINDS = new Set<TokenKind>(["string", "template", "number", "regex", "comment"]);
// Keep combining marks, variation selectors (U+FE0E/FE0F), and ZWJ sequences attached to their symbol.
const PIECE =
  /(\s+)|([\p{L}\p{M}\p{N}_$]+)|([()[\]{};,.])|((?:(?![\s\p{L}\p{M}\p{N}_$()[\]{};,.])[\s\S](?:[\p{M}\uFE0E\uFE0F]|\u200D(?![\s()[\]{};,.])[\s\S])*)+)/gu;

function classify(text: string, kind: TokenKind): TokenClass {
  if (kind === "comment") return "comment";
  if (LITERAL_KINDS.has(kind)) return "literal";
  if (!/[\p{L}\p{N}_$]/u.test(text)) return "punctuation";
  return kind === "keyword" || kind === "control" ? "keyword" : "identifier";
}

export function segmentLine(input: DiffInputLine, lineNumber: number, opts: SegmentOptions = {}): SegmentedLine {
  const expandTabs = opts.deps?.expandTabs ?? FALLBACK_CODE_ENGINE_DEPS.expandTabs;
  const cellWidth = opts.deps?.stringCellWidth ?? FALLBACK_CODE_ENGINE_DEPS.stringCellWidth;
  const tabSize = opts.tabSize ?? 2;
  const segments: CodeSegment[] = [];
  let column = 0;
  let text = "";
  let textColumn = 0;

  const emit = (token: DiffInputToken, piece: string, at: number) => {
    const width = cellWidth(piece);
    text += " ".repeat(Math.max(0, at - textColumn));
    segments.push({
      text: piece,
      kind: token.kind,
      tokenClass: classify(piece, token.kind),
      line: lineNumber,
      column: at,
      width,
      index: segments.length,
      start: text.length,
      ...(token.entityId !== undefined ? { entityId: token.entityId } : {}),
      ...(token.color !== undefined ? { color: token.color } : {}),
      ...(token.bold !== undefined ? { bold: token.bold } : {}),
      ...(token.italic !== undefined ? { italic: token.italic } : {}),
      ...(token.underline !== undefined ? { underline: token.underline } : {}),
    });
    text += piece;
    textColumn = at + width;
  };

  for (const token of input.tokens) {
    const raw = token.text.replace(/[\r\n]/g, "");
    // Tab stops are line-relative, so pad up to the token's column before expanding.
    const expanded = raw.includes("\t") ? expandTabs(" ".repeat(column) + raw, tabSize).slice(column) : raw;
    if (token.entityId !== undefined || UNSPLIT_KINDS.has(token.kind)) {
      const trimmed = expanded.trim();
      if (trimmed) emit(token, trimmed, column + cellWidth(expanded.slice(0, expanded.length - expanded.trimStart().length)));
    } else {
      for (const match of expanded.matchAll(PIECE)) {
        const piece = match[0];
        if (match[1] === undefined) {
          const at = column + cellWidth(expanded.slice(0, match.index ?? 0));
          emit(token, piece, at);
        }
      }
    }
    column += cellWidth(expanded);
  }

  const line: SegmentedLine = { line: lineNumber, text, segments };
  return opts.entities ? applyEntities(line, opts.entities) : line;
}

function applyEntities(line: SegmentedLine, entities: Readonly<Record<string, string>>): SegmentedLine {
  const prefix = `${line.line}:`;
  let segments: CodeSegment[] | undefined;
  for (const [key, entityId] of Object.entries(entities)) {
    if (!key.startsWith(prefix)) continue;
    const match = key.slice(prefix.length);
    if (!match) continue;
    const current: readonly CodeSegment[] = segments ?? line.segments;
    let found = current.find((segment) => segment.text === match);
    if (!found) {
      const at = line.text.indexOf(match);
      if (at >= 0) found = current.find((segment) => segment.start + segment.text.length > at);
    }
    if (!found) continue;
    segments ??= [...line.segments];
    segments[found.index] = { ...found, entityId };
  }
  return segments ? { ...line, segments } : line;
}

export function segmentLines(lines: readonly DiffInputLine[], opts: SegmentOptions = {}): SegmentedLine[] {
  return lines.map((line, index) => segmentLine(line, index + 1, opts));
}

/** Entity id → segment for one frame. Throws on duplicates. */
export function indexEntities(lines: readonly SegmentedLine[]): Map<string, CodeSegment> {
  const out = new Map<string, CodeSegment>();
  for (const line of lines) {
    for (const segment of line.segments) {
      if (segment.entityId === undefined) continue;
      const previous = out.get(segment.entityId);
      if (previous) {
        throw new CodeLayoutError(
          "DUPLICATE_ENTITY_ID",
          `entityId "${segment.entityId}" appears twice in one frame (lines ${previous.line} and ${segment.line})`,
        );
      }
      out.set(segment.entityId, segment);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Diff
// ---------------------------------------------------------------------------

export type CodeTokenPair =
  | { readonly id: string; readonly kind: "move"; readonly from: CodeSegment; readonly to: CodeSegment }
  | { readonly id: string; readonly kind: "enter"; readonly from: null; readonly to: CodeSegment }
  | { readonly id: string; readonly kind: "exit"; readonly from: CodeSegment; readonly to: null };

export interface CodeLinePair {
  readonly from: number;
  readonly to: number;
  /** `unchanged` is an LCS anchor; `moved` is identical text relocated; `modified` is an edited line. */
  readonly kind: "unchanged" | "moved" | "modified";
}

export interface CodeLineStats {
  readonly added: number;
  readonly removed: number;
  readonly unchanged: number;
}

export interface CodeFrameDiff {
  readonly pairs: readonly CodeTokenPair[];
  readonly stats: CodeLineStats;
  readonly linePairs: readonly CodeLinePair[];
  /** 1-based `to` lines with no unchanged anchor. */
  readonly addedLines: readonly number[];
  /** 1-based `from` lines with no unchanged anchor. */
  readonly removedLines: readonly number[];
}

export interface DiffCodeFramesOptions {
  readonly tabSize?: number;
  readonly fromEntities?: Readonly<Record<string, string>>;
  readonly toEntities?: Readonly<Record<string, string>>;
  /** Furthest an identifier/literal may fly between lines. Default 24. */
  readonly maxFlyLines?: number;
  readonly deps?: SegmentOptions["deps"];
}

/** Weighted order-preserving alignment. Ties resolve to the leftmost match. */
function align(rows: number, cols: number, weight: (i: number, j: number) => number): [number, number][] {
  if (rows === 0 || cols === 0) return [];
  const stride = cols + 1;
  const table = new Float64Array((rows + 1) * stride);
  const weights = new Float64Array(rows * cols);
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = cols - 1; j >= 0; j--) {
      const w = weight(i, j);
      weights[i * cols + j] = w;
      const take = w > 0 ? w + table[(i + 1) * stride + j + 1]! : 0;
      table[i * stride + j] = Math.max(take, table[(i + 1) * stride + j]!, table[i * stride + j + 1]!);
    }
  }
  const out: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    const w = weights[i * cols + j]!;
    if (w > 0 && table[i * stride + j] === w + table[(i + 1) * stride + j + 1]!) {
      out.push([i++, j++]);
    } else if (table[(i + 1) * stride + j]! >= table[i * stride + j + 1]!) i++;
    else j++;
  }
  return out;
}

function lineKey(line: SegmentedLine): string {
  return line.segments.map((segment) => segment.text).join("\u0001");
}

function isTrivial(line: SegmentedLine): boolean {
  return line.segments.every((segment) => segment.tokenClass === "punctuation");
}

function similarity(a: SegmentedLine, b: SegmentedLine): number {
  const words = (line: SegmentedLine) => line.segments.filter((segment) => segment.tokenClass !== "punctuation");
  const left = words(a);
  const right = words(b);
  if (left.length === 0 || right.length === 0) return 0;
  const bag = new Map<string, number>();
  for (const segment of left) bag.set(segment.text, (bag.get(segment.text) ?? 0) + 1);
  let shared = 0;
  for (const segment of right) {
    const count = bag.get(segment.text) ?? 0;
    if (count > 0) {
      shared++;
      bag.set(segment.text, count - 1);
    }
  }
  return (2 * shared) / (left.length + right.length);
}

function matchLines(from: readonly SegmentedLine[], to: readonly SegmentedLine[]): CodeLinePair[] {
  const fromKeys = from.map(lineKey);
  const toKeys = to.map(lineKey);
  // Substantial lines anchor first so a lone `}` can never outvote real code.
  const strong = align(from.length, to.length, (i, j) =>
    fromKeys[i] === toKeys[j] && !isTrivial(from[i]!) ? 1 + fromKeys[i]!.length : 0,
  );

  const anchors: [number, number][] = [];
  let previous: [number, number] = [-1, -1];
  for (const next of [...strong, [from.length, to.length] as [number, number]]) {
    const fromStart = previous[0] + 1;
    const toStart = previous[1] + 1;
    const rows = next[0] - fromStart;
    const cols = next[1] - toStart;
    // Blank and punctuation-only lines anchor only when they hold their offset
    // from a neighbouring substantial anchor.
    for (const [i, j] of align(rows, cols, (i, j) => {
      const a = from[fromStart + i]!;
      if (fromKeys[fromStart + i] !== toKeys[toStart + j] || !isTrivial(a)) return 0;
      const fromStartDrift = Math.abs(i - j);
      const fromEndDrift = Math.abs(rows - i - (cols - j));
      if (fromStartDrift > 1 && fromEndDrift > 1) return 0;
      // Among identical braces, prefer matching indentation and an exact offset.
      return (
        1 +
        (indentOf(a) === indentOf(to[toStart + j]!) ? 0.5 : 0) +
        (Math.min(fromStartDrift, fromEndDrift) === 0 ? 0.25 : 0)
      );
    })) {
      anchors.push([fromStart + i, toStart + j]);
    }
    if (next[0] < from.length) anchors.push(next);
    previous = next;
  }

  const pairs: CodeLinePair[] = anchors.map(([i, j]) => ({ from: i + 1, to: j + 1, kind: "unchanged" }));
  const usedFrom = new Set(anchors.map(([i]) => i));
  const usedTo = new Set(anchors.map(([, j]) => j));

  const moved: [number, number][] = [];
  from.forEach((line, i) => {
    if (usedFrom.has(i) || isTrivial(line)) return;
    to.forEach((_, j) => {
      if (!usedTo.has(j) && fromKeys[i] === toKeys[j]) moved.push([i, j]);
    });
  });
  moved.sort((a, b) => Math.abs(a[0] - a[1]) - Math.abs(b[0] - b[1]) || a[0] - b[0] || a[1] - b[1]);
  for (const [i, j] of moved) {
    if (usedFrom.has(i) || usedTo.has(j)) continue;
    usedFrom.add(i);
    usedTo.add(j);
    pairs.push({ from: i + 1, to: j + 1, kind: "moved" });
  }

  // Edited lines pair monotonically inside the hunk between two anchors.
  previous = [-1, -1];
  for (const next of [...anchors, [from.length, to.length] as [number, number]]) {
    const left: number[] = [];
    const right: number[] = [];
    for (let i = previous[0] + 1; i < next[0]; i++) if (!usedFrom.has(i)) left.push(i);
    for (let j = previous[1] + 1; j < next[1]; j++) if (!usedTo.has(j)) right.push(j);
    for (const [a, b] of align(left.length, right.length, (a, b) => {
      const score = similarity(from[left[a]!]!, to[right[b]!]!);
      return score >= 0.3 ? score : 0;
    })) {
      usedFrom.add(left[a]!);
      usedTo.add(right[b]!);
      pairs.push({ from: left[a]! + 1, to: right[b]! + 1, kind: "modified" });
    }
    previous = next;
  }

  return pairs.sort((a, b) => a.to - b.to || a.from - b.from);
}

const NAME_KINDS = new Set<TokenKind>(["plain", "variable", "property", "function", "type", "attr", "tag"]);

function kindAffinity(a: CodeSegment, b: CodeSegment): number {
  if (a.kind === b.kind) return 10;
  return NAME_KINDS.has(a.kind) && NAME_KINDS.has(b.kind) ? 6 : 0;
}

const CLASS_WEIGHT: Record<TokenClass, number> = { identifier: 5, literal: 4, keyword: 3, comment: 2, punctuation: 1 };

interface Candidate {
  readonly from: CodeSegment;
  readonly to: CodeSegment;
  readonly score: number;
}

/** Tier 3: highest score, then leftmost source, then leftmost target. */
function takeBest(candidates: Candidate[], claim: (from: CodeSegment, to: CodeSegment) => void): void {
  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      a.from.line - b.from.line ||
      a.from.column - b.from.column ||
      a.to.line - b.to.line ||
      a.to.column - b.to.column,
  );
  for (const { from, to } of candidates) claim(from, to);
}

function indentOf(line: SegmentedLine): number {
  return line.segments[0]?.column ?? 0;
}

function sanitizeId(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, (char) => `_${char.codePointAt(0)!.toString(36)}`);
}

export function diffSegmentedFrames(
  from: readonly SegmentedLine[],
  to: readonly SegmentedLine[],
  opts: Pick<DiffCodeFramesOptions, "maxFlyLines"> = {},
): CodeFrameDiff {
  const matched = new Map<CodeSegment, CodeSegment>();
  const claimed = new Set<CodeSegment>();
  const claim = (a: CodeSegment, b: CodeSegment) => {
    if (matched.has(a) || claimed.has(b)) return;
    matched.set(a, b);
    claimed.add(b);
  };

  // Tier 1.
  const toEntityIndex = indexEntities(to);
  for (const [entityId, segment] of indexEntities(from)) {
    const target = toEntityIndex.get(entityId);
    if (target) claim(segment, target);
  }
  // An author-identified token never falls through to heuristic matching.
  const free = (segment: CodeSegment) => segment.entityId === undefined;

  // Tier 2: corresponding lines.
  const linePairs = matchLines(from, to);
  for (const pair of linePairs) {
    const fromLine = from[pair.from - 1]!;
    const toLine = to[pair.to - 1]!;
    const left = fromLine.segments.filter((segment) => free(segment) && !matched.has(segment));
    const right = toLine.segments.filter((segment) => free(segment) && !claimed.has(segment));

    const candidates: Candidate[] = [];
    for (const a of left) {
      if (a.tokenClass === "punctuation") continue;
      for (const b of right) {
        if (a.text !== b.text || a.tokenClass !== b.tokenClass) continue;
        const drift = Math.abs(a.column - indentOf(fromLine) - (b.column - indentOf(toLine)));
        candidates.push({ from: a, to: b, score: CLASS_WEIGHT[a.tokenClass] * 10 + kindAffinity(a, b) - drift * 0.05 });
      }
    }
    takeBest(candidates, claim);

    // A line relocated far away does not drag its punctuation with it.
    if (pair.kind === "moved" && Math.abs(pair.to - pair.from) > 1) continue;
    const leftPunct = left.filter((segment) => segment.tokenClass === "punctuation");
    const rightPunct = right.filter((segment) => segment.tokenClass === "punctuation");
    for (const [i, j] of align(leftPunct.length, rightPunct.length, (i, j) => {
      const a = leftPunct[i]!;
      const b = rightPunct[j]!;
      if (a.text !== b.text) return 0;
      const drift = Math.abs(a.column - indentOf(fromLine) - (b.column - indentOf(toLine)));
      return 1 + 1 / (1 + drift);
    })) {
      claim(leftPunct[i]!, rightPunct[j]!);
    }
  }

  // Tier 2: only names and literals may cross lines.
  const maxFly = opts.maxFlyLines ?? 24;
  const targets = new Map<string, CodeSegment[]>();
  const flies = (segment: CodeSegment) =>
    free(segment) && (segment.tokenClass === "identifier" || segment.tokenClass === "literal");
  for (const line of to) {
    for (const segment of line.segments) {
      if (!flies(segment) || claimed.has(segment)) continue;
      const list = targets.get(segment.text);
      if (list) list.push(segment);
      else targets.set(segment.text, [segment]);
    }
  }
  const crossing: Candidate[] = [];
  for (const line of from) {
    for (const a of line.segments) {
      if (!flies(a) || matched.has(a)) continue;
      for (const b of targets.get(a.text) ?? []) {
        const distance = Math.abs(b.line - a.line);
        const affinity = kindAffinity(a, b);
        if (a.tokenClass !== b.tokenClass || affinity === 0 || distance > maxFly) continue;
        crossing.push({ from: a, to: b, score: affinity - distance * 0.5 - Math.abs(b.column - a.column) * 0.05 });
      }
    }
  }
  takeBest(crossing, claim);

  const sourceOf = new Map<CodeSegment, CodeSegment>();
  for (const [a, b] of matched) sourceOf.set(b, a);

  const pairs: CodeTokenPair[] = [];
  for (const line of to) {
    for (const segment of line.segments) {
      const source = sourceOf.get(segment);
      const id =
        segment.entityId !== undefined ? `e-${sanitizeId(segment.entityId)}` : `t${segment.line}_${segment.index}`;
      pairs.push(
        source
          ? { id, kind: "move", from: source, to: segment }
          : { id, kind: "enter", from: null, to: segment },
      );
    }
  }
  for (const line of from) {
    for (const segment of line.segments) {
      if (!matched.has(segment)) {
        pairs.push({ id: `x${segment.line}_${segment.index}`, kind: "exit", from: segment, to: null });
      }
    }
  }

  const anchoredFrom = new Set<number>();
  const anchoredTo = new Set<number>();
  for (const pair of linePairs) {
    if (pair.kind !== "unchanged") continue;
    anchoredFrom.add(pair.from);
    anchoredTo.add(pair.to);
  }
  const addedLines = to.map((line) => line.line).filter((n) => !anchoredTo.has(n));
  const removedLines = from.map((line) => line.line).filter((n) => !anchoredFrom.has(n));

  return {
    pairs,
    linePairs,
    addedLines,
    removedLines,
    stats: { added: addedLines.length, removed: removedLines.length, unchanged: anchoredTo.size },
  };
}

export function diffCodeFrames(
  fromLines: readonly DiffInputLine[] | readonly LexLine[],
  toLines: readonly DiffInputLine[] | readonly LexLine[],
  opts: DiffCodeFramesOptions = {},
): CodeFrameDiff {
  const base: SegmentOptions = {
    ...(opts.tabSize !== undefined ? { tabSize: opts.tabSize } : {}),
    ...(opts.deps ? { deps: opts.deps } : {}),
  };
  return diffSegmentedFrames(
    segmentLines(fromLines, { ...base, ...(opts.fromEntities ? { entities: opts.fromEntities } : {}) }),
    segmentLines(toLines, { ...base, ...(opts.toEntities ? { entities: opts.toEntities } : {}) }),
    opts,
  );
}

// ---------------------------------------------------------------------------
// Unified diff
// ---------------------------------------------------------------------------

export interface ParsedUnifiedDiff {
  readonly filename?: string;
  readonly before: string;
  readonly after: string;
  /** 1-based line numbers within `after`. */
  readonly addedLines: number[];
  /** 1-based line numbers within `before`. */
  readonly removedLines: number[];
}

const HUNK_HEADER = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;

function headerPath(line: string): string | undefined {
  const raw = line.slice(4).split("\t")[0]!.trim().replace(/^"(.*)"$/, "$1");
  if (!raw || raw === "/dev/null") return undefined;
  return raw.replace(/^[ab]\//, "");
}

/** Parses the first file of a git or plain unified diff. Hunks are concatenated. */
export function parseUnifiedDiff(unifiedDiff: string): ParsedUnifiedDiff {
  const lines = unifiedDiff.replace(/\r\n/g, "\n").split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  const hasHunks = lines.some((line) => HUNK_HEADER.test(line));
  const before: string[] = [];
  const after: string[] = [];
  const addedLines: number[] = [];
  const removedLines: number[] = [];
  let oldName: string | undefined;
  let newName: string | undefined;
  // Remaining hunk lines per side. Counting keeps `--- comment` removals intact.
  let oldLeft = 0;
  let newLeft = 0;
  let files = 0;
  let sawHunk = false;

  for (const line of lines) {
    const inHunk = oldLeft > 0 || newLeft > 0 || !hasHunks;
    if (!inHunk) {
      const hunk = HUNK_HEADER.exec(line);
      if (hunk) {
        sawHunk = true;
        oldLeft = Number(hunk[1] ?? 1);
        newLeft = Number(hunk[2] ?? 1);
      } else if (line.startsWith("diff --git ")) {
        if (++files > 1 && sawHunk) break;
      } else if (line.startsWith("--- ")) {
        if (sawHunk) break;
        oldName = headerPath(line);
      } else if (line.startsWith("+++ ")) {
        newName = headerPath(line);
      } else if (sawHunk && (line[0] === "+" || line[0] === "-" || line[0] === " ")) {
        // Tolerate diffs whose hunk header counts are shorter than the actual body.
        const marker = line[0];
        const body = line.slice(1);
        if (marker === "+") {
          after.push(body);
          addedLines.push(after.length);
        } else if (marker === "-") {
          before.push(body);
          removedLines.push(before.length);
        } else {
          before.push(body);
          after.push(body);
        }
      }
      continue;
    }
    if (!hasHunks) {
      if (line.startsWith("--- ")) {
        oldName = headerPath(line);
        continue;
      }
      if (line.startsWith("+++ ")) {
        newName = headerPath(line);
        continue;
      }
      if (line.startsWith("diff --git ") || line.startsWith("index ")) continue;
    }
    const marker = line[0];
    const body = line.slice(1);
    if (marker === "\\") continue;
    if (marker === "+") {
      after.push(body);
      addedLines.push(after.length);
      newLeft--;
    } else if (marker === "-") {
      before.push(body);
      removedLines.push(before.length);
      oldLeft--;
    } else {
      // Context. Editors often strip the lone space from blank context lines.
      const text = marker === " " ? body : line;
      before.push(text);
      after.push(text);
      oldLeft--;
      newLeft--;
    }
  }

  if (before.length === 0 && after.length === 0) {
    throw new CodeLayoutError("INVALID_DIFF", "no hunk lines found in unified diff");
  }
  const filename = newName ?? oldName;
  return {
    ...(filename !== undefined ? { filename } : {}),
    before: before.join("\n"),
    after: after.join("\n"),
    addedLines,
    removedLines,
  };
}
