//! `code.tape()`: a scripted live-coding session on a microsecond clock.
//!
//! Builder calls run the editor once, at build time, and record each change as
//! a state patch. Compiling freezes that log and adds a keyframe every
//! `keyframeInterval` events, so `sample(t)` is a binary search plus a bounded
//! replay: it never re-runs the editor, and scrubbing in any order is identical.
//!
//! The buffer is literal editor text: `!` directive comments typed into it stay
//! visible. Use `trace()` or `morph()` options for focus and annotations; they
//! stay until replaced (`[]`, `{}` or `activeLine: 0` clears one). `morph()`
//! replaces all line-anchored overlays, since its lines are new.

import Alea from "../../alea.js";
import { resolveEngineDeps, CodeLayoutError, type CodeEngineDeps } from "../engine/deps.js";
import { createCodeSteps, mergeFolds, parseDurationSeconds } from "../engine/steps.js";
import type {
  CodeAnnotation,
  CodeAudioClip,
  CodeCompletionMenu,
  CodeFold,
  CodeFrame,
  CodeKeycapEvent,
  CodeResolveResult,
  CodeSelectionRange,
  CodeTapeBuilder,
  CodeTapeOptions,
  DurationInput,
  KeystrokeAudioOptions,
  KeystrokeSoundEvent,
  KeystrokeSoundKind,
  LangName,
  LexLine,
  LineSpec,
  ResolvedCodeStep,
  TapeResolveOptions,
  ThemeInput,
  VimMode,
} from "../types.js";
import { createVimMachine, tokenizeVimKeys, vimKeyToken, type VimKeyToken, type VimPosition } from "./vim.js";

export type CodeTapeAudioBaker = (
  events: readonly KeystrokeSoundEvent[],
  totalSeconds: number,
  opts?: KeystrokeAudioOptions,
) => CodeAudioClip;

const MICROS = 1_000_000;
const DEFAULT_WPM = 95;
const DEFAULT_KEYFRAME_INTERVAL = 32;
const MAX_TYPO_RATE = 0.15;
const DEFAULT_MORPH_SECONDS = 0.9;
const HUD_WINDOW_US = 2_200_000;
const HUD_MAX_KEYS = 8;
const BLINK_HZ = 2;
const IDLE_BLINK_DELAY_US = 500_000;
const MENU_OPEN_US = 120_000;
const MENU_STEP_US = 180_000;
const MENU_SETTLE_US = 300_000;
const TOKEN_CACHE_LIMIT = 256;

// ---------------------------------------------------------------------------
// State & event log
// ---------------------------------------------------------------------------

/** Everything needed to build one `ResolvedCodeStep`. */
interface DocState {
  readonly lines: readonly string[];
  readonly title: string | undefined;
  readonly focus: LineSpec | undefined;
  readonly activeLine: number | undefined;
  readonly values: Readonly<Record<string, unknown>> | undefined;
  readonly annotations: readonly CodeAnnotation[];
  readonly folds: readonly CodeFold[];
  readonly palette: Readonly<Record<string, string>> | undefined;
}

type Overlays = Omit<DocState, "lines">;

interface Morph {
  readonly startUs: number;
  readonly durationUs: number;
  readonly from: DocState;
}

/** Cursor, selection and menu columns are code point indices until sampled. */
interface TapeState extends DocState {
  readonly cursor: VimPosition;
  readonly mode: VimMode;
  readonly vimActive: boolean;
  readonly commandBar: string;
  readonly selection: CodeSelectionRange | undefined;
  readonly menu: CodeCompletionMenu | undefined;
  readonly morph: Morph | undefined;
  /** Time of the latest input, which holds the caret solid. */
  readonly activityUs: number;
}

interface LineSplice {
  readonly at: number;
  readonly remove: number;
  readonly insert: readonly string[];
}

interface TapeEvent {
  readonly atUs: number;
  readonly splice?: LineSplice;
  readonly patch: Partial<Omit<TapeState, "lines">>;
}

type StepKind = "type" | "backspace" | "vim" | "autocomplete" | "morph" | "trace" | "hold";

