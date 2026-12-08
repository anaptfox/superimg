//! Build unified Timeline snapshot from frame parameters.

import type { Timeline } from "@superimg/types";

export function createTimeline(
  frame: number,
  fps: number,
  totalFrames: number,
): Timeline {
  const progress =
    totalFrames > 1
      ? Math.min(frame / (totalFrames - 1), 1.0)
      : totalFrames === 1
        ? 1.0
        : 0.0;
  const durationSeconds = totalFrames / fps;
  const seconds = progress * durationSeconds;

  return {
    frame,
    fps,
    progress,
    seconds,
    durationSeconds,
    totalFrames,
  };
}

/**
 * Build a non-snapping Timeline at an exact timestamp in seconds (including
 * sub-frame timestamps and the virtual cycle boundary `seconds === durationSeconds`).
 */
export function createExactTimeline(
  seconds: number,
  fps: number,
  totalFrames: number,
  exactFrame?: number,
): Timeline {
  const durationSeconds = totalFrames / fps;
  const clampedSeconds = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const progress = durationSeconds > 0 ? clampedSeconds / durationSeconds : 0;

  const frame = clampedSeconds * fps;
  const nearest = Math.round(frame);
  // Seconds and progress can round-trip to just below an encoded frame boundary.
  const atBoundary = Math.abs(frame - nearest) <= Number.EPSILON * Math.max(1, nearest);

  return {
    frame: exactFrame ?? (atBoundary ? nearest : frame),
    fps,
    progress,
    seconds: clampedSeconds,
    durationSeconds,
    totalFrames,
  };
}

export { createFrameTime } from "@superimg/types";
