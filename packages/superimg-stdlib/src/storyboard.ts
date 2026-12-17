import { clamp01 } from "./easing.js";

/** Intent metadata for a single story beat. */
export interface StoryboardBeat {
  readonly purpose: string;
  readonly focus?: string;
  readonly invariant?: string;
  /** Fractional position within the beat's `[from, until)` range to sample for review (default `0.5`). */
  readonly sampleAt?: number;
}

/** Declarative specification for a storyboard. */
export interface StoryboardSpec<K extends string> {
  readonly question: string;
  readonly beats: Readonly<Record<K, StoryboardBeat>>;
}

/** Schedule provider mapping each beat name to its half-open `[from, until)` frame range. */
export interface StoryboardSchedule<K extends string> {
  range(name: K): { readonly from: number; readonly until: number };
}

/** Review frame resolved from a storyboard beat and a concrete schedule. */
export interface StoryboardReviewFrame<K extends string> {
  readonly beat: K;
  readonly frame: number;
  readonly purpose: string;
  readonly focus?: string;
}

/** Immutable story intent companion bound to a set of named beats. */
export interface Storyboard<K extends string> {
  readonly question: string;
  readonly beats: Readonly<Record<K, Readonly<StoryboardBeat>>>;
  readonly beatNames: readonly K[];
  reviewFrames(schedule: StoryboardSchedule<K>): StoryboardReviewFrame<K>[];
}

/**
 * Define a frozen declarative storyboard capturing the central question and per-beat intent,
 * with a `reviewFrames()` helper that maps beat intent onto concrete inspection frames.
 */
export function storyboard<K extends string>(spec: StoryboardSpec<K>): Storyboard<K> {
  const beatNames = Object.freeze(Object.keys(spec.beats) as K[]);
  const frozenBeats = {} as Record<K, Readonly<StoryboardBeat>>;

  for (const name of beatNames) {
    const beat = spec.beats[name];
    frozenBeats[name] = Object.freeze({ ...beat });
  }
  Object.freeze(frozenBeats);

  function reviewFrames(schedule: StoryboardSchedule<K>): StoryboardReviewFrame<K>[] {
    return beatNames.map((beat) => {
      const meta = frozenBeats[beat];
      const { from, until } = schedule.range(beat);
      const span = Math.max(0, until - from);
      const sampleAt = clamp01(meta.sampleAt ?? 0.5);
      const frame =
        span <= 1
          ? from
          : Math.min(until - 1, Math.max(from, Math.floor(from + sampleAt * span)));

      return {
        beat,
        frame,
        purpose: meta.purpose,
        ...(meta.focus !== undefined ? { focus: meta.focus } : {}),
      };
    });
  }

  return Object.freeze({
    question: spec.question,
    beats: frozenBeats,
    beatNames,
    reviewFrames,
  });
}
