/**
 * Semantic Timeline & Reactive Parameter Graph.
 *
 * `timeline()` builds a frozen, frame-exact covering sequence of named phases
 * with cumulative boundary quantization so fractional-second durations never
 * drift.
 *
 * `parameters()` builds an acyclic reactive parameter graph with strict finite
 * validation and equality short-circuiting.
 */

/** Explicit duration string in frames (e.g. `"24f"`) or seconds (e.g. `"1.5s"`). */
export type TimelineDuration = `${number}f` | `${number}s`;

/** Explicit offset within a phase: frames, seconds, or percentage (e.g. `"50%"`). */
export type TimelineOffset = TimelineDuration | `${number}%`;

/** Half-open frame interval `[from, until)`. */
export type TimelineRange = Readonly<{
  from: number;
  until: number;
}>;

/** Options for {@link StoryTimeline.range} and {@link StoryTimeline.span}. */
export interface TimelineRangeOptions {
  /** Include the first frame of the following phase (`until + 1`). Rejected on the final phase. */
  readonly includeResume?: boolean;
}

/** Sample returned by {@link StoryTimeline.at}. */
export interface TimelineSample<K extends string = string> {
  readonly name: K;
  readonly frame: number;
  readonly localFrame: number;
  readonly localSeconds: number;
  readonly elapsed: number;
}

/** Options for {@link StoryTimeline.clock}. */
export interface TimelineClockOptions<K extends string = string> {
  /** Phases during which the derived clock pauses. */
  readonly pause?: readonly K[];
}

/** Clock position returned by {@link StoryTimeline.clock}. */
export interface TimelineClockSample {
  readonly frame: number;
  readonly seconds: number;
}

/** Minimal source timeline shape accepted by {@link StoryTimeline.mapTo}. */
export interface TimelineMapSource<K extends string = string> {
  readonly fps: number;
  range(name: K): TimelineRange;
}

/** Mapped position returned by {@link StoryTimeline.mapTo}. */
export interface TimelineMapResult {
  readonly sample: number;
  readonly seconds: number;
}

/** Frozen, frame-exact covering sequence of named phases. */
export interface StoryTimeline<K extends string = string> {
  readonly fps: number;
  readonly total: number;
  readonly duration: number;
  readonly layout: Readonly<Record<K, TimelineDuration>>;
  readonly phases: readonly K[];
  range(name: K, opts?: TimelineRangeOptions): TimelineRange;
  span(start: K, end: K, opts?: TimelineRangeOptions): TimelineRange;
  at(frame: number): TimelineSample<K>;
  clock(frame: number, opts?: TimelineClockOptions<K>): TimelineClockSample;
  cue(name: K, offset: TimelineOffset): number;
  mapTo(source: TimelineMapSource<K>, frame: number): TimelineMapResult;
  edit(changes: Partial<Record<K, TimelineDuration>>): StoryTimeline<K>;
}

/** Result returned by {@link ParameterGraph.update}. */
export interface ParameterUpdateResult {
  readonly changed: readonly string[];
  readonly evaluated: readonly string[];
  readonly values: Readonly<Record<string, number>>;
}

/** Acyclic reactive parameter graph with equality short-circuiting. */
export interface ParameterGraph<K extends string = string> {
  get(key: string): number;
  derive(
    key: string,
    keys: readonly string[],
    calc: (...args: number[]) => number,
  ): void;
  update(patch: Readonly<Partial<Record<K, number>>>): ParameterUpdateResult;
}

function unit(value: string, fps: number, span?: number): number {
  const match = /^(\d+(?:\.\d+)?)([fs%])$/.exec(value);
  if (!match) {
    throw new RangeError("Use explicit frames, seconds or percentages");
  }
  const n = Number(match[1]!);
  const suffix = match[2]!;
  if (suffix === "%" && (span === undefined || n > 100)) {
    throw new RangeError("Percentage outside phase");
  }
  const frames =
    suffix === "s" ? n * fps : suffix === "%" ? (n * span!) / 100 : n;
  if (!Number.isFinite(frames) || (suffix === "f" && !Number.isSafeInteger(n))) {
    throw new RangeError("Invalid frame count");
  }
  return frames;
}

/**
 * Create a frozen, frame-exact covering sequence of named phases.
 *
 * Cumulative boundaries are quantized once so rounding individual phase
 * durations does not accumulate drift.
 */
