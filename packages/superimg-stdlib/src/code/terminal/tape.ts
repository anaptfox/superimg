//! Deterministic scriptable terminal timelines (`terminal.tape()` & `terminal.fromCast()`).
//!
//! Compiles into a frozen microsecond-exact event schedule (and keyframe
//! checkpoints for asciinema recordings) so `sample(t)` is pure random-access
//! and bit-identical when scrubbed forward or backward.

import Alea from "../../alea.js";
import { resolveTheme } from "../themes.js";
import type {
  CodeResolveResult,
  CodeTheme,
  DurationInput,
  TerminalFrame,
  TerminalStyledSpan,
  TerminalTimeline,
  ThemeInput,
} from "../types.js";
import { createTerminalBuffer, type TerminalBufferSnapshot } from "./ansi.js";

const DEFAULT_SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;
const BLINK_HZ = 2;
const IDLE_BLINK_DELAY = 0.4;

export interface TerminalTapeOptions {
  readonly prompt?: string;
  readonly promptColor?: string;
  readonly wpm?: number;
  readonly variance?: number;
  readonly seed?: string | number;
  readonly theme?: ThemeInput;
  readonly title?: string;
}

export interface FromCastOptions {
  readonly maxIdle?: number;
  readonly title?: string;
  readonly theme?: ThemeInput;
  readonly keyframeInterval?: number;
}

export interface SpinnerSpec {
  readonly text: string;
  readonly duration?: DurationInput;
  readonly frames?: readonly string[];
  readonly doneText?: string;
  readonly hz?: number;
}

export interface ProgressSpec {
  readonly label: string;
  readonly duration?: DurationInput;
  readonly width?: number;
  readonly doneText?: string;
}

export interface RunOptions {
  readonly prompt?: string;
  readonly output?: string | readonly string[];
  readonly spinner?: string | SpinnerSpec;
  readonly progress?: ProgressSpec;
  readonly outputDelay?: DurationInput;
  readonly lineDelay?: DurationInput;
  readonly exitCode?: number;
  readonly wpm?: number;
  readonly highlight?: boolean;
}

export interface TerminalTapeBuilder extends TerminalTimeline {
  wait(duration: DurationInput): TerminalTapeBuilder;
  pause(duration: DurationInput): TerminalTapeBuilder;
  type(text: string, opts?: { wpm?: number; variance?: number; prompt?: string; highlight?: boolean; newline?: boolean }): TerminalTapeBuilder;
  run(command: string, output?: string | readonly string[] | RunOptions): TerminalTapeBuilder;
  output(text: string | readonly string[], opts?: { lineDelay?: DurationInput }): TerminalTapeBuilder;
  spinner(text: string, opts?: Omit<SpinnerSpec, "text">): TerminalTapeBuilder;
  progress(label: string, opts?: Omit<ProgressSpec, "label">): TerminalTapeBuilder;
  clear(): TerminalTapeBuilder;
  hold(duration: DurationInput): TerminalTapeBuilder;
  mark(id: string, label?: string): TerminalTapeBuilder;
}

type TapeEvent =
  | {
      readonly kind: "type";
      readonly startUs: number;
      readonly endUs: number;
      readonly prompt: string;
      readonly text: string;
      readonly charOffsetsUs: readonly number[];
      readonly newline: boolean;
      readonly highlight: boolean;
    }
  | {
      readonly kind: "output";
      readonly startUs: number;
      readonly endUs: number;
      readonly text: string;
    }
  | {
      readonly kind: "spinner";
      readonly startUs: number;
      readonly endUs: number;
      readonly text: string;
      readonly frames: readonly string[];
      readonly doneText: string;
      readonly hz: number;
    }
  | {
      readonly kind: "progress";
      readonly startUs: number;
      readonly endUs: number;
      readonly label: string;
      readonly width: number;
      readonly doneText?: string;
    }
  | {
      readonly kind: "clear";
      readonly startUs: number;
      readonly endUs: number;
    }
  | {
      readonly kind: "mark";
      readonly startUs: number;
      readonly endUs: number;
      readonly id: string;
      readonly label?: string;
    };

