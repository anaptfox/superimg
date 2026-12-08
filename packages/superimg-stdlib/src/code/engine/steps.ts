//! The dual-addressable `CodeTimeline`: clock seconds and continuous step.
//! `fromDiff` and `fromMarkdown` are front ends onto the same builder.

import { springCurve } from "../../spring.js";
import type {
  CodeAnnotation,
  CodeDiffLine,
  CodeFold,
  CodeFrame,
  CodeResolveResult,
  CodeStepInput,
  CodeTimeline,
  CodeTimelineOptions,
  DurationInput,
  HighlightedCode,
  LangName,
  LineSpec,
  ParsedDirectives,
  ResolvedCodeStep,
  ThemeInput,
} from "../types.js";
import { CodeLayoutError, resolveEngineDeps, type CodeEngineDeps } from "./deps.js";
import { parseUnifiedDiff } from "./diff.js";

const MICROS = 1_000_000;
const DEFAULT_THEME: ThemeInput = "tokyo-night";

export function parseDurationSeconds(input?: DurationInput, fallback = 0, fps = 30): number {
  if (input === undefined) return fallback;
  let seconds = Number.NaN;
  if (typeof input === "number") seconds = input;
  else {
    const match = /^\s*(\d+(?:\.\d+)?|\.\d+)\s*(ms|s|f)?\s*$/.exec(input);
    if (match) {
      const value = Number(match[1]);
      seconds = match[2] === "ms" ? value / 1000 : match[2] === "f" ? value / fps : value;
    }
  }
  if (!Number.isFinite(seconds) || seconds < 0) {
    throw new CodeLayoutError("INVALID_DURATION", `expected seconds, "1.5s", "400ms" or "30f", got ${JSON.stringify(input)}`);
  }
  return seconds;
}

const micros = (input: DurationInput | undefined, fallbackSeconds: number): number =>
  Math.round(parseDurationSeconds(input, fallbackSeconds) * MICROS);

const formatSeconds = (value: number): `${number}s` => `${value / MICROS}s`;

/** Critically damped, rescaled so the curve lands on exactly 1 with no end jump. */
const SPRING_END = springCurve(1 - 1e-9, "snappy");
function springEase(progress: number): number {
  if (progress <= 0) return 0;
  if (progress >= 1) return 1;
  return Math.min(1, Math.max(0, springCurve(progress, "snappy") / SPRING_END));
}

/** Build-time facts a front end already knows about a step. */
interface StepSeed<TState> {
  readonly input: CodeStepInput<TState>;
  readonly diffLines?: readonly CodeDiffLine[];
  /** The code is literal source text; do not interpret `!` directives. */
  readonly literal?: boolean;
}

interface SourceState {
  readonly code: string | HighlightedCode;
  readonly lang: LangName;
  readonly diffLines: readonly CodeDiffLine[] | undefined;
  readonly literal: boolean;
  /** Author folds describe the code, so they travel with it. */
  readonly folds: readonly CodeFold[];
}

function plainDirectives(code: string): ParsedDirectives {
  return { code, focusLines: [], annotations: [], diffLines: [], folds: [], anchors: [], concepts: [], entities: {} };
}

export function mergeFolds(
  base: readonly CodeFold[],
  overrides: readonly CodeFold[] = [],
): CodeFold[] {
  const byId = new Map<string, CodeFold>();
  for (const fold of [...base, ...overrides]) byId.set(fold.id, fold);
  return [...byId.values()].map((fold) => ({
    ...fold,
    open: typeof fold.open === "number" && Number.isFinite(fold.open) ? Math.min(1, Math.max(0, fold.open)) : 0,
  }));
}

/** Lines present on one side only, counted as a multiset. */
function changedLineCount(before: string, after: string): number {
  const counts = new Map<string, number>();
  for (const line of before.split("\n")) counts.set(line, (counts.get(line) ?? 0) + 1);
  let added = 0;
  for (const line of after.split("\n")) {
    const left = counts.get(line) ?? 0;
    if (left > 0) counts.set(line, left - 1);
    else added++;
  }
  let removed = 0;
  for (const left of counts.values()) removed += left;
  return Math.max(added, removed);
}

