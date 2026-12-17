import { isMediaElement, type MediaChild, type MediaLayout } from "@superimg/types";
import { pixelFrameSnapshot, type PixelFrameSnapshot } from "@superimg/stdlib/pixel";
import { walkMediaTree } from "@superimg/stdlib/tree/walk";
import { evaluateFrameTree, type RenderTemplateFrameOptions } from "../rendering/render-frame.js";
import { firstDifference, type Difference } from "../shared/first-difference.js";

export type PixelInvariant = "indices" | "geometry" | "palette";

export interface PixelCheck {
  /** Unique authored Pixels id in each frame. */
  readonly id: string;
  /** Defaults to the entire clock. Ranges are half-open. Lists are in ascending order. */
  readonly frames?: "all" | { readonly from: number; readonly until: number } | readonly number[];
  /** Compared to the first requested frame. By default only the palette may change. */
  readonly unchanged?: readonly PixelInvariant[];
}

export interface PixelChange extends Difference {
  readonly frame: number;
  readonly invariant: PixelInvariant;
  /** Logical cell coordinates for an index mismatch. */
  readonly x?: number;
  readonly y?: number;
}

export interface PixelCheckReport {
  readonly evidence: "authored-indexed-raster";
  readonly id: string;
  readonly unchanged: readonly PixelInvariant[];
  readonly ok: boolean;
  readonly planned: number;
  readonly observed: number;
  readonly baselineFrame: number;
  /** Number of palette transitions between consecutive successful samples, excluding gaps. */
  readonly paletteChanges: number;
  readonly firstMismatch?: PixelChange;
  readonly firstGap?: { readonly frame: number; readonly reason: string };
}

interface Sample extends PixelFrameSnapshot {
  readonly id: string;
  readonly frame: number;
  /** Effective placement in authored canvas coordinates, before clipping. */
  readonly bounds: MediaLayout;
  readonly clip?: MediaLayout;
  readonly hidden: boolean;
}

export interface PixelInspection extends Sample {
  /** Usage in the logical grid. A region is listed if its bounds contain a cell of this color. */
  readonly colors: readonly {
    readonly index: number;
    readonly rgba: readonly [number, number, number, number];
    readonly count: number;
    readonly regions: readonly string[];
  }[];
}

type Clock = RenderTemplateFrameOptions & { totalFrames: number };

function sample(clock: Clock, id: string, frame: number): Sample {
  if (!id.trim()) throw new TypeError("Expected an authored Pixels id");
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= clock.totalFrames) {
    throw new RangeError("Pixel frame outside the authored clock: " + frame);
  }
  const result = evaluateFrameTree({ ...clock, frame });
  if (result.frame !== frame) throw new Error("Unexpected frame on the render clock");
  const { output, width, height } = result;
  let snapshot: PixelFrameSnapshot | undefined;
  function visit(child: MediaChild): void {
    if (Array.isArray(child)) return child.forEach(visit);
    if (!isMediaElement(child)) return;
    if (child.props.id === id) {
      if (snapshot) throw new Error("Ambiguous Pixels id: " + id);
      snapshot = pixelFrameSnapshot(child);
      if (!snapshot) throw new Error("No indexed Pixels snapshot on " + id);
    }
    child.children.forEach(visit);
  }
  visit(output);
  if (!snapshot) throw new Error("Missing Pixels id: " + id);
  const nodes = walkMediaTree(output, { width, height }).filter(node => node.id === id);
  const spatial = nodes[0]?.spatial;
  if (nodes.length !== 1 || !spatial?.supported) throw new Error("Unsupported or ambiguous pixel placement: " + id);
  return { ...snapshot, id, frame, bounds: spatial.bounds, hidden: spatial.hidden,
    ...(spatial.clip ? { clip: spatial.clip } : {}) };
}