function parseDurationSeconds(input: DurationInput | undefined, fallback: number): number {
  if (input === undefined) return fallback;
  if (typeof input === "number") return Number.isFinite(input) ? Math.max(0, input) : fallback;
  const trimmed = input.trim();
  const match = /^(\d+(?:\.\d+)?)\s*(ms|s|f)?$/i.exec(trimmed);
  if (!match) return fallback;
  const value = Number(match[1]);
  const unit = (match[2] ?? "s").toLowerCase();
  if (unit === "ms") return value / 1000;
  if (unit === "f") return value / 30;
  return value;
}

function toMicros(seconds: number): number {
  return Math.max(0, Math.round(seconds * 1_000_000));
}

function buildCharOffsetsUs(
  text: string,
  wpm: number,
  variance: number,
  rand: () => number,
): { offsets: number[]; totalUs: number } {
  const chars = Array.from(text);
  const baseSec = 60 / (Math.max(10, wpm) * 5);
  const offsets: number[] = [];
  let accUs = 0;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    let factor = 1;
    if (ch === " ") factor += 0.25 * variance;
    else if ("-_/|&;\"'()[]{}".includes(ch)) factor += 0.45 * variance;
    const jitter = 1 + (rand() - 0.5) * 0.65 * variance;
    accUs += toMicros(baseSec * factor * Math.max(0.35, jitter));
    offsets.push(accUs);
  }
  return { offsets, totalUs: accUs };
}

/** Syntax-highlight a shell command line (binary, flags, strings, env vars, pipes). */
export function highlightShellCommand(command: string, theme: CodeTheme): TerminalStyledSpan[] {
  const spans: TerminalStyledSpan[] = [];
  const tokenRe = /("(?:\\.|[^"\\])*"|'[^']*'|`[^`]*`|\$\{[^}]+\}|\$[A-Za-z_][\w]*|\|\||&&|>>|<<|[|><;]|--?[A-Za-z0-9][\w-]*|\S+|\s+)/g;
  let expectingCommand = true;

  for (const match of command.matchAll(tokenRe)) {
    const text = match[0]!;
    if (/^\s+$/.test(text)) {
      spans.push({ text, fg: theme.foreground });
      continue;
    }
    if (text === "|" || text === "||" || text === "&&" || text === ";" || text === ">" || text === ">>" || text === "<" || text === "<<") {
      spans.push({ text, fg: theme.tokens.operator });
      expectingCommand = true;
      continue;
    }
    if (text.startsWith('"') || text.startsWith("'") || text.startsWith("`")) {
      spans.push({ text, fg: theme.tokens.string });
      expectingCommand = false;
      continue;
    }
    if (text.startsWith("$")) {
      spans.push({ text, fg: theme.tokens.variable ?? theme.tokens.property });
      expectingCommand = false;
      continue;
    }
    if (text.startsWith("-")) {
      spans.push({ text, fg: theme.tokens.keyword });
      expectingCommand = false;
      continue;
    }
    if (expectingCommand) {
      spans.push({ text, fg: theme.tokens.function, bold: true });
      expectingCommand = false;
      continue;
    }
    spans.push({ text, fg: theme.foreground });
  }
  return spans;
}