function buildTimeline<TState>(
  seeds: readonly StepSeed<TState>[],
  opts: CodeTimelineOptions,
  deps: CodeEngineDeps,
): CodeTimeline<TState> {
  if (seeds.length === 0) throw new CodeLayoutError("EMPTY_TIMELINE", "a code timeline needs at least one step");

  const explicitIds = new Set<string>();
  for (const { input } of seeds) {
    if (input.id === undefined) continue;
    if (explicitIds.has(input.id)) throw new CodeLayoutError("DUPLICATE_STEP_ID", `step id "${input.id}" is used twice`);
    explicitIds.add(input.id);
  }

  const steps: ResolvedCodeStep<TState>[] = [];
  const timings: { start: number; transition: number; hold: number }[] = [];
  const usedIds = new Set(explicitIds);
  let source: SourceState | undefined;
  let title: string | undefined;
  let params: CodeStepInput["params"];
  let palette: CodeStepInput["palette"];
  let clock = 0;

  seeds.forEach(({ input, diffLines, literal }, index) => {
    const highlighted = typeof input.code === "object" ? input.code : undefined;
    if (input.code !== undefined) {
      source = {
        code: input.code,
        lang: input.lang ?? highlighted?.lang ?? source?.lang ?? opts.lang ?? "ts",
        diffLines,
        literal: literal === true,
        folds: input.folds ?? [],
      };
    } else if (source) {
      source = {
        ...source,
        lang: input.lang ?? source.lang,
        diffLines: diffLines ?? source.diffLines,
        folds: mergeFolds(source.folds, input.folds),
      };
    } else {
      throw new CodeLayoutError("MISSING_CODE", "the first step must provide code");
    }
    const { lang } = source;

    let directives: ParsedDirectives;
    let lines: ResolvedCodeStep["lines"];
    let sourceAnnotations: readonly CodeAnnotation[] = [];
    if (typeof source.code === "string") {
      const normalized = source.code.replace(/\r\n?/g, "\n");
      directives = source.literal ? plainDirectives(normalized) : deps.parseDirectives(normalized, lang);
      lines = deps.tokenizeCode(directives.code, lang);
    } else {
      lines = source.code.lines;
      const code = lines.map((line) => line.tokens.map((token) => token.text).join("")).join("\n");
      directives = { ...plainDirectives(code), ...source.code.directives };
      sourceAnnotations = source.code.annotations ?? [];
    }

    const folds = mergeFolds(directives.folds, source.folds);
    for (const [ids, open] of [[input.fold, 0], [input.unfold, 1]] as const) {
      for (const id of ids ?? []) {
        const at = folds.findIndex((fold) => fold.id === id);
        if (at < 0) {
          throw new CodeLayoutError(
            "UNKNOWN_FOLD_ID",
            `step ${index + 1} references fold "${id}"; known folds: ${folds.map((fold) => fold.id).join(", ") || "none"}`,
          );
        }
        folds[at] = { ...folds[at]!, open };
      }
    }

    title = input.title ?? title;
    if (input.params) params = { ...params, ...input.params };
    if (input.palette) palette = { ...palette, ...input.palette };

    let id = input.id;
    if (id === undefined) {
      id = `step-${index + 1}`;
      for (let suffix = 2; usedIds.has(id); suffix++) id = `step-${index + 1}-${suffix}`;
      usedIds.add(id);
    }

    const annotations = [...directives.annotations, ...sourceAnnotations, ...(input.annotations ?? [])];
    const previous = steps[index - 1];
    const changed = previous ? changedLineCount(previous.code, directives.code) : 0;
    const autoTransition = changed === 0 ? 0.4 : Math.min(1.2, 0.6 + changed * 0.05);
    const reading = previous ? changed * 0.15 : directives.code.split("\n").length * 0.08;
    const autoHold = Math.min(4, 1.2 + reading + annotations.length * 0.6 + (input.values ? 0.3 : 0));

    const requested = input.transition === "spring" ? undefined : input.transition;
    const transition = previous ? micros(requested ?? opts.defaultTransition, autoTransition) : 0;
    const hold = micros(input.hold ?? opts.defaultHold, Math.round(autoHold * 100) / 100);
    timings.push({ start: clock, transition, hold });
    const start = clock;
    clock += transition + hold;

    steps.push(
      Object.freeze({
        id,
        index,
        code: directives.code,
        lang,
        ...(title !== undefined ? { title } : {}),
        startSeconds: start / MICROS,
        transitionSeconds: transition / MICROS,
        holdSeconds: hold / MICROS,
        endSeconds: clock / MICROS,
        focusLines: input.focus !== undefined ? deps.parseLineSpec(input.focus, lines.length) : directives.focusLines,
        ...(input.activeLine !== undefined ? { activeLine: input.activeLine } : {}),
        ...(input.values !== undefined ? { values: input.values } : {}),
        annotations,
        diffLines: source.diffLines ?? directives.diffLines,
        folds,
        anchors: directives.anchors,
        concepts: directives.concepts,
        entities: directives.entities,
        ...(params !== undefined ? { params } : {}),
        ...(palette !== undefined ? { palette } : {}),
        ...(input.state !== undefined ? { state: input.state } : {}),
        lines,
      }),
    );
  });

  const total = clock;
  const lang = steps[0]!.lang;
  const theme =
    opts.theme ??
    seeds.map(({ input }) => (typeof input.code === "object" ? input.code.theme : undefined)).find(Boolean) ??
    DEFAULT_THEME;

  const frame = (fromIndex: number, toIndex: number, progress: number): CodeFrame<TState> => {
    const from = steps[fromIndex]!;
    const to = steps[toIndex]!;
    // Discrete metadata hands over at the visual midpoint.
    const shown = progress >= 0.5 ? to : from;
    return {
      kind: "code-frame",
      from,
      to,
      progress,
      stepIndex: to.index,
      theme,
      lang: shown.lang,
      ...(shown.title !== undefined ? { title: shown.title } : {}),
      ...(shown.state !== undefined ? { state: shown.state } : {}),
      ...(shown.activeLine !== undefined ? { activeLine: shown.activeLine } : {}),
      ...(shown.values !== undefined ? { values: shown.values } : {}),
      ...(shown.params !== undefined ? { params: shown.params } : {}),
      ...(opts.tabSize !== undefined ? { tabSize: opts.tabSize } : {}),
    };
  };
  const rest = (index: number) => frame(index, index, 1);

  const sampleSeconds = (seconds: number): CodeFrame<TState> => {
    if (Number.isNaN(seconds)) throw new CodeLayoutError("INVALID_DURATION", "cannot sample at NaN seconds");
    const at = Math.round(Math.min(Math.max(seconds, 0), total / MICROS) * MICROS);
    let low = 0;
    let high = timings.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (timings[middle]!.start <= at) low = middle;
      else high = middle - 1;
    }
    const { start, transition } = timings[low]!;
    if (low > 0 && at < start + transition) return frame(low - 1, low, springEase((at - start) / transition));
    return rest(low);
  };

  const sampleStep = (step: number | string): CodeFrame<TState> => {
    if (typeof step === "string") {
      const found = steps.findIndex((candidate) => candidate.id === step);
      if (found < 0) {
        throw new CodeLayoutError(
          "UNKNOWN_STEP_ID",
          `no step "${step}"; known steps: ${steps.map((candidate) => candidate.id).join(", ")}`,
        );
      }
      return rest(found);
    }
    if (Number.isNaN(step)) throw new CodeLayoutError("UNKNOWN_STEP_ID", "step must not be NaN");
    const position = Math.min(Math.max(step, 0), steps.length - 1);
    const whole = Math.round(position);
    if (Math.abs(position - whole) < 1e-9) return rest(whole);
    // Linear on purpose: the caller owns the easing of a scrubbed step.
    const from = Math.floor(position);
    return frame(from, from + 1, position - from);
  };

  return Object.freeze({
    kind: "code-timeline" as const,
    lang,
    theme,
    steps: Object.freeze(steps),
    durationSeconds: total / MICROS,
    resolve(): CodeResolveResult {
      return {
        duration: formatSeconds(total),
        phases: Object.fromEntries(
          steps.map((step, i) => [step.id, formatSeconds(timings[i]!.transition + timings[i]!.hold)]),
        ),
        markers: steps.map((step) => ({
          id: step.id,
          at: step.startSeconds,
          ...(step.title !== undefined ? { label: step.title } : {}),
        })),
        cues: steps.map((step, i) => {
          const { start, transition, hold } = timings[i]!;
          return {
            id: step.id,
            start: step.startSeconds,
            end: step.endSeconds,
            still: (start + transition + Math.round(hold / 2)) / MICROS,
          };
        }),
      };
    },
    sample(at: number | { readonly seconds: number } | { readonly step: number | string }): CodeFrame<TState> {
      if (typeof at === "number") return sampleSeconds(at);
      return "step" in at ? sampleStep(at.step) : sampleSeconds(at.seconds);
    },
  });
}