interface StepRecord {
  readonly id: string;
  readonly startUs: number;
  readonly endUs: number;
  readonly transitionUs: number;
  /** Index of the last event this step produced; -1 means the initial state. */
  readonly lastEvent: number;
}

interface HudEntry {
  readonly atUs: number;
  readonly label: string;
  readonly highlight: boolean;
  /** Index of this command's first key, for jumping over earlier prefixes. */
  readonly groupStart: number;
}

function diffLines(before: readonly string[], after: readonly string[]): LineSplice | undefined {
  if (before === after) return undefined;
  const shortest = Math.min(before.length, after.length);
  let head = 0;
  while (head < shortest && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < shortest - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  if (head + tail === before.length && before.length === after.length) return undefined;
  return Object.freeze({
    at: head,
    remove: before.length - head - tail,
    insert: Object.freeze(after.slice(head, after.length - tail)),
  });
}

function applyEvent(state: TapeState, event: TapeEvent): TapeState {
  let { lines } = state;
  if (event.splice) {
    const next = [...lines];
    next.splice(event.splice.at, event.splice.remove, ...event.splice.insert);
    lines = next;
  }
  return { ...state, ...event.patch, lines };
}

/** Index of the last item whose time is `<= atUs`, or -1. */
function lastAtOrBefore<T>(items: readonly T[], atUs: number, time: (item: T) => number): number {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (time(items[middle]!) <= atUs) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

const sameRecord = (a: object | undefined, b: object | undefined): boolean => {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => (a as Record<string, unknown>)[key] === (b as Record<string, unknown>)[key])
  );
};

// ---------------------------------------------------------------------------
// Morph easing
// ---------------------------------------------------------------------------

let easingTimeline: ReturnType<typeof createCodeSteps> | undefined;

/** The timeline's own spring, read through a one-second two-step timeline. */
function morphEase(progress: number): number {
  if (progress <= 0) return 0;
  if (progress >= 1) return 1;
  easingTimeline ??= createCodeSteps([
    { code: "", hold: 0 },
    { code: " ", transition: 1, hold: 0 },
  ]);
  return easingTimeline.sample(progress).progress;
}

// ---------------------------------------------------------------------------
// Typing cadence
// ---------------------------------------------------------------------------

const COMMON_BIGRAMS = new Set(
  ("th he in er an re on at en nd ti es or te of ed is it al ar st to nt ng se ha as ou io le ve co me de hi ri ro " +
    "ic ne ea ra ce li ch ll be ma si om ur").split(" "),
);
const HOME_ROW = new Set("asdfghjkl");

const QWERTY_NEIGHBORS: Readonly<Record<string, string>> = {
  a: "qsz", b: "vgn", c: "xdv", d: "sefc", e: "wrd", f: "drgv", g: "fthb", h: "gyjn", i: "uok", j: "hukm",
  k: "jil", l: "kop", m: "njk", n: "bhm", o: "ipl", p: "ol", q: "wa", r: "etf", s: "adwx", t: "ryg",
  u: "yij", v: "cfb", w: "qes", x: "zsc", y: "tuh", z: "asx",
};