function compileTapeTimeline(
  events: readonly TapeEvent[],
  totalUs: number,
  options: { theme: ThemeInput; title?: string; promptColor?: string },
): TerminalTimeline {
  const resolvedTheme = resolveTheme(options.theme);
  const ansiPalette = resolvedTheme.ansi;
  const promptColor = options.promptColor ?? resolvedTheme.tokens.function;
  const durationSeconds = totalUs / 1_000_000;

  const sample = (at: number | { readonly seconds: number }): TerminalFrame => {
    const rawSec = typeof at === "number" ? at : at.seconds;
    const tSec = Math.max(0, Math.min(durationSeconds, Number.isFinite(rawSec) ? rawSec : 0));
    const tUs = Math.round(tSec * 1_000_000);
    const buffer = createTerminalBuffer(ansiPalette);
    let typingNow = false;
    let lastActivityUs = 0;

    for (const ev of events) {
      if (ev.startUs > tUs) break;

      if (ev.kind === "type") {
        if (ev.prompt) {
          buffer.writeStyled([{ text: ev.prompt, fg: promptColor, bold: true }]);
        }
        const elapsedUs = Math.max(0, tUs - ev.startUs);
        const chars = Array.from(ev.text);
        let visibleCount = 0;
        if (tUs >= ev.endUs) {
          visibleCount = chars.length;
        } else {
          typingNow = true;
          let lo = 0;
          let hi = ev.charOffsetsUs.length;
          while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if ((ev.charOffsetsUs[mid] ?? 0) <= elapsedUs) lo = mid + 1;
            else hi = mid;
          }
          visibleCount = lo;
        }
        const visibleText = chars.slice(0, visibleCount).join("");
        if (ev.highlight) {
          buffer.writeStyled(highlightShellCommand(visibleText, resolvedTheme));
        } else {
          buffer.write(visibleText);
        }
        if (ev.newline && tUs >= ev.endUs) {
          buffer.write("\n");
        }
        lastActivityUs = Math.min(tUs, ev.endUs);
      } else if (ev.kind === "output") {
        buffer.write(ev.text);
        lastActivityUs = Math.min(tUs, ev.endUs);
      } else if (ev.kind === "spinner") {
        const elapsedSec = Math.max(0, (tUs - ev.startUs) / 1_000_000);
        if (tUs < ev.endUs) {
          const frameIdx = Math.floor(elapsedSec * ev.hz) % ev.frames.length;
          const glyph = ev.frames[frameIdx] ?? ev.frames[0] ?? "⠋";
          buffer.writeStyled([
            { text: `${glyph} `, fg: resolvedTheme.accent, bold: true },
            { text: ev.text, fg: resolvedTheme.foreground },
          ]);
          buffer.write("\r");
          typingNow = true;
        } else {
          buffer.writeStyled([
            { text: `${ev.doneText} `, fg: resolvedTheme.tokens.diffAdd ?? resolvedTheme.tokens.string, bold: true },
            { text: `${ev.text}\n`, fg: resolvedTheme.foreground },
          ]);
        }
        lastActivityUs = Math.min(tUs, ev.endUs);
      } else if (ev.kind === "progress") {
        const spanUs = Math.max(1, ev.endUs - ev.startUs);
        const progress = Math.max(0, Math.min(1, (tUs - ev.startUs) / spanUs));
        const filled = Math.round(progress * ev.width);
        const empty = Math.max(0, ev.width - filled);
        const pct = `${Math.round(progress * 100)}`.padStart(3, " ");
        if (tUs < ev.endUs) {
          buffer.writeStyled([
            { text: `${ev.label} `, fg: resolvedTheme.foreground },
            { text: "█".repeat(filled), fg: resolvedTheme.accent },
            { text: "░".repeat(empty), fg: resolvedTheme.gutter },
            { text: ` ${pct}%`, fg: resolvedTheme.tokens.number },
          ]);
          buffer.write("\r");
          typingNow = true;
        } else if (ev.doneText !== undefined) {
          buffer.writeStyled([
            { text: `${ev.doneText}\n`, fg: resolvedTheme.tokens.diffAdd ?? resolvedTheme.tokens.string },
          ]);
        } else {
          buffer.writeStyled([
            { text: `${ev.label} `, fg: resolvedTheme.foreground },
            { text: "█".repeat(ev.width), fg: resolvedTheme.tokens.diffAdd ?? resolvedTheme.tokens.string },
            { text: " 100%\n", fg: resolvedTheme.tokens.diffAdd ?? resolvedTheme.tokens.string },
          ]);
        }
        lastActivityUs = Math.min(tUs, ev.endUs);
      } else if (ev.kind === "clear") {
        buffer.clear();
        lastActivityUs = ev.startUs;
      }
    }

    const idleSec = Math.max(0, (tUs - lastActivityUs) / 1_000_000);
    const cursorVisible = typingNow || idleSec < IDLE_BLINK_DELAY
      ? true
      : Math.floor((idleSec - IDLE_BLINK_DELAY) * BLINK_HZ) % 2 === 0;
    const cur = buffer.cursor();

    return Object.freeze({
      kind: "terminal-frame" as const,
      lines: Object.freeze(buffer.lines()),
      cursor: Object.freeze({ row: cur.row, col: cur.col, visible: cursorVisible, style: "block" as const }),
      timeSeconds: tSec,
      ...(options.title !== undefined ? { title: options.title } : {}),
      theme: options.theme,
    });
  };

  const resolve = (): CodeResolveResult => {
    const markers = events
      .filter((ev): ev is Extract<TapeEvent, { kind: "mark" }> => ev.kind === "mark")
      .map((ev) => ({
        id: ev.id,
        at: ev.startUs / 1_000_000,
        ...(ev.label !== undefined ? { label: ev.label } : {}),
      }));
    const cues = events
      .filter((ev): ev is Extract<TapeEvent, { kind: "type" }> => ev.kind === "type")
      .map((ev, index) => ({
        id: `cmd-${index + 1}`,
        start: ev.startUs / 1_000_000,
        end: ev.endUs / 1_000_000,
        still: ev.endUs / 1_000_000,
      }));
    const dur = Math.max(0.1, durationSeconds);
    return {
      duration: `${Number(dur.toFixed(6))}s`,
      phases: { session: `${Number(dur.toFixed(6))}s` },
      markers,
      cues,
    };
  };

  return Object.freeze({
    kind: "terminal-timeline" as const,
    theme: options.theme,
    ...(options.title !== undefined ? { title: options.title } : {}),
    durationSeconds,
    resolve,
    sample,
  });
}

