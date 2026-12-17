// Compare placed entity bounds only at frames observed on both sides.
// Sampling failures belong to the frame schedule, never to an entity's lifetime.
import type { MediaLayout } from "@superimg/types";
import type {
  EntityFrameSample, TrajectoryDiffChange, TrajectoryDiffOptions, TrajectoryDiffReport,
  TrajectoryInspectionReport,
} from "./craft-review.js";

type Observation = TrajectoryInspectionReport["observations"][number];
type Missing = TrajectoryDiffReport["missing"][number];
type Item = { entity: string; sample: EntityFrameSample };
type Frame = { observation: Observation; items: Map<string, Item>; ambiguous: Map<string, Item> };

function framesByTime(report: TrajectoryInspectionReport): Map<number, Frame> {
  const frames = new Map<number, Frame>();
  for (const observation of report.observations ?? []) {
    frames.set(observation.seconds, { observation, items: new Map(), ambiguous: new Map() });
  }
  for (const { entity, samples } of report.trajectories) {
    for (const sample of samples) {
      const frame = frames.get(sample.seconds);
      if (!frame) continue;
      const key = JSON.stringify([sample.occurrence, entity, sample.id]);
      const item = { entity, sample };
      // Structural paths can shift when a sibling is inserted. Never rely on
      // iteration order or path alone to pair duplicate, unnamed occurrences.
      if (frame.items.has(key)) frame.ambiguous.set(key, item);
      frame.items.set(key, item);
    }
  }
  return frames;
}

function project(box: MediaLayout, sx: number, sy: number): MediaLayout {
  return { x: box.x * sx, y: box.y * sy, width: box.width * sx, height: box.height * sy };
}

function overlap(a?: EntityFrameSample, b?: EntityFrameSample): number {
  if (!a || !b || a.opacity <= 0.05 || b.opacity <= 0.05) return 0;
  if (a.path && b.path && (a.path.startsWith(b.path + ".") || b.path.startsWith(a.path + "."))) return 0;
  const x = a.bounds, y = b.bounds;
  return Math.max(0, Math.min(x.x + x.width, y.x + y.width) - Math.max(x.x, y.x))
    * Math.max(0, Math.min(x.y + x.height, y.y + y.height) - Math.max(x.y, y.y));
}

/**
 * Finds positive-area rectangle intersections with a sweep on the sparser axis.
 * Candidate indices are returned in key order so emitted evidence keeps the
 * same stable nested-loop order as the former all-pairs scan.
 */
function overlappingPairs(keys: readonly string[], items: Map<string, Item>): [string, string][] | null {
  type Entry = { index: number; sample: EntityFrameSample; start: number; end: number };
  const samples = keys.map((key, index) => ({ index, key, sample: items.get(key)!.sample }));
  const span = (axis: "x" | "y") => {
    let min = Infinity, max = -Infinity, total = 0;
    for (const { sample } of samples) {
      const start = sample.bounds[axis];
      const length = axis === "x" ? sample.bounds.width : sample.bounds.height;
      min = Math.min(min, start);
      max = Math.max(max, start + length);
      total += length;
    }
    return max > min ? total / (max - min) : Infinity;
  };
  const axis: "x" | "y" = span("x") <= span("y") ? "x" : "y";
  const crossAxis = axis === "x" ? "y" : "x";
  const interval = (sample: EntityFrameSample, dimension: "x" | "y") => ({
    start: sample.bounds[dimension],
    end: sample.bounds[dimension] + (dimension === "x" ? sample.bounds.width : sample.bounds.height),
  });
  const sweep: Entry[] = samples.map(({ index, key, sample }) => {
    const { start, end } = interval(sample, axis);
    return { index, sample, start, end };
  }).sort((a, b) => a.start - b.start || a.end - b.end || a.index - b.index);
  const active: Entry[] = [];
  const byFirst = new Map<number, number[]>();
  let candidateCount = 0;
  for (const current of sweep) {
    let write = 0;
    for (const previous of active) {
      if (previous.end > current.start) active[write++] = previous;
    }
    active.length = write;
    const cross = interval(current.sample, crossAxis);
    for (const previous of active) {
      const other = interval(previous.sample, crossAxis);
      if (Math.min(cross.end, other.end) <= Math.max(cross.start, other.start)) continue;
      const first = Math.min(current.index, previous.index);
      const second = Math.max(current.index, previous.index);
      const list = byFirst.get(first);
      if (list) list.push(second);
      else byFirst.set(first, [second]);
      candidateCount++;
      // Dense scenes are already quadratic in the required output work. Avoid
      // retaining a quadratic candidate list by handing them to the ordered scan.
      if (candidateCount > keys.length * 8) return null;
    }
    active.push(current);
  }
  const pairs: [string, string][] = [];
  for (let first = 0; first < keys.length; first++) {
    const seconds = byFirst.get(first);
    if (!seconds) continue;
    seconds.sort((a, b) => a - b);
    for (const second of seconds) pairs.push([keys[first]!, keys[second]!]);
  }
  return pairs;
}

