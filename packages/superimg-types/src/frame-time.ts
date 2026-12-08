import type { FrameTime } from "./types.js";

/** Resolve a frame address or neighbor on the encoded frame range. */
export function frameAddress(frame: number, total: number, loop: boolean): number {
  return loop ? ((frame % total) + total) % total : Math.max(0, Math.min(frame, total - 1));
}

/** Build the discrete sample clock independently of choreography time. */
export function createFrameTime(frame: number, fps: number, total: number, loop = false): FrameTime {
  const sample = frameAddress(Math.floor(frame), total, false);
  return {
    frame: sample,
    seconds: sample / fps,
    progress: total > 1 ? sample / (total - 1) : 0,
    fps,
    total,
    loop,
    dt: 1 / fps,
    prev: frameAddress(sample - 1, total, loop),
    next: frameAddress(sample + 1, total, loop),
  };
}