export function createTerminalTape(opts: TerminalTapeOptions = {}): TerminalTapeBuilder {
  const defaultPrompt = opts.prompt ?? "$ ";
  const defaultWpm = opts.wpm ?? 130;
  const defaultVariance = opts.variance ?? 0.55;
  const theme: ThemeInput = opts.theme ?? "tokyo-night";
  const rand = Alea(opts.seed ?? "superimg-terminal");

  const events: TapeEvent[] = [];
  let cursorUs = 0;
  let cached: TerminalTimeline | null = null;

  const invalidate = (): void => {
    cached = null;
  };
  const compiled = (): TerminalTimeline => {
    if (!cached) {
      cached = compileTapeTimeline(events, cursorUs, {
        theme,
        ...(opts.title !== undefined ? { title: opts.title } : {}),
        ...(opts.promptColor !== undefined ? { promptColor: opts.promptColor } : {}),
      });
    }
    return cached;
  };

  const builder: TerminalTapeBuilder = {
    get kind() {
      return "terminal-timeline" as const;
    },
    get theme() {
      return theme;
    },
    ...(opts.title !== undefined ? { title: opts.title } : {}),
    get durationSeconds() {
      return cursorUs / 1_000_000;
    },
    wait(duration) {
      cursorUs += toMicros(parseDurationSeconds(duration, 0));
      invalidate();
      return builder;
    },
    pause(duration) {
      return builder.wait(duration);
    },
    type(text, typeOpts = {}) {
      const wpm = typeOpts.wpm ?? defaultWpm;
      const variance = typeOpts.variance ?? defaultVariance;
      const { offsets, totalUs } = buildCharOffsetsUs(text, wpm, variance, rand);
      const startUs = cursorUs;
      const endUs = startUs + totalUs;
      events.push({
        kind: "type",
        startUs,
        endUs,
        prompt: typeOpts.prompt ?? defaultPrompt,
        text,
        charOffsetsUs: offsets,
        newline: typeOpts.newline ?? false,
        highlight: typeOpts.highlight ?? true,
      });
      cursorUs = endUs;
      invalidate();
      return builder;
    },
    run(command, outputOrOpts) {
      const runOpts: RunOptions =
        typeof outputOrOpts === "string" || Array.isArray(outputOrOpts)
          ? { output: outputOrOpts as string | readonly string[] }
          : ((outputOrOpts as RunOptions | undefined) ?? {});
      const wpm = runOpts.wpm ?? defaultWpm;
      const { offsets, totalUs } = buildCharOffsetsUs(command, wpm, defaultVariance, rand);
      const startUs = cursorUs;
      const endUs = startUs + totalUs;
      events.push({
        kind: "type",
        startUs,
        endUs,
        prompt: runOpts.prompt ?? defaultPrompt,
        text: command,
        charOffsetsUs: offsets,
        newline: true,
        highlight: runOpts.highlight ?? true,
      });
      cursorUs = endUs + toMicros(parseDurationSeconds(runOpts.outputDelay, 0.25));

      if (runOpts.spinner) {
        const spec = typeof runOpts.spinner === "string" ? { text: runOpts.spinner } : runOpts.spinner;
        builder.spinner(spec.text, spec);
      }
      if (runOpts.progress) {
        builder.progress(runOpts.progress.label, runOpts.progress);
      }
      if (runOpts.output !== undefined) {
        builder.output(runOpts.output, {
          ...(runOpts.lineDelay !== undefined ? { lineDelay: runOpts.lineDelay } : {}),
        });
      }
      if (runOpts.exitCode !== undefined && runOpts.exitCode !== 0) {
        builder.output(`\x1b[31m✗ exited with code ${runOpts.exitCode}\x1b[0m`);
      }
      invalidate();
      return builder;
    },
    output(text, outputOpts = {}) {
      const lines = typeof text === "string" ? text.split("\n") : [...text];
      const lineDelayUs = toMicros(parseDurationSeconds(outputOpts.lineDelay, 0.06));
      for (let i = 0; i < lines.length; i++) {
        const startUs = cursorUs;
        events.push({
          kind: "output",
          startUs,
          endUs: startUs,
          text: `${lines[i]!}\n`,
        });
        if (i < lines.length - 1) cursorUs += lineDelayUs;
      }
      invalidate();
      return builder;
    },
    spinner(text, spinOpts = {}) {
      const durUs = toMicros(parseDurationSeconds(spinOpts.duration, 0.9));
      const startUs = cursorUs;
      const endUs = startUs + durUs;
      events.push({
        kind: "spinner",
        startUs,
        endUs,
        text,
        frames: spinOpts.frames ?? DEFAULT_SPINNER_FRAMES,
        doneText: spinOpts.doneText ?? "✓",
        hz: spinOpts.hz ?? 12,
      });
      cursorUs = endUs;
      invalidate();
      return builder;
    },
    progress(label, progOpts = {}) {
      const durUs = toMicros(parseDurationSeconds(progOpts.duration, 1.0));
      const startUs = cursorUs;
      const endUs = startUs + durUs;
      events.push({
        kind: "progress",
        startUs,
        endUs,
        label,
        width: Math.max(4, Math.round(progOpts.width ?? 24)),
        ...(progOpts.doneText !== undefined ? { doneText: progOpts.doneText } : {}),
      });
      cursorUs = endUs;
      invalidate();
      return builder;
    },
    clear() {
      events.push({ kind: "clear", startUs: cursorUs, endUs: cursorUs });
      invalidate();
      return builder;
    },
    hold(duration) {
      return builder.wait(duration);
    },
    mark(id, label) {
      events.push({
        kind: "mark",
        startUs: cursorUs,
        endUs: cursorUs,
        id,
        ...(label !== undefined ? { label } : {}),
      });
      invalidate();
      return builder;
    },
    resolve() {
      return compiled().resolve();
    },
    sample(at) {
      return compiled().sample(at);
    },
  };

  return builder;
}