export function inspectPixelFrame(clock: Clock, id: string, frame: number): PixelInspection {
  const details = structuredClone(sample(clock, id, frame));
  const { palette, data, width, height, regions } = details;
  const colors = Array.from({ length: palette.length / 4 }, (_, index) => {
    const offset = index * 4;
    return {
      index, count: 0, regions: [] as string[],
      rgba: [palette[offset]!, palette[offset + 1]!, palette[offset + 2]!, palette[offset + 3]!] as const,
    };
  });
  for (const value of data) colors[value]!.count++;
  for (const region of regions) {
    const found = new Set<number>();
    const bottom = Math.min(height, region.y + region.height);
    const right = Math.min(width, region.x + region.width);
    for (let y = Math.max(0, Math.ceil(region.y)); y < bottom; y++) {
      for (let x = Math.max(0, Math.ceil(region.x)); x < right; x++) found.add(data[y * width + x]!);
    }
    for (const value of found) colors[value]!.regions.push(region.id);
  }
  return { ...details, colors };
}

function geometry({ width, height, scale, bounds, regions, camera, hidden, clip }: Sample) {
  return { width, height, scale, bounds, hidden, clip, camera, regions };
}

function mismatch(base: Sample, current: Sample, invariant: PixelInvariant): PixelChange | undefined {
  const { frame } = current;
  if (invariant === "indices") {
    // Equal byte sequences with a different row stride are different grids.
    for (const key of ["width", "height"] as const) {
      if (base[key] !== current[key]) return { frame, invariant, field: key, expected: base[key], actual: current[key] };
    }
    let offset = 0;
    while (offset < base.data.length && base.data[offset] === current.data[offset]) offset++;
    if (offset === base.data.length) return;
    return { frame, invariant, field: "indices." + offset, x: offset % base.width, y: Math.floor(offset / base.width),
      expected: base.data[offset], actual: current.data[offset] };
  }
  const diff = invariant === "palette"
    ? firstDifference(base.palette, current.palette, "palette")
    : firstDifference(geometry(base), geometry(current), "geometry");
  if (diff) return { ...diff, frame, invariant };
}

function schedule(selection: PixelCheck["frames"], total: number) {
  if (!Number.isSafeInteger(total) || total < 2) throw new RangeError("Pixel checks require at least two frames");
  if (selection === undefined || selection === "all") selection = { from: 0, until: total };
  if (selection && typeof selection === "object" && "from" in selection) {
    const { from, until } = selection;
    if (Number.isSafeInteger(from) && Number.isSafeInteger(until) && from >= 0 && until <= total && until - from >= 2) {
      return { count: until - from, at: (index: number) => from + index };
    }
  } else if (Array.isArray(selection) && selection.length >= 2 && [...selection].every((n, i) =>
    Number.isSafeInteger(n) && n >= 0 && n < total && (i === 0 || n > selection[i - 1]!))) {
    return { count: selection.length, at: (index: number) => selection[index]! };
  }
  throw new RangeError("Choose at least two increasing pixel frames within the authored clock");
}

export function checkPixelFrames(clock: Clock, check: PixelCheck): PixelCheckReport {
  const { id, unchanged = ["indices", "geometry"] } = check;
  if (typeof id !== "string" || !id.trim() || !Array.isArray(unchanged) || !unchanged.length ||
      [...unchanged].some(field => !["indices", "geometry", "palette"].includes(field))) {
    throw new TypeError("Provide a Pixels id and valid unchanged fields");
  }
  const { count: planned, at } = schedule(check.frames, clock.totalFrames);
  let base: Sample | undefined, previous: Sample | undefined;
  let firstMismatch: PixelChange | undefined, firstGap: PixelCheckReport["firstGap"];
  let observed = 0, paletteChanges = 0;
  for (let i = 0; i < planned; i++) {
    const frame = at(i);
    let current: Sample;
    try {
      current = sample(clock, id, frame);
    } catch (error) {
      firstGap ??= { frame, reason: error instanceof Error ? error.message : String(error) };
      previous = undefined;
      continue;
    }
    observed++;
    if (previous && firstDifference(previous.palette, current.palette, "palette")) paletteChanges++;
    previous = current;
    if (i === 0) base = current;
    else if (base && !firstMismatch) {
      for (const field of unchanged) {
        firstMismatch = mismatch(base, current, field);
        if (firstMismatch) break;
      }
    }
  }
  return { evidence: "authored-indexed-raster", id, unchanged, baselineFrame: at(0),
    ok: !firstGap && !firstMismatch, planned, observed, paletteChanges,
    ...(firstMismatch ? { firstMismatch } : {}), ...(firstGap ? { firstGap } : {}) };
}
