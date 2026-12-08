//! Font-size independent preparation of one resolved step: live params, tab
//! expansion, folds, reveal budget and line-end lenses, all in grid cells.

import type { CodeDiagnostic, CodeFold, CodeParam, ResolvedCodeStep } from "../types.js";
import type { CodeEngineDeps } from "./deps.js";
import { indexEntities, segmentLines, type DiffInputLine, type DiffInputToken, type SegmentedLine } from "./diff.js";

export interface PreparedParam {
  readonly key: string;
  readonly param: CodeParam;
}

export interface PreparedFold {
  readonly fold: CodeFold;
  readonly start: number;
  readonly end: number;
  readonly open: number;
  readonly label: string;
  readonly indent: number;
}

export interface LineVisibility {
  /** 1 fully visible, 0 collapsed into a fold pill. */
  readonly factor: number;
  readonly foldId?: string;
}

export interface LineLens {
  readonly key: string;
  readonly text: string;
  readonly column: number;
  readonly source: "values" | "inline";
  readonly color?: string;
}

export interface PreparedStep {
  readonly step: ResolvedCodeStep<unknown>;
  readonly lines: readonly SegmentedLine[];
  /** Keyed by the entity id given to each substituted segment. */
  readonly params: ReadonlyMap<string, PreparedParam>;
  readonly folds: readonly PreparedFold[];
  readonly visibility: readonly LineVisibility[];
  /** Code points shown per line; `Infinity` when fully revealed. */
  readonly revealed: readonly number[];
  /** Typing position while `reveal < 1`. */
  readonly caret: { readonly line: number; readonly column: number } | null;
  readonly lenses: ReadonlyMap<number, readonly LineLens[]>;
  /** Widest line in cells, including lenses and fold pills. */
  readonly columns: number;
  /** Visible row count; fractional while a fold animates. */
  readonly rows: number;
}

const PLACEHOLDER = /\{\{\s*([\p{L}\p{N}_.$-]+)\s*\}\}/gu;

export function formatParam(value: string | number): string {
  return typeof value === "number" ? String(Number(value.toFixed(4))) : value;
}

function substituteParams(
  lines: ResolvedCodeStep["lines"],
  params: Readonly<Record<string, CodeParam>> | undefined,
  used: Map<string, PreparedParam>,
  diagnostics: CodeDiagnostic[],
): readonly DiffInputLine[] {
  if (!params) return lines;
  const occurrences = new Map<string, number>();
  return lines.map((line) => {
    const raw = line.tokens.map((token) => token.text).join("");
    if (!raw.includes("{{")) return line;
    const found = [...raw.matchAll(PLACEHOLDER)].filter((match) => {
      const known = Object.hasOwn(params, match[1]!);
      if (!known) {
        diagnostics.push({ code: "UNKNOWN_PARAM", severity: "warning", message: `no param named "${match[1]}"` });
      }
      return known;
    });
    if (found.length === 0) return line;

    const out: DiffInputToken[] = [];
    let offset = 0;
    let next = 0;
    let skipUntil = 0;
    for (const token of line.tokens) {
      const end = offset + token.text.length;
      let cursor = Math.max(offset, skipUntil);
      while (cursor < end) {
        const match = found[next];
        const at = match ? match.index : Number.POSITIVE_INFINITY;
        if (at >= end) {
          out.push({ ...token, text: token.text.slice(cursor - offset) });
          break;
        }
        if (at > cursor) out.push({ ...token, text: token.text.slice(cursor - offset, at - offset) });
        const key = match![1]!;
        const param = params[key]!;
        const occurrence = occurrences.get(key) ?? 0;
        occurrences.set(key, occurrence + 1);
        const entityId = `param:${key}:${occurrence}`;
        used.set(entityId, { key, param });
        const quoted = token.kind === "string" || token.kind === "template";
        out.push({
          text: formatParam(param.value),
          kind: quoted ? token.kind : typeof param.value === "number" ? "number" : "plain",
          entityId,
          ...(param.color !== undefined ? { color: param.color } : {}),
        });
        skipUntil = at + match![0].length;
        cursor = skipUntil;
        next++;
      }
      offset = end;
    }
    return { tokens: out };
  });
}

function prepareFolds(
  folds: readonly CodeFold[],
  lines: readonly SegmentedLine[],
  diagnostics: CodeDiagnostic[],
): PreparedFold[] {
  const out: PreparedFold[] = [];
  let lastEnd = 0;
  for (const fold of [...folds].sort((a, b) => a.startLine - b.startLine || b.endLine - a.endLine)) {
    const start = Math.max(1, Math.floor(fold.startLine));
    const end = Math.min(lines.length, Math.floor(fold.endLine));
    if (!(end >= start)) {
      diagnostics.push({ code: "FOLD_OUT_OF_RANGE", severity: "warning", message: `fold "${fold.id}" covers no lines` });
      continue;
    }
    if (start <= lastEnd) {
      diagnostics.push({ code: "FOLD_OVERLAP", severity: "warning", message: `fold "${fold.id}" overlaps an earlier fold` });
      continue;
    }
    lastEnd = end;
    const count = end - start + 1;
    const indents = lines
      .slice(start - 1, end)
      .flatMap((line) => (line.segments[0] ? [line.segments[0].column] : []));
    out.push({
      fold,
      start,
      end,
      open: Math.min(1, Math.max(0, fold.open ?? 0)),
      label: `⋯ ${fold.label ?? `${count} ${count === 1 ? "line" : "lines"}`}`,
      indent: indents.length > 0 ? Math.min(...indents) : 0,
    });
  }
  return out;
}