/**
 * Parse an asciinema v2 `.cast` recording into a deterministic `TerminalTimeline`
 * with periodic keyframe checkpoints for fast $O(\log N)$ random-access scrubbing.
 */
export function parseAsciinemaCast(
  castText: string,
  opts: FromCastOptions = {},
): TerminalTimeline {
  const theme: ThemeInput = opts.theme ?? "tokyo-night";
  const resolvedTheme = resolveTheme(theme);
  const maxIdle = opts.maxIdle ?? 1.5;
  const keyframeStep = Math.max(1, Math.floor(opts.keyframeInterval ?? 64));

  const rawLines = castText.trim().split(/\r?\n/);
  let headerTitle: string | undefined;
  let version = 2;
  let startIndex = 0;
  if (rawLines[0]) {
    try {
      const parsed0 = JSON.parse(rawLines[0]) as unknown;
      if (parsed0 && typeof parsed0 === "object" && !Array.isArray(parsed0)) {
        const header = parsed0 as { title?: unknown; version?: unknown };
        if (typeof header.title === "string" && header.title.length > 0) {
          headerTitle = header.title;
        }
        if (typeof header.version === "number" && Number.isFinite(header.version)) {
          version = header.version;
        }
        startIndex = 1;
      }
    } catch {
      // ignore malformed first line; try parsing subsequent lines
      startIndex = 1;
    }
  }

  interface CastChunk {
    readonly atUs: number;
    readonly data: string;
  }
  const chunks: CastChunk[] = [];
  let prevRawTime = 0;
  let accUs = 0;

  for (let i = startIndex; i < rawLines.length; i++) {
    const line = rawLines[i]!.trim();
    if (!line) continue;
    try {
      const entry = JSON.parse(line) as [number, string, string];
      if (!Array.isArray(entry) || entry[1] !== "o" || typeof entry[2] !== "string") continue;
      if (version >= 3) {
        // asciinema v3 stores relative inter-event intervals in seconds.
        const rawDelta = Number.isFinite(entry[0]) ? Math.max(0, entry[0]) : 0;
        const delta = Math.min(rawDelta, maxIdle);
        accUs += toMicros(delta);
      } else {
        const rawTime = Number.isFinite(entry[0]) ? Math.max(0, entry[0]) : prevRawTime;
        const delta = Math.min(Math.max(0, rawTime - prevRawTime), maxIdle);
        accUs += toMicros(delta);
        prevRawTime = rawTime;
      }
      chunks.push({ atUs: accUs, data: entry[2] });
    } catch {
      // skip malformed NDJSON line
    }
  }

  // Precompute periodic keyframe snapshots for O(log N) random-access scrubbing.
  interface Keyframe {
    readonly chunkIndex: number;
    readonly atUs: number;
    readonly snapshot: TerminalBufferSnapshot;
  }
  const keyframes: Keyframe[] = [];
  const preBuffer = createTerminalBuffer(resolvedTheme.ansi);
  keyframes.push({ chunkIndex: -1, atUs: 0, snapshot: preBuffer.snapshot() });
  for (let i = 0; i < chunks.length; i++) {
    preBuffer.write(chunks[i]!.data);
    if ((i + 1) % keyframeStep === 0) {
      keyframes.push({ chunkIndex: i, atUs: chunks[i]!.atUs, snapshot: preBuffer.snapshot() });
    }
  }

  const durationSeconds = accUs / 1_000_000;
  const title = opts.title ?? headerTitle;

  const sample = (at: number | { readonly seconds: number }): TerminalFrame => {
    const rawSec = typeof at === "number" ? at : at.seconds;
    const tSec = Math.max(0, Math.min(durationSeconds, Number.isFinite(rawSec) ? rawSec : 0));
    const tUs = Math.round(tSec * 1_000_000);

    // Binary search latest keyframe <= tUs.
    let lo = 0;
    let hi = keyframes.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (keyframes[mid]!.atUs <= tUs) lo = mid;
      else hi = mid - 1;
    }
    const kf = keyframes[lo]!;
    const buffer = createTerminalBuffer(resolvedTheme.ansi);
    buffer.restore(kf.snapshot);
    let lastUs = kf.atUs;
    for (let i = kf.chunkIndex + 1; i < chunks.length; i++) {
      const ch = chunks[i]!;
      if (ch.atUs > tUs) break;
      buffer.write(ch.data);
      lastUs = ch.atUs;
    }

    const idleSec = Math.max(0, (tUs - lastUs) / 1_000_000);
    const visible = idleSec < IDLE_BLINK_DELAY || Math.floor((idleSec - IDLE_BLINK_DELAY) * BLINK_HZ) % 2 === 0;
    const cur = buffer.cursor();

    return Object.freeze({
      kind: "terminal-frame" as const,
      lines: Object.freeze(buffer.lines()),
      cursor: Object.freeze({ row: cur.row, col: cur.col, visible, style: "block" as const }),
      timeSeconds: tSec,
      ...(title !== undefined ? { title } : {}),
      theme,
    });
  };

  return Object.freeze({
    kind: "terminal-timeline" as const,
    theme,
    ...(title !== undefined ? { title } : {}),
    durationSeconds,
    resolve(): CodeResolveResult {
      const dur = Math.max(0.1, durationSeconds);
      return {
        duration: `${Number(dur.toFixed(6))}s`,
        phases: { recording: `${Number(dur.toFixed(6))}s` },
        markers: [],
        cues: [],
      };
    },
    sample,
  });
}