export function timeline<K extends string>(
  fps: number,
  layout: Readonly<Record<K, TimelineDuration>>,
): StoryTimeline<K> {
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new RangeError("Invalid fps");
  }
  const names = Object.keys(layout) as K[];
  if (names.length === 0) {
    throw new RangeError("Empty schedule");
  }

  const values = Object.freeze({ ...layout });
  const phases = Object.freeze([...names]);
  const spans = new Map<K, TimelineRange>();
  const indices = new Map<K, number>();

  let cursor = 0;
  for (let i = 0; i < names.length; i++) {
    const name = names[i]!;
    if (!name.trim() || /^\d+$/.test(name)) {
      throw new RangeError("Use non-numeric phase names");
    }
    // Quantize cumulative boundaries once. Rounding each duration can drift.
    const from = Math.round(cursor);
    cursor += unit(values[name], fps);
    const until = Math.round(cursor);
    if (until <= from || !Number.isSafeInteger(until)) {
      throw new RangeError(`Empty or invalid phase ${name}`);
    }
    spans.set(name, Object.freeze({ from, until }));
    indices.set(name, i);
  }

  const total = Math.round(cursor);

  function range(name: K, opts?: TimelineRangeOptions): TimelineRange {
    const entry = spans.get(name);
    if (!entry) {
      throw new RangeError(`Unknown phase ${name}`);
    }
    const includeResume = opts?.includeResume ?? false;
    if (includeResume && entry.until === total) {
      throw new RangeError("No resume frame after final phase");
    }
    return includeResume
      ? Object.freeze({ from: entry.from, until: entry.until + 1 })
      : entry;
  }

  function span(
    start: K,
    end: K,
    opts?: TimelineRangeOptions,
  ): TimelineRange {
    const startRange = range(start);
    range(end);
    if (indices.get(end)! < indices.get(start)!) {
      throw new RangeError(`Phase ${end} precedes ${start}`);
    }
    const endRange = range(end, opts);
    return Object.freeze({ from: startRange.from, until: endRange.until });
  }

  function at(frame: number): TimelineSample<K> {
    if (!Number.isSafeInteger(frame) || frame < 0 || frame >= total) {
      throw new RangeError("Frame outside schedule");
    }
    const name = names.find((n) => frame < spans.get(n)!.until)!;
    const { from, until } = spans.get(name)!;
    return {
      name,
      frame,
      localFrame: frame - from,
      localSeconds: (frame - from) / fps,
      elapsed: (frame - from) / (until - from),
    };
  }

  function clock(
    frame: number,
    opts?: TimelineClockOptions<K>,
  ): TimelineClockSample {
    at(frame);
    const pause = opts?.pause ?? [];
    let skipped = 0;
    for (const name of new Set(pause)) {
      const { from, until } = range(name);
      skipped += Math.max(0, Math.min(frame, until) - from);
    }
    const activeFrame = frame - skipped;
    return { frame: activeFrame, seconds: activeFrame / fps };
  }

  function cue(name: K, offset: TimelineOffset): number {
    const { from, until } = range(name);
    const n = from + Math.round(unit(offset, fps, until - from));
    if (n >= until) {
      throw new RangeError("Use phase.until for an exclusive end");
    }
    return n;
  }

  function mapTo(
    source: TimelineMapSource<K>,
    frame: number,
  ): TimelineMapResult {
    if (!Number.isFinite(source.fps) || source.fps <= 0) {
      throw new RangeError("Invalid source fps");
    }
    const { name, localFrame } = at(frame);
    const a = range(name);
    const b = source.range(name);
    const raw = b.from + (localFrame * (b.until - b.from)) / (a.until - a.from);
    return { sample: Math.floor(raw), seconds: raw / source.fps };
  }

  function edit(changes: Partial<Record<K, TimelineDuration>>): StoryTimeline<K> {
    const next: Record<K, TimelineDuration> = { ...values };
    for (const key of Object.keys(changes) as K[]) {
      range(key);
      const duration = changes[key];
      if (duration !== undefined) {
        next[key] = duration;
      }
    }
    return timeline(fps, next);
  }

  return Object.freeze({
    fps,
    total,
    duration: total / fps,
    layout: values,
    phases,
    range,
    span,
    at,
    clock,
    cue,
    mapTo,
    edit,
  });
}

/**
 * Create an acyclic reactive parameter graph.
 *
 * Parameter nodes are acyclic by construction because each derived node can
 * only read previously registered inputs or derived nodes. Invalidation stops
 * when a derived value compares equal to its previous value.
 */
export function parameters<K extends string>(
  inputs: Readonly<Record<K, number>>,
): ParameterGraph<K> {
  const roots = new Map<string, number>();
  const values = new Map<string, number>();
  for (const [key, value] of Object.entries(inputs) as [string, number][]) {
    if (!Number.isFinite(value)) {
      throw new RangeError(`Invalid value ${key}`);
    }
    roots.set(key, value);
    values.set(key, value);
  }

  const nodes = new Map<
    string,
    {
      readonly keys: readonly string[];
      readonly calc: (...args: number[]) => number;
    }
  >();

  function get(key: string): number {
    const value = values.get(key);
    if (value === undefined) {
      throw new Error(`Unknown parameter ${key}`);
    }
    return value;
  }

  function derive(
    key: string,
    keys: readonly string[],
    calc: (...args: number[]) => number,
  ): void {
    if (values.has(key)) {
      throw new Error(`Duplicate parameter ${key}`);
    }
    const value = calc(...keys.map(get));
    if (!Number.isFinite(value)) {
      throw new RangeError(`Invalid derived parameter ${key}`);
    }
    values.set(key, value);
    nodes.set(key, { keys: keys.slice(), calc });
  }

  function update(
    patch: Readonly<Partial<Record<K, number>>>,
  ): ParameterUpdateResult {
    const draft = new Map(values);
    const changed = new Set<string>();
    const evaluated: string[] = [];

    const put = (key: string, n: number): void => {
      if (!Number.isFinite(n)) {
        throw new RangeError(`Invalid value ${key}`);
      }
      if (n !== values.get(key)) {
        draft.set(key, n);
        changed.add(key);
      }
    };

    for (const [key, n] of Object.entries(patch) as [string, number][]) {
      if (!roots.has(key)) {
        throw new Error(`Unknown input ${key}`);
      }
      put(key, n);
    }

    for (const [name, { keys, calc }] of nodes) {
      if (keys.some((k) => changed.has(k))) {
        evaluated.push(name);
        put(name, calc(...keys.map((k) => draft.get(k)!)));
      }
    }

    for (const name of changed) {
      values.set(name, draft.get(name)!);
    }

    return {
      changed: [...changed],
      evaluated,
      values: Object.fromEntries(values),
    };
  }

  return Object.freeze({ get, derive, update });
}