export function formatValue(value: unknown): string {
  let text: string;
  if (typeof value === "string") text = JSON.stringify(value);
  else if (typeof value === "number") text = String(Number.isInteger(value) ? value : Number(value.toPrecision(6)));
  else if (typeof value === "bigint") text = `${value}n`;
  else if (typeof value === "function") text = "ƒ";
  else {
    try {
      text = JSON.stringify(value) ?? String(value);
    } catch {
      text = "[unserializable]";
    }
  }
  return text.length > 48 ? `${text.slice(0, 47)}…` : text;
}

const RESULT_KEYS = new Set(["=>", "result", "return"]);

/** Where each value lens goes: the executing line, else each name's first use. */
function placeValues(step: ResolvedCodeStep<unknown>, lines: readonly SegmentedLine[]): Map<number, string> {
  const out = new Map<number, string>();
  const entries = Object.entries(step.values ?? {});
  if (entries.length === 0) return out;
  const render = (group: [string, unknown][]) =>
    group.length === 1 && RESULT_KEYS.has(group[0]![0])
      ? `// => ${formatValue(group[0]![1])}`
      : `// => ${group.map(([name, value]) => `${name} = ${formatValue(value)}`).join(", ")}`;
  if (step.activeLine !== undefined) {
    out.set(step.activeLine, render(entries));
    return out;
  }
  const grouped = new Map<number, [string, unknown][]>();
  for (const entry of entries) {
    const line =
      lines.find((candidate) => candidate.segments.some((segment) => segment.text === entry[0]))?.line ?? lines.length;
    grouped.set(line, [...(grouped.get(line) ?? []), entry]);
  }
  for (const [line, group] of grouped) out.set(line, render(group));
  return out;
}

export interface PrepareOptions {
  readonly tabSize: number;
  readonly reveal: number;
  readonly deps: CodeEngineDeps;
}

export function prepareStep(
  step: ResolvedCodeStep<unknown>,
  opts: PrepareOptions,
  diagnostics: CodeDiagnostic[],
): PreparedStep {
  const { deps } = opts;
  const params = new Map<string, PreparedParam>();
  const lines = segmentLines(substituteParams(step.lines, step.params, params, diagnostics), {
    tabSize: opts.tabSize,
    entities: step.entities,
    deps,
  });
  indexEntities(lines);

  const folds = prepareFolds(step.folds, lines, diagnostics);
  const visibility: LineVisibility[] = lines.map(() => ({ factor: 1 }));
  let rows = lines.length;
  for (const { fold, start, end, open } of folds) {
    const count = end - start + 1;
    // Lines unfold one after another so at most one row is partially open.
    for (let k = 0; k < count; k++) {
      visibility[start - 1 + k] = { factor: Math.min(1, Math.max(0, open * count - k)), foldId: fold.id };
    }
    rows += open * count - count + (1 - open);
  }

  const revealed = lines.map(() => Number.POSITIVE_INFINITY);
  let caret: PreparedStep["caret"] = null;
  if (opts.reveal < 1) {
    const shown = lines.map((_, i) => i).filter((i) => visibility[i]!.factor > 0);
    const lengths = shown.map((i) => Array.from(lines[i]!.text).length);
    const total = lengths.reduce((sum, length) => sum + length + 1, -1);
    let budget = Math.floor(Math.max(0, opts.reveal) * Math.max(0, total) + 1e-9);
    shown.forEach((i, order) => {
      const length = lengths[order]!;
      if (caret) revealed[i] = -1;
      else if (budget <= length) {
        revealed[i] = budget;
        const visible = Array.from(lines[i]!.text).slice(0, budget).join("");
        caret = { line: i + 1, column: deps.stringCellWidth(visible) };
      } else budget -= length + 1;
    });
  }

  const lenses = new Map<number, LineLens[]>();
  let columns = 1;
  const ends = lines.map((line) => deps.stringCellWidth(line.text));
  const addLens = (line: number, lens: Omit<LineLens, "column">) => {
    if (line < 1 || line > lines.length) return;
    const column = ends[line - 1]! + 2;
    ends[line - 1] = column + deps.stringCellWidth(lens.text);
    lenses.set(line, [...(lenses.get(line) ?? []), { ...lens, column }]);
  };
  for (const [line, text] of placeValues(step, lines)) addLens(line, { key: "values", text, source: "values" });
  step.annotations.forEach((annotation, index) => {
    if (annotation.kind !== "inline" || !annotation.text) return;
    addLens(annotation.line, {
      key: `inline-${annotation.id ?? index}`,
      text: annotation.text,
      source: "inline",
      ...(annotation.color !== undefined ? { color: annotation.color } : {}),
    });
  });
  ends.forEach((end, i) => {
    if (visibility[i]!.factor > 0) columns = Math.max(columns, end);
  });
  for (const fold of folds) {
    if (fold.open < 1) columns = Math.max(columns, fold.indent + deps.stringCellWidth(fold.label) + 1);
  }

  return { step, lines, params, folds, visibility, revealed, caret, lenses, columns, rows };
}