export function createCodeSteps<TState = unknown>(
  steps: readonly CodeStepInput<TState>[],
  opts: CodeTimelineOptions = {},
  deps?: Partial<CodeEngineDeps>,
): CodeTimeline<TState> {
  return buildTimeline(steps.map((input) => ({ input })), opts, resolveEngineDeps(deps));
}

// ---------------------------------------------------------------------------
// fromDiff
// ---------------------------------------------------------------------------

export interface FromDiffOptions extends CodeTimelineOptions {
  readonly title?: string;
  readonly hold?: DurationInput;
  readonly transition?: DurationInput;
}

const EXTENSION_LANGS: Readonly<Record<string, LangName>> = {
  ts: "ts", mts: "ts", cts: "ts", tsx: "tsx", js: "js", mjs: "js", cjs: "js", jsx: "jsx",
  py: "python", rs: "rust", go: "go", swift: "swift", json: "json", html: "html", css: "css",
  sh: "bash", bash: "bash", zsh: "zsh", sql: "sql", md: "markdown", yaml: "yaml", yml: "yaml",
};

export function createCodeFromDiff(
  unifiedDiff: string,
  opts: FromDiffOptions = {},
  deps?: Partial<CodeEngineDeps>,
): CodeTimeline {
  const parsed = parseUnifiedDiff(unifiedDiff);
  const extension = parsed.filename?.split(".").pop()?.toLowerCase() ?? "";
  const lang = opts.lang ?? EXTENSION_LANGS[extension] ?? (parsed.filename ? "text" : "ts");
  const title = opts.title ?? parsed.filename;
  const timing = {
    ...(opts.hold !== undefined ? { hold: opts.hold } : {}),
    ...(opts.transition !== undefined ? { transition: opts.transition } : {}),
  };
  return buildTimeline<unknown>(
    [
      {
        input: { ...timing, id: "before", code: parsed.before, lang, ...(title !== undefined ? { title } : {}) },
        diffLines: parsed.removedLines.map((line) => ({ line, kind: "del" as const })),
        literal: true,
      },
      {
        input: { ...timing, id: "after", code: parsed.after, lang },
        diffLines: parsed.addedLines.map((line) => ({ line, kind: "add" as const })),
        literal: true,
      },
    ],
    opts,
    resolveEngineDeps(deps),
  );
}