type CompareOptions = Pick<TrajectoryDiffOptions,
  "times" | "timePairs" | "normalizeCanvas" | "moveThresholdPx" | "opacityThreshold" | "overlapAreaThreshold"
>;

export function compareObservations(
  before: TrajectoryInspectionReport, after: TrajectoryInspectionReport, options: CompareOptions,
): TrajectoryDiffReport {
  const changes: TrajectoryDiffChange[] = [];
  const missing: Missing[] = [];
  const matched: { before: number; after: number }[] = [];
  const left = framesByTime(before);
  const right = framesByTime(after);
  const sx = before.width / after.width;
  const sy = before.height / after.height;
  const move = options.moveThresholdPx ?? 2;
  const opacity = options.opacityThreshold ?? 0.1;
  const area = options.overlapAreaThreshold ?? 36;
  for (const threshold of [move, opacity, area]) {
    if (!Number.isFinite(threshold) || threshold < 0) throw new RangeError("Invalid trajectory threshold");
  }

  const schedule = options.times ?? [...new Set([
    ...(before.requestedTimes ?? []), ...(after.requestedTimes ?? []),
  ])].sort((a, b) => a - b);
  const pairs = options.timePairs ?? schedule.map(t => ({ before: t, after: t }));
  if (!pairs.length) missing.push({ reason: "schedule" });
  for (const [side, report] of [["before", before], ["after", after]] as const) {
    if (!report.observations || !report.requestedTimes || report.observations.length !== report.sampleCount) {
      missing.push({ reason: "schedule", side });
    }
  }
  const comparable = (sx === 1 && sy === 1) || options.normalizeCanvas;
  if (!comparable) missing.push({ reason: "canvas" });
  const reportedOverlaps = new Set<string>();
  for (const { before: beforeSeconds, after: afterSeconds } of pairs) {
    const b = left.get(beforeSeconds), a = right.get(afterSeconds);
    if (!b) missing.push({ reason: "unobserved", side: "before", seconds: beforeSeconds });
    if (!a) missing.push({ reason: "unobserved", side: "after", seconds: afterSeconds });
    if (!b || !a || !comparable) continue;
    if (!options.timePairs && Math.abs(a.observation.encodedSeconds - b.observation.encodedSeconds) > 1e-8) {
      missing.push({ reason: "clock", seconds: beforeSeconds });
      continue;
    }
    matched.push({ before: beforeSeconds, after: afterSeconds });
    for (const [side, frame] of [["before", b], ["after", a]] as const) {
      const seconds = frame.observation.seconds;
      if (frame.observation.inTransition) missing.push({ reason: "transition", side, seconds });
      for (const { entity, sample } of frame.ambiguous.values()) {
        missing.push({ reason: "ambiguous", side, seconds, entity,
          ...(sample.occurrence ? { occurrence: sample.occurrence } : {}) });
      }
    }
    const valid = (key: string) => !b.ambiguous.has(key) && !a.ambiguous.has(key);
    const evidence = (key: string) => {
      const beforeSample = b.items.get(key)?.sample;
      const afterSample = a.items.get(key)?.sample;
      const { entity, sample } = (a.items.get(key) ?? b.items.get(key))!;
      return {
        entity, beforeSeconds, afterSeconds, atSeconds: afterSample ? afterSeconds : beforeSeconds,
        ...(beforeSample ? { beforeSample } : {}),
        ...(afterSample ? { afterSample } : {}),
        ...(sample.sourceRef ? { sourceRef: sample.sourceRef } : {}),
        ...(sample.origin ? { origin: sample.origin } : {}),
        ...(sample.partId ? { partId: sample.partId } : {}),
      };
    };
    for (const key of new Set([...b.items.keys(), ...a.items.keys()])) {
      if (!valid(key)) continue;
      const ref = evidence(key);
      const { entity, beforeSample: prev, afterSample: next } = ref;
      if (!prev || !next) {
        changes.push({ ...ref, kind: next ? "added" : "removed",
          summary: `Entity "${entity}" ${next ? "appeared" : "disappeared"} at ${ref.atSeconds}s.` });
        if (next?.clipped) changes.push({ ...ref, kind: "new-clip", summary: `Entity "${entity}" appeared clipped.` });
        continue;
      }
      const box = project(next.bounds, sx, sy);
      const dx = Number((box.x - prev.bounds.x).toFixed(2));
      const dy = Number((box.y - prev.bounds.y).toFixed(2));
      const distancePx = Number(Math.hypot(dx, dy).toFixed(2));
      const visible = next.opacity > 0.05 || prev.opacity > 0.05;
      if (visible && distancePx > 0 && distancePx >= move) {
        changes.push({ ...ref, kind: "moved", dx, dy, distancePx,
          summary: `Entity "${entity}" bounds moved (${dx}px, ${dy}px) at ${afterSeconds}s.` });
      }
      if (visible && (Math.abs(box.width - prev.bounds.width) >= 0.01 || Math.abs(box.height - prev.bounds.height) >= 0.01)) {
        changes.push({ ...ref, kind: "resized", summary: `Entity "${entity}" bounds resized at ${afterSeconds}s.` });
      }
      if ((prev.text ?? "") !== (next.text ?? "")) {
        changes.push({ ...ref, kind: "text-changed", beforeText: prev.text ?? "", afterText: next.text ?? "",
          summary: `Entity "${entity}" text changed at ${afterSeconds}s: "${prev.text ?? ""}" → "${next.text ?? ""}".` });
      }
      if (prev.opacity !== next.opacity && Math.abs(next.opacity - prev.opacity) >= opacity) {
        changes.push({ ...ref, kind: "visibility-changed",
          summary: `Entity "${entity}" opacity changed ${prev.opacity.toFixed(2)} → ${next.opacity.toFixed(2)} at ${afterSeconds}s.` });
      }
      if (!prev.clipped && next.clipped) {
        changes.push({ ...ref, kind: "new-clip", summary: `Entity "${entity}" became clipped at ${afterSeconds}s.` });
      }
    }
    // Each pair appears at most once, at its first newly overlapping time.
    const keys = [...a.items.keys()].filter(valid).sort();
    const comparePair = (first: string, second: string) => {
      const one = a.items.get(first)!, two = a.items.get(second)!;
      const overlapArea = overlap(one.sample, two.sample) * sx * sy;
      if (overlapArea <= 0 || overlapArea < area) return;
      const otherBeforeSample = b.items.get(second)?.sample;
      const previous = overlap(b.items.get(first)?.sample, otherBeforeSample);
      if (previous > 0 && previous >= area) return;
      const id = JSON.stringify([first, second]);
      if (reportedOverlaps.has(id)) return;
      reportedOverlaps.add(id);
      changes.push({ ...evidence(first), kind: "new-overlap", otherEntity: two.entity,
        ...(otherBeforeSample ? { otherBeforeSample } : {}), otherAfterSample: two.sample,
        overlapArea: Number(overlapArea.toFixed(2)),
        summary: `Entity "${one.entity}" now overlaps "${two.entity}" (${Math.round(overlapArea)}px²) at ${afterSeconds}s.` });
    };
    const candidates = overlappingPairs(keys, a.items);
    if (candidates) {
      for (const [first, second] of candidates) comparePair(first, second);
    } else {
      for (let i = 0; i < keys.length; i++) {
        for (let j = i + 1; j < keys.length; j++) comparePair(keys[i]!, keys[j]!);
      }
    }
  }
  const scope: TrajectoryDiffReport["scope"] = {
    fields: ["bounds", "opacity", "text", "overlap", "clipping"],
    moveThresholdPx: move, opacityThreshold: opacity, overlapAreaThreshold: area,
    normalizeCanvas: options.normalizeCanvas ?? false,
  };
  const evidence = { changes, before, after, missing, matched, scope };
  if (missing.length) return { ...evidence, status: "incomplete" };
  if (changes.length) return { ...evidence, status: "changed" };
  return { ...evidence, status: "unchanged-at-samples" };
}
