/**
 * Deterministic frame-seekable simulation kernel with checkpointing and event tape replay.
 *
 * Frame `N` represents the state AFTER all of frame `N`'s fixed substeps and input events
 * have been applied. Pure `initial` and `advance` functions with cloneable state guarantee
 * bit-identical results regardless of seek order.
 */

export interface SimulationEvent {
  readonly frame: number;
}

export interface SimulationSpec<
  S,
  E extends SimulationEvent = SimulationEvent,
> {
  /** Create a fresh initial state (prior to frame 0). */
  initial(): S;
  /** Simulation frames per second (positive safe integer). */
  fps: number;
  /** Fixed integration substeps per frame (positive safe integer, default 1). */
  substeps?: number;
  /** Checkpoint cadence in frames (positive safe integer, default 12). */
  stride?: number;
  /** Maximum number of retained checkpoints before eviction (positive safe integer, default 32). */
  capacity?: number;
  /**
   * Advance `state` in-place by one substep of duration `dt` at simulation time `t`.
   * Events scheduled for the current frame are delivered on substep 0 (`events` is empty on subsequent substeps).
   */
  advance(state: S, t: number, dt: number, events: readonly E[]): void;
  /** Deep-clone a state snapshot. Defaults to `structuredClone`. */
  clone?(state: S): S;
}

export interface SimulationStats {
  /** Total number of `advance` substep calls executed since creation or last `reset()`. */
  readonly steps: number;
  /** Current number of cached state checkpoints. */
  readonly checkpoints: number;
}

export interface Simulation<
  S,
  E extends SimulationEvent = SimulationEvent,
> {
  /** Return a cloned state snapshot at `frame` (after frame `frame`'s substeps and events). */
  at(frame: number): S;
  /** Record an input event at `event.frame`, invalidating cached state at or after that frame. */
  record(event: E): void;
  /** Record multiple input events. */
  recordAll(events: Iterable<E>): void;
  /** Return a cloned, frame-ordered copy of all recorded events. */
  tape(): E[];
  /** Return step count and checkpoint cache diagnostics. */
  stats(): SimulationStats;
  /** Reset state, checkpoints, step counter, and recorded events to initial conditions. */
  reset(): void;
}

const EMPTY_EVENTS: readonly never[] = Object.freeze([]);

function assertPositiveInt(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`simulation ${name} must be a positive safe integer`);
  }
}

function assertFrame(frame: number): void {
  if (!Number.isSafeInteger(frame) || frame < 0) {
    throw new RangeError("simulation frame must be a nonnegative safe integer");
  }
}

/**
 * Create a deterministic, seekable simulation with automatic checkpointing and event replay.
 */
export function simulation<
  S,
  E extends SimulationEvent = SimulationEvent,
>(spec: SimulationSpec<S, E>): Simulation<S, E> {
  const fps = spec.fps;
  const substeps = spec.substeps ?? 1;
  const stride = spec.stride ?? 12;
  const capacity = spec.capacity ?? 32;

  assertPositiveInt(fps, "fps");
  assertPositiveInt(substeps, "substeps");
  assertPositiveInt(stride, "stride");
  assertPositiveInt(capacity, "capacity");

  const cloneState: (state: S) => S =
    spec.clone ?? ((s: S) => structuredClone(s));
  const dt = 1 / (fps * substeps);

  const bookmarks = new Map<number, S>();
  const eventsByFrame = new Map<number, E[]>();

  let cursor = -1;
  let state = spec.initial();
  let steps = 0;

  function setBookmark(frame: number, snapshot: S): void {
    if (bookmarks.has(frame)) {
      bookmarks.delete(frame);
    }
    bookmarks.set(frame, snapshot);
    if (bookmarks.size > capacity) {
      const oldest = bookmarks.keys().next().value;
      if (oldest !== undefined) {
        bookmarks.delete(oldest);
      }
    }
  }

  function record(raw: E): void {
    assertFrame(raw.frame);
    const event = structuredClone(raw);
    let bucket = eventsByFrame.get(event.frame);
    if (!bucket) {
      bucket = [];
      eventsByFrame.set(event.frame, bucket);
    }
    bucket.push(event);

    if (cursor >= event.frame) {
      cursor = -1;
    }
    for (const key of bookmarks.keys()) {
      if (key >= event.frame) {
        bookmarks.delete(key);
      }
    }
  }

  function recordAll(events: Iterable<E>): void {
    const items = Array.from(events);
    for (const item of items) {
      assertFrame(item.frame);
    }
    for (const item of items) {
      record(item);
    }
  }

  function at(frame: number): S {
    assertFrame(frame);

    let best = cursor > frame ? -1 : cursor;
    for (const key of bookmarks.keys()) {
      if (key <= frame && key > best) {
        best = key;
      }
    }

    if (best < 0) {
      state = spec.initial();
    } else if (best !== cursor) {
      const cached = bookmarks.get(best)!;
      // Touch entry for LRU recency
      bookmarks.delete(best);
      bookmarks.set(best, cached);
      state = cloneState(cached);
    }
    cursor = best;

    while (cursor < frame) {
      cursor++;
      const frameEvents = eventsByFrame.get(cursor);
      for (let j = 0; j < substeps; j++) {
        spec.advance(
          state,
          (cursor * substeps + j) * dt,
          dt,
          j === 0 && frameEvents ? frameEvents : EMPTY_EVENTS,
        );
        steps++;
      }
      if ((cursor + 1) % stride === 0) {
        setBookmark(cursor, cloneState(state));
      }
    }

    return cloneState(state);
  }

  function tape(): E[] {
    const all: E[] = [];
    const sortedFrames = Array.from(eventsByFrame.keys()).sort((a, b) => a - b);
    for (const frame of sortedFrames) {
      const bucket = eventsByFrame.get(frame);
      if (bucket) {
        for (const event of bucket) {
          all.push(structuredClone(event));
        }
      }
    }
    return all;
  }

  function stats(): SimulationStats {
    return {
      steps,
      checkpoints: bookmarks.size,
    };
  }

  function reset(): void {
    bookmarks.clear();
    eventsByFrame.clear();
    cursor = -1;
    state = spec.initial();
    steps = 0;
  }

  return {
    at,
    record,
    recordAll,
    tape,
    stats,
    reset,
  };
}