// ---------------------------------------------------------------------------
// fromMarkdown
// ---------------------------------------------------------------------------

export type FromMarkdownOptions = CodeTimelineOptions;

const LANG_NAMES = new Set<string>(
  ("typescript ts tsx javascript js jsx python py rust rs go swift json html css bash sh shell zsh sql diff " +
    "markdown md yaml yml text plain").split(" "),
);
const FENCE_OPEN = /^( {0,3})(`{3,}|~{3,})[ \t]*(.*)$/;
const ATTRIBUTE = /([A-Za-z][\w-]*)=(?:"([^"]*)"|'([^']*)'|(\{[^}]*\}|[^\s{]+))|\{([^}]*)\}/g;

type MarkdownStep = Omit<CodeStepInput<{ prose: string }>, "state">;

function parseFenceInfo(info: string): MarkdownStep {
  const trimmed = info.trim();
  const word = /^[A-Za-z0-9+#_-]+(?![\w=-])/.exec(trimmed)?.[0];
  const attributes: Record<string, string> = {};
  for (const match of trimmed.slice(word?.length ?? 0).matchAll(ATTRIBUTE)) {
    if (match[5] !== undefined) attributes.focus = match[5];
    else attributes[match[1]!] = match[2] ?? match[3] ?? match[4]!;
  }
  const lang = (attributes.lang ?? word)?.toLowerCase();
  const list = (value: string) => value.split(",").map((part) => part.trim()).filter(Boolean);
  const focus: LineSpec | undefined = attributes.focus?.replace(/^\{|\}$/g, "");
  const active = Number(attributes.active ?? attributes.activeLine);
  const foldItems = attributes.fold !== undefined ? list(attributes.fold) : [];
  const rangeFolds: CodeFold[] = [];
  const foldIds: string[] = [];
  for (const item of foldItems) {
    const range = /^(\d+)\s*(?:\.\.|[-:])\s*(\d+)$/.exec(item);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      const startLine = Math.min(a, b);
      const endLine = Math.max(a, b);
      rangeFolds.push({ id: `fold-${startLine}-${endLine}`, startLine, endLine, open: 0 });
    } else {
      foldIds.push(item);
    }
  }
  return {
    ...(lang !== undefined ? { lang: (LANG_NAMES.has(lang) ? lang : "text") as LangName } : {}),
    ...(attributes.id !== undefined ? { id: attributes.id } : {}),
    ...(attributes.title !== undefined ? { title: attributes.title } : {}),
    ...(focus !== undefined ? { focus } : {}),
    ...(Number.isInteger(active) && active > 0 ? { activeLine: active } : {}),
    ...(attributes.hold !== undefined ? { hold: attributes.hold } : {}),
    ...(attributes.transition !== undefined ? { transition: attributes.transition } : {}),
    ...(rangeFolds.length > 0 ? { folds: rangeFolds } : {}),
    ...(foldIds.length > 0 ? { fold: foldIds } : {}),
    ...(attributes.unfold !== undefined ? { unfold: list(attributes.unfold) } : {}),
  };
}

/**
 * Plain Markdown in, one step per fenced block. Prose belongs to the next fence;
 * trailing prose belongs to the last one. An empty fence inherits the code.
 */
export function createCodeFromMarkdown(
  markdown: string,
  opts: FromMarkdownOptions = {},
  deps?: Partial<CodeEngineDeps>,
): CodeTimeline<{ prose: string }> {
  const blocks: { meta: MarkdownStep; code: string; prose: string }[] = [];
  let prose: string[] = [];
  let open: { indent: number; fence: string; meta: MarkdownStep; body: string[] } | undefined;

  const close = () => {
    if (!open) return;
    blocks.push({ meta: open.meta, code: open.body.join("\n"), prose: prose.join("\n").trim() });
    prose = [];
    open = undefined;
  };

  for (const line of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    if (open) {
      const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
      if (closing && closing[0] === open.fence[0] && closing.length >= open.fence.length) close();
      else open.body.push(line.replace(new RegExp(`^ {0,${open.indent}}`), ""));
      continue;
    }
    const fence = FENCE_OPEN.exec(line);
    if (fence && !(fence[2]![0] === "`" && fence[3]!.includes("`"))) {
      open = { indent: fence[1]!.length, fence: fence[2]!, meta: parseFenceInfo(fence[3]!), body: [] };
    } else prose.push(line);
  }
  close();

  const last = blocks[blocks.length - 1];
  if (!last) throw new CodeLayoutError("NO_CODE_BLOCKS", "markdown has no fenced code blocks");
  last.prose = [last.prose, prose.join("\n").trim()].filter(Boolean).join("\n\n");

  return buildTimeline(
    blocks.map((block) => ({
      input: {
        ...block.meta,
        ...(block.code.trim() ? { code: block.code } : {}),
        state: { prose: block.prose },
      },
    })),
    opts,
    resolveEngineDeps(deps),
  );
}