function cadenceFactor(previous: string, char: string): number {
  let factor: number;
  if (char === "\n") factor = 1.9;
  else if (char === " ") factor = 1.05;
  else if (COMMON_BIGRAMS.has((previous + char).toLowerCase())) factor = 0.68;
  else if (HOME_ROW.has(char)) factor = 0.82;
  else if (/[()[\]{}<>"'`]/.test(char)) factor = 1.45;
  else if (/[.,;:!?]/.test(char)) factor = 1.35;
  else if (/[^\p{L}\p{N}\s]/u.test(char)) factor = 1.25;
  else if (/\p{Lu}/u.test(char)) factor = 1.2;
  else factor = 1;
  // A beat to think at the start of a line or after a clause.
  if (previous === "\n") factor *= 1.35;
  else if (previous === ";" || previous === ",") factor *= 1.15;
  return factor;
}

const SOUND_BY_CHAR: Readonly<Record<string, KeystrokeSoundKind>> = { " ": "space", "\n": "enter" };

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------

interface Compiled<TState> {
  readonly events: readonly TapeEvent[];
  /** `keyframes[k]` is the state after the first `k * interval` events. */
  readonly keyframes: readonly TapeState[];
  readonly records: readonly StepRecord[];
  readonly hud: readonly HudEntry[];
  readonly sounds: readonly KeystrokeSoundEvent[];
  steps?: readonly ResolvedCodeStep<TState>[];
}

export function createCodeTape<TState = unknown>(
  initial = "",
  opts: CodeTapeOptions = {},
  deps?: Partial<CodeEngineDeps>,
  audioBaker?: CodeTapeAudioBaker,
): CodeTapeBuilder<TState> {
  const engine = resolveEngineDeps(deps);
  const lang: LangName = opts.lang ?? "ts";
  const theme: ThemeInput = opts.theme ?? "tokyo-night";
  const tabSize = opts.tabSize ?? 2;
  const defaultWpm = opts.wpm ?? DEFAULT_WPM;
  const interval = Math.max(1, Math.floor(opts.keyframeInterval ?? DEFAULT_KEYFRAME_INTERVAL));
  if (!Number.isSafeInteger(interval)) throw new RangeError("keyframeInterval must be a safe integer");
  if (opts.cursor && (!Number.isFinite(opts.cursor.line) || !Number.isFinite(opts.cursor.col))) {
    throw new RangeError("cursor requires finite line and column coordinates");
  }
  const rand = Alea(opts.seed ?? "superimg-code-tape");
  const text = initial.replace(/\r\n?/g, "\n");
  const textLines = text.split("\n");

  const machine = createVimMachine({
    text,
    mode: opts.vim ? "NORMAL" : "INSERT",
    cursor:
      opts.cursor ??
      (opts.vim ? { line: 1, col: 0 } : { line: textLines.length, col: Array.from(textLines[textLines.length - 1]!).length }),
    tabSize,
    ...(opts.title !== undefined ? { title: opts.title } : {}),
  });

  let overlays: Overlays = {
    title: opts.title,
    focus: undefined,
    activeLine: undefined,
    values: undefined,
    annotations: [],
    folds: [],
    palette: undefined,
  };
  let vimActive = opts.vim === true;
  let menu: CodeCompletionMenu | undefined;
  let morph: Morph | undefined;

  const events: TapeEvent[] = [];
  const records: StepRecord[] = [];
  const hud: HudEntry[] = [];
  const sounds: KeystrokeSoundEvent[] = [];
  const markers: { id: string; atUs: number; label?: string }[] = [];
  let clock = 0;
  let hudGroupStart = 0;
  /** Label of the growing keycap; a command may span two `vim()` calls. */
  let keycap = "";
  /** A zero-duration change that no step has claimed yet. */
  let unclaimed = false;
  let cached: Compiled<TState> | undefined;

  const readState = (activityUs: number): TapeState => ({
    ...overlays,
    lines: machine.lines,
    cursor: machine.cursor,
    mode: machine.mode,
    vimActive,
    commandBar: machine.commandBar,
    selection: machine.selection,
    menu,
    morph,
    activityUs,
  });

  const origin: TapeState = Object.freeze(readState(0));
  let head = origin;

  /** Records whatever changed since the last event, stamped at the clock. */
  const commit = (input = false): void => {
    const next = readState(input ? clock : head.activityUs);
    const splice = diffLines(head.lines, next.lines);
    const patch: Record<string, unknown> = {};
    let changed = splice !== undefined;
    for (const key of Object.keys(next) as (keyof TapeState)[]) {
      if (key === "lines") continue;
      const same =
        key === "cursor" || key === "selection" ? sameRecord(head[key], next[key]) : head[key] === next[key];
      if (!same) {
        patch[key] = next[key];
        changed = true;
      }
    }
    if (!changed) return;
    events.push(Object.freeze({ atUs: clock, ...(splice ? { splice } : {}), patch: Object.freeze(patch) }));
    head = next;
    cached = undefined;
  };

  const closeStep = (kind: StepKind, startUs: number, transitionUs = 0): void => {
    if (clock <= startUs) {
      unclaimed = true;
      return;
    }
    records.push(
      Object.freeze({
        id: `${kind}-${records.length + 1}`,
        startUs,
        endUs: clock,
        transitionUs,
        lastEvent: events.length - 1,
      }),
    );
    unclaimed = false;
    cached = undefined;
  };

  const micros = (input: DurationInput | undefined, fallbackSeconds: number): number =>
    Math.round(parseDurationSeconds(input, fallbackSeconds) * MICROS);

  const keystrokeUs = (wpm: number): number => {
    const safe = Number.isFinite(wpm) ? Math.max(10, wpm) : DEFAULT_WPM;
    return (60 * MICROS) / (safe * 5);
  };
  const jittered = (base: number): number => Math.max(1, Math.round(base * (0.78 + rand() * 0.44)));

  /** Logs the sound and keycap of a keystroke landing at the clock. */
  const strike = (
    sound: KeystrokeSoundKind,
    label: string,
    keycap: { label?: string; highlight?: boolean; continues?: boolean } = {},
  ): void => {
    sounds.push(Object.freeze({ timeSeconds: clock / MICROS, kind: sound, key: label }));
    if (!keycap.continues) hudGroupStart = hud.length;
    hud.push(
      Object.freeze({ atUs: clock, label: keycap.label ?? label, highlight: keycap.highlight === true, groupStart: hudGroupStart }),
    );
    cached = undefined;
  };

  // ---- Materialization -----------------------------------------------------

  const tokenCache = new Map<string, readonly LexLine[]>();
  const tokenize = (code: string): readonly LexLine[] => {
    let lines = tokenCache.get(code);
    if (!lines) {
      if (tokenCache.size >= TOKEN_CACHE_LIMIT) tokenCache.delete(tokenCache.keys().next().value!);
      lines = engine.tokenizeCode(code, lang);
      tokenCache.set(code, lines);
    }
    return lines;
  };

  const resolvedStep = (doc: DocState, record: StepRecord, index: number): ResolvedCodeStep<TState> => {
    const code = doc.lines.join("\n");
    return Object.freeze({
      id: record.id,
      index,
      code,
      lang,
      ...(doc.title !== undefined ? { title: doc.title } : {}),
      startSeconds: record.startUs / MICROS,
      transitionSeconds: record.transitionUs / MICROS,
      holdSeconds: (record.endUs - record.startUs - record.transitionUs) / MICROS,
      endSeconds: record.endUs / MICROS,
      focusLines: doc.focus !== undefined ? engine.parseLineSpec(doc.focus, doc.lines.length) : [],
      ...(doc.activeLine !== undefined ? { activeLine: doc.activeLine } : {}),
      ...(doc.values !== undefined ? { values: doc.values } : {}),
      annotations: doc.annotations,
      diffLines: [],
      folds: mergeFolds(doc.folds),
      anchors: [],
      concepts: [],
      entities: {},
      ...(doc.palette !== undefined ? { palette: doc.palette } : {}),
      lines: tokenize(code),
    });
  };

  // ---- Compile -------------------------------------------------------------

  const compile = (): Compiled<TState> => {
    if (cached) return cached;
    const frozenEvents = Object.freeze(events.slice());
    const keyframes: TapeState[] = [origin];
    let state = origin;
    for (let i = 0; i < frozenEvents.length; i++) {
      state = applyEvent(state, frozenEvents[i]!);
      if ((i + 1) % interval === 0) keyframes.push(Object.freeze(state));
    }

    const compiledRecords = records.slice();
    const last = compiledRecords[compiledRecords.length - 1];
    if (!last) {
      compiledRecords.push({ id: "hold-1", startUs: 0, endUs: clock, transitionUs: 0, lastEvent: frozenEvents.length - 1 });
    } else if (unclaimed) {
      compiledRecords[compiledRecords.length - 1] = { ...last, lastEvent: frozenEvents.length - 1 };
    }

    // The log is frozen; the container stays writable so `steps` can fill lazily.
    cached = {
      events: frozenEvents,
      keyframes: Object.freeze(keyframes),
      records: Object.freeze(compiledRecords),
      hud: Object.freeze(hud.slice()),
      sounds: Object.freeze(sounds.slice()),
    };
    return cached;
  };

  const stateAt = (compiled: Compiled<TState>, eventIndex: number): TapeState => {
    const keyframe = Math.floor((eventIndex + 1) / interval);
    let state = compiled.keyframes[keyframe]!;
    for (let i = keyframe * interval; i <= eventIndex; i++) state = applyEvent(state, compiled.events[i]!);
    return state;
  };

  const stepsOf = (compiled: Compiled<TState>): readonly ResolvedCodeStep<TState>[] =>
    (compiled.steps ??= Object.freeze(
      compiled.records.map((record, index) => resolvedStep(stateAt(compiled, record.lastEvent), record, index)),
    ));

  const visualColumn = (line: string, col: number): number =>
    engine.stringCellWidth(engine.expandTabs(Array.from(line).slice(0, col).join(""), tabSize));

  const recentKeys = (compiled: Compiled<TState>, atUs: number): CodeKeycapEvent[] => {
    const out: CodeKeycapEvent[] = [];
    for (let i = lastAtOrBefore(compiled.hud, atUs, (entry) => entry.atUs); i >= 0 && out.length < HUD_MAX_KEYS;) {
      const entry = compiled.hud[i]!;
      if (atUs - entry.atUs > HUD_WINDOW_US) break;
      out.push(Object.freeze({
        label: entry.label,
        timeSeconds: entry.atUs / MICROS,
        ...(entry.highlight ? { highlight: true } : {}),
      }));
      i = entry.groupStart - 1;
    }
    return out.reverse();
  };

  const frameFrom = (
    compiled: Compiled<TState>,
    state: TapeState,
    atUs: number,
    from: ResolvedCodeStep<TState>,
    to: ResolvedCodeStep<TState>,
    progress: number,
    morphing: boolean,
  ): CodeFrame<TState> => {
    // Discrete metadata hands over at the visual midpoint, as in `code.steps()`.
    const shown = progress >= 0.5 ? to : from;
    const lineText = (n: number) => state.lines[n - 1] ?? "";
    const idle = atUs - state.activityUs;
    const blinkOn =
      idle < IDLE_BLINK_DELAY_US || Math.floor(((idle - IDLE_BLINK_DELAY_US) / MICROS) * BLINK_HZ) % 2 === 0;
    const { selection, menu: popup } = state;
    const keys = recentKeys(compiled, atUs);

    return Object.freeze({
      kind: "code-frame" as const,
      from,
      to,
      progress,
      stepIndex: to.index,
      theme,
      lang,
      tabSize,
      timeSeconds: atUs / MICROS,
      ...(shown.title !== undefined ? { title: shown.title } : {}),
      ...(shown.activeLine !== undefined ? { activeLine: shown.activeLine } : {}),
      ...(shown.values !== undefined ? { values: shown.values } : {}),
      cursor: Object.freeze({
        line: state.cursor.line,
        col: visualColumn(lineText(state.cursor.line), state.cursor.col),
        style: state.mode === "INSERT" ? ("bar" as const) : ("block" as const),
        // The caret leaves the buffer for the command line and during a morph.
        visible: !morphing && state.mode !== "COMMAND" && blinkOn,
        ...(state.vimActive ? { mode: state.mode } : {}),
      }),
      ...(state.vimActive ? { vimMode: state.mode } : {}),
      ...(state.commandBar !== "" ? { commandBar: state.commandBar } : {}),
      ...(selection
        ? {
            selection: Object.freeze({
              ...selection,
              startCol: visualColumn(lineText(selection.startLine), selection.startCol),
              endCol: visualColumn(lineText(selection.endLine), selection.endCol),
            }),
          }
        : {}),
      ...(popup
        ? { completionMenu: Object.freeze({ ...popup, col: visualColumn(lineText(popup.line), popup.col) }) }
        : {}),
      ...(keys.length > 0 ? { hudKeys: Object.freeze(keys) } : {}),
    });
  };

  const sampleSeconds = (seconds: number): CodeFrame<TState> => {
    if (Number.isNaN(seconds)) throw new CodeLayoutError("INVALID_DURATION", "cannot sample at NaN seconds");
    const compiled = compile();
    const atUs = Math.round(Math.min(Math.max(seconds, 0), clock / MICROS) * MICROS);
    const state = stateAt(compiled, lastAtOrBefore(compiled.events, atUs, (event) => event.atUs));
    const index = Math.max(0, lastAtOrBefore(compiled.records, atUs, (record) => record.startUs));
    const live = resolvedStep(state, compiled.records[index]!, index);
    const active = state.morph;
    if (active && atUs < active.startUs + active.durationUs) {
      const previous = Math.max(0, index - 1);
      const from = resolvedStep(active.from, compiled.records[previous]!, previous);
      const progress = morphEase((atUs - active.startUs) / active.durationUs);
      return frameFrom(compiled, state, atUs, from, live, progress, true);
    }
    return frameFrom(compiled, state, atUs, live, live, 1, false);
  };

  const sampleStep = (target: number | string): CodeFrame<TState> => {
    const compiled = compile();
    const steps = stepsOf(compiled);
    const rest = (index: number) => {
      const record = compiled.records[index]!;
      const step = steps[index]!;
      return frameFrom(compiled, stateAt(compiled, record.lastEvent), record.endUs, step, step, 1, false);
    };
    if (typeof target === "string") {
      const found = steps.findIndex((step) => step.id === target);
      if (found < 0) {
        throw new CodeLayoutError(
          "UNKNOWN_STEP_ID",
          `no step "${target}"; known steps: ${steps.map((step) => step.id).join(", ")}`,
        );
      }
      return rest(found);
    }
    if (Number.isNaN(target)) throw new CodeLayoutError("UNKNOWN_STEP_ID", "step must not be NaN");
    const position = Math.min(Math.max(target, 0), steps.length - 1);
    const whole = Math.round(position);
    if (Math.abs(position - whole) < 1e-9) return rest(whole);
    const low = Math.floor(position);
    const progress = position - low;
    const shown = compiled.records[progress >= 0.5 ? low + 1 : low]!;
    return frameFrom(
      compiled,
      stateAt(compiled, shown.lastEvent),
      shown.endUs,
      steps[low]!,
      steps[low + 1]!,
      progress,
      true,
    );
  };

  // ---- Operations ----------------------------------------------------------

  const typeChar = (char: string): void => {
    if (char === "\n" && machine.mode === "COMMAND") machine.press("<CR>");
    else machine.insert(char);
  };

  const erase = (): void => {
    machine.backspace();
    strike("backspace", "Backspace");
    commit(true);
  };

  const enableVim = (): void => {
    if (vimActive) return;
    vimActive = true;
    machine.setMode("NORMAL");
    commit();
  };

  const hold = (duration: DurationInput): void => {
    const us = micros(duration, 0);
    if (us === 0) return;
    const startUs = clock;
    clock += us;
    cached = undefined;
    const last = records[records.length - 1];
    if (last && !unclaimed) records[records.length - 1] = Object.freeze({ ...last, endUs: clock });
    else closeStep("hold", startUs);
  };

  const builder: CodeTapeBuilder<TState> = {
    kind: "code-timeline",
    lang,
    theme,
    get steps() {
      return stepsOf(compile());
    },
    get durationSeconds() {
      return clock / MICROS;
    },
    get soundEvents() {
      return compile().sounds;
    },

    type(input, typeOpts = {}) {
      const startUs = clock;
      const base = keystrokeUs(typeOpts.wpm ?? defaultWpm);
      const typoRate = Math.min(MAX_TYPO_RATE, Math.max(0, typeOpts.typoRate || 0));
      let previous = "";
      for (const char of input.replace(/\r\n?/g, "\n")) {
        const neighbors = QWERTY_NEIGHBORS[char.toLowerCase()];
        if (typoRate > 0 && neighbors && machine.mode !== "COMMAND" && rand() < typoRate) {
          const near = neighbors[Math.floor(rand() * neighbors.length)]!;
          const wrong = char === char.toLowerCase() ? near : near.toUpperCase();
          clock += jittered(base * cadenceFactor(previous, wrong));
          typeChar(wrong);
          strike("key", wrong);
          commit(true);
          // Notice the slip, then take it back.
          clock += jittered(base * 2.4);
          erase();
          clock += jittered(base * 0.7);
        }
        clock += jittered(base * cadenceFactor(previous, char));
        typeChar(char);
        strike(SOUND_BY_CHAR[char] ?? "key", vimKeyToken(char).label);
        commit(true);
        previous = char;
      }
      closeStep("type", startUs);
      return builder;
    },

    backspace(count = 1, backspaceOpts = {}) {
      if (!Number.isSafeInteger(Math.floor(count))) throw new RangeError("backspace count must be a safe integer");
      const startUs = clock;
      const base = keystrokeUs(backspaceOpts.wpm ?? defaultWpm);
      for (let i = 0; i < Math.max(0, Math.floor(count)); i++) {
        clock += jittered(base * (i === 0 ? 1.4 : 0.7));
        erase();
      }
      closeStep("backspace", startUs);
      return builder;
    },

    pause(duration) {
      hold(duration);
      return builder;
    },
    wait(duration) {
      hold(duration);
      return builder;
    },
    hold(duration) {
      hold(duration);
      return builder;
    },

    moveTo(line, col) {
      if (!Number.isFinite(line) || (col !== undefined && !Number.isFinite(col))) {
        throw new RangeError("moveTo() requires finite line and column coordinates");
      }
      machine.moveTo(line, col);
      commit(true);
      unclaimed = true;
      return builder;
    },

    vim(keys, vimOpts = {}) {
      const tokens: readonly VimKeyToken[] = tokenizeVimKeys(keys);
      const fixed = vimOpts.keyDelay !== undefined ? micros(vimOpts.keyDelay, 0) : undefined;
      const base = keystrokeUs(vimOpts.wpm ?? defaultWpm);
      enableVim();
      const startUs = clock;
      let previous = "";
      for (const token of tokens) {
        const char = token.key === "<CR>" ? "\n" : token.key;
        // Commands are typed more deliberately than prose, so viewers can read them.
        clock += fixed ?? jittered(base * (machine.mode === "INSERT" ? cadenceFactor(previous, char) : 1.6));
        const result = machine.press(token);
        const continues = result.continues && token.key !== "<Esc>" && token.key !== "<BS>";
        keycap = continues ? keycap + (token.key === " " ? " " : token.label) : token.label;
        strike(result.sound, token.label, {
          label: keycap,
          continues,
          highlight: result.command && (keycap.length > 1 || token.key === "<Esc>" || token.key === "<CR>"),
        });
        commit(true);
        previous = char;
      }
      closeStep("vim", startUs);
      return builder;
    },

    autocomplete(items, menuOpts = {}) {
      if (items.length === 0) throw new RangeError("autocomplete() needs at least one completion item");
      if (!Number.isFinite(menuOpts.pick ?? 0) || !Number.isFinite(menuOpts.replaceChars ?? 0)) {
        throw new RangeError("autocomplete() requires finite pick and replaceChars values");
      }
      const holdUs = micros(menuOpts.hold, 0.65);
      const pick = Math.min(items.length - 1, Math.max(0, Math.floor(menuOpts.pick ?? 0)));
      const startUs = clock;
      machine.setMode("INSERT");
      commit();

      clock += MENU_OPEN_US;
      menu = Object.freeze({
        items: Object.freeze(items.map((item) => Object.freeze({ ...item }))),
        selectedIndex: 0,
        line: machine.cursor.line,
        col: machine.cursor.col,
      });
      commit(true);
      clock += holdUs;
      for (let i = 1; i <= pick; i++) {
        menu = Object.freeze({ ...menu, selectedIndex: i });
        strike("key", "↓");
        commit(true);
        clock += i < pick ? MENU_STEP_US : MENU_SETTLE_US;
      }

      const chosen = items[pick]!;
      machine.replaceBefore(menuOpts.replaceChars ?? 0, chosen.insertText ?? chosen.label);
      menu = undefined;
      strike("autocomplete", "Tab", { highlight: true });
      commit(true);
      closeStep("autocomplete", startUs);
      return builder;
    },

    morph(targetCode, morphOpts = {}) {
      const durationUs = micros(
        morphOpts.transition === "spring" ? undefined : morphOpts.transition,
        DEFAULT_MORPH_SECONDS,
      );
      const holdUs = micros(morphOpts.hold, 0);
      const startUs = clock;
      const from: DocState = Object.freeze({ ...overlays, lines: machine.lines });
      const palette = morphOpts.palette ?? overlays.palette;

      machine.replaceAll(targetCode);
      const title = morphOpts.title ?? overlays.title;
      if (title !== undefined) machine.setTitle(title);
      overlays = {
        title,
        focus: morphOpts.focus,
        activeLine: morphOpts.activeLine || undefined,
        values: morphOpts.values,
        annotations: morphOpts.annotations ?? [],
        folds: [],
        palette,
      };
      menu = undefined;
      morph = durationUs > 0 ? Object.freeze({ startUs, durationUs, from }) : undefined;
      commit(true);
      clock += durationUs + holdUs;
      cached = undefined;
      closeStep("morph", startUs, durationUs);
      return builder;
    },

    trace(traceOpts) {
      const holdUs = micros(traceOpts.hold, 0);
      const { focus, activeLine, values, annotations, folds, palette } = traceOpts;
      // Fail at the call site rather than at the first sample.
      if (focus !== undefined) engine.parseLineSpec(focus, machine.lines.length);
      overlays = {
        ...overlays,
        ...(focus !== undefined ? { focus } : {}),
        ...(activeLine !== undefined ? { activeLine: activeLine || undefined } : {}),
        ...(values !== undefined ? { values: Object.keys(values).length > 0 ? values : undefined } : {}),
        ...(annotations !== undefined ? { annotations } : {}),
        ...(folds !== undefined ? { folds } : {}),
        ...(palette !== undefined ? { palette } : {}),
      };
      const startUs = clock;
      commit();
      clock += holdUs;
      cached = undefined;
      closeStep("trace", startUs);
      return builder;
    },

    mark(id, label) {
      if (markers.some((marker) => marker.id === id)) {
        throw new CodeLayoutError("DUPLICATE_STEP_ID", `marker id "${id}" is used twice`);
      }
      markers.push({ id, atUs: clock, ...(label !== undefined ? { label } : {}) });
      return builder;
    },

    resolve(resolveOpts: TapeResolveOptions = {}): CodeResolveResult {
      const compiled = compile();
      const timed = compiled.records.filter((record) => record.endUs > record.startUs);
      const seconds = (us: number): `${number}s` => `${us / MICROS}s`;
      const audio = resolveOpts.audio;
      return {
        duration: seconds(clock),
        phases: Object.fromEntries(timed.map((record) => [record.id, seconds(record.endUs - record.startUs)])),
        markers: markers.map((marker) => ({
          id: marker.id,
          at: marker.atUs / MICROS,
          ...(marker.label !== undefined ? { label: marker.label } : {}),
        })),
        cues: timed.map((record) => {
          // Midway through whatever rest follows the step's last change.
          const settled = Math.max(
            record.startUs + record.transitionUs,
            compiled.events[record.lastEvent]?.atUs ?? record.startUs,
          );
          return {
            id: record.id,
            start: record.startUs / MICROS,
            end: record.endUs / MICROS,
            still: Math.round((Math.min(settled, record.endUs) + record.endUs) / 2) / MICROS,
          };
        }),
        ...(audio && audioBaker
          ? { audio: audioBaker(compiled.sounds, clock / MICROS, typeof audio === "object" ? audio : undefined) }
          : {}),
      };
    },

    sample(at: number | { readonly seconds: number } | { readonly step: number | string }): CodeFrame<TState> {
      if (typeof at === "number") return sampleSeconds(at);
      return "step" in at ? sampleStep(at.step) : sampleSeconds(at.seconds);
    },
  };

  return builder;
}
