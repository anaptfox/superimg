// Resolve one contact shared by an overlay and a sound on the final output clock.
// Recompute from time(program, output).composition.schedule after replacing a shot.
import type { CompositionSchedule } from "@foxworth/superimg/compose";

export function cutAddress(
  schedule: CompositionSchedule,
  cue: { from: string; to: string; offsetFrames: number; leadFrames: number },
) {
  const { from, to, offsetFrames, leadFrames } = cue;
  if (!Number.isSafeInteger(offsetFrames) || offsetFrames < 0 ||
      !Number.isSafeInteger(leadFrames) || leadFrames < 1) {
    throw new RangeError("Use a nonnegative frame offset and a positive lead in whole output frames");
  }
  const outgoing = schedule.leaves.filter(leaf => leaf.path === from);
  const incoming = schedule.leaves.filter(leaf => leaf.path === to);
  const [a] = outgoing, [b] = incoming;
  if (outgoing.length !== 1 || incoming.length !== 1 || !a || !b || a.endFrame !== b.startFrame) {
    throw new RangeError("Choose two unique, adjacent shot occurrences");
  }
  const cut = b.startFrame;
  const frame = cut + offsetFrames;
  const start = frame - leadFrames;
  if (start < a.startFrame || start >= cut || frame >= b.endFrame) {
    throw new RangeError("The approach must start in the first shot and land in the second");
  }
  if (schedule.leaves.some(leaf => leaf !== a && leaf !== b && leaf.startFrame <= frame && leaf.endFrame > start)) {
    throw new RangeError("Resolve the cue on the shot sequence before layering simultaneous tracks");
  }
  return {
    start, cut, frame, seconds: frame / schedule.fps,
    sample(outputFrame: number) {
      const delta = outputFrame - frame;
      return { delta, hit: delta === 0, progress: Math.max(0, Math.min(1, 1 + delta / leadFrames)) };
    },
  };
}
