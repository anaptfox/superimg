import { IndexedRaster } from "@superimg/stdlib/pixel";
import type { PixelInspection } from "../critique/pixel-review.js";
import {
  checkEdit,
  type CheckEditFrameRange,
  type CheckEditGap,
  type CheckEditMismatch,
  type CheckEditOptions,
  type CheckEditReport,
  type CheckEditScope,
  type CheckEditTarget,
} from "./check-edit.js";
import type { OutputPlan } from "./outputs.js";

export interface ReviseOptions {
  readonly target: CheckEditTarget;
  /** Called with a detached baseline operation, expressed in leaf-local Display List coordinates. */
  readonly expect: CheckEditOptions["expect"];
  /** Frame range to inspect. Defaults to `"all"`. Compatible with `StoryTimeline.range(...)`. */
  readonly frames?: "all" | CheckEditFrameRange;
}

export type ReviseMismatchKind = "target" | "collateral" | "scope";

export interface ReviseMismatch extends CheckEditMismatch {
  readonly kind: ReviseMismatchKind;
}

export interface ReviseRenditionSummary {
  readonly editionId: string;
  readonly observed: number;
  readonly planned: number;
}

export interface ReviseReport {
  readonly status: CheckEditReport["status"];
  readonly observed: number;
  readonly planned: number;
  readonly expectedChanges: number;
  readonly renditions: readonly ReviseRenditionSummary[];
  readonly gap?: CheckEditGap;
  readonly mismatch?: ReviseMismatch;
  readonly evidence: CheckEditScope["evidence"];
  readonly decodedPixels: CheckEditScope["decodedPixels"];
}

function classifyMismatch(
  mismatch: CheckEditMismatch,
  target: CheckEditTarget,
): ReviseMismatchKind {
  if (mismatch.id === undefined) return "scope";
  if (
    mismatch.id === target.id &&
    (target.occurrence === undefined || mismatch.occurrence === target.occurrence)
  ) {
    return "target";
  }
  return "collateral";
}

/**
 * Verify an authored revision against its baseline across planned outputs.
 * Keeps `gap` distinct from `mismatch` so a missing observation never buries a known failure.
 */
export function revise(
  before: OutputPlan,
  after: OutputPlan,
  options: ReviseOptions,
): ReviseReport {
  const report = checkEdit(before, after, {
    frames: options.frames ?? "all",
    target: options.target,
    expect: options.expect,
  });

  const mismatch: ReviseMismatch | undefined = report.firstMismatch
    ? {
        ...report.firstMismatch,
        kind: classifyMismatch(report.firstMismatch, options.target),
      }
    : undefined;

  return {
    status: report.status,
    observed: report.observed,
    planned: report.planned,
    expectedChanges: report.expectedChanges,
    renditions: report.scope.renditions.map((row) => ({
      editionId: row.editionId,
      observed: row.observed,
      planned: row.planned,
    })),
    ...(report.firstGap ? { gap: report.firstGap } : {}),
    ...(mismatch ? { mismatch } : {}),
    evidence: report.scope.evidence,
    decodedPixels: report.scope.decodedPixels,
  };
}

export type RgbaTuple = readonly [number, number, number, number];
export type PixelLocalityScope = "cell" | "shared";

export interface PixelLocalityEdit {
  readonly targetId: string;
  readonly rgba: RgbaTuple;
  readonly scope: PixelLocalityScope;
}

export interface PixelLocalityFrame {
  readonly width: number;
  readonly height: number;
  readonly palette: Uint8Array;
  readonly data: Uint8Array;
}

export interface PixelLocalityMismatch {
  readonly x: number;
  readonly y: number;
  readonly regions: readonly string[];
  readonly expected: RgbaTuple;
  readonly actual: RgbaTuple;
}

export interface PixelLocalityReport {
  readonly status: "pass" | "fail" | "incomplete";
  readonly reason?: string;
  readonly evidence: "authored-rgba8";
  readonly slot?: number;
  readonly changed: number;
  readonly collateral: number;
  readonly affectedRegions: readonly string[];
  readonly firstMismatch?: PixelLocalityMismatch;
  readonly proposedFrame?: PixelLocalityFrame;
}

function isValidRgba(rgba: RgbaTuple): boolean {
  return (
    Array.isArray(rgba) &&
    rgba.length === 4 &&
    rgba.every((channel) => Number.isInteger(channel) && channel >= 0 && channel <= 255)
  );
}

function expandRgba(frame: PixelLocalityFrame): Uint8Array {
  const raster = new IndexedRaster(frame.width, frame.height);
  raster.update({ data: frame.data, palette: frame.palette });
  return raster.rgba();
}

function regionsAt(
  regions: PixelInspection["regions"],
  x: number,
  y: number,
): string[] {
  const hits: string[] = [];
  for (const region of regions) {
    if (
      x >= region.x &&
      x < region.x + region.width &&
      y >= region.y &&
      y < region.y + region.height
    ) {
      hits.push(region.id);
    }
  }
  return hits;
}

function incompleteLocality(reason: string): PixelLocalityReport {
  return {
    status: "incomplete",
    reason,
    evidence: "authored-rgba8",
    changed: 0,
    collateral: 0,
    affectedRegions: [],
  };
}

/**
 * Propose and independently verify a single-cell indexed-pixel color edit.
 * Compares rendered RGBA8 of every cell before vs. after without assuming how the patch was applied.
 */
export function checkPixelLocality(
  snapshot: PixelInspection,
  edit: PixelLocalityEdit,
): PixelLocalityReport {
  if (!isValidRgba(edit.rgba)) {
    return incompleteLocality("RGBA tuple must contain four integers in [0, 255]");
  }
  if (snapshot.palette.length === 0 || snapshot.palette.length % 4 !== 0) {
    return incompleteLocality("Snapshot palette must contain whole RGBA8 entries");
  }

  const matches = snapshot.regions.filter((region) => region.id === edit.targetId);
  if (matches.length === 0) {
    return incompleteLocality(`Target region "${edit.targetId}" was not found`);
  }
  if (matches.length > 1) {
    return incompleteLocality(`Target region "${edit.targetId}" is ambiguous`);
  }
  const target = matches[0]!;
  if (target.width !== 1 || target.height !== 1) {
    return incompleteLocality(
      `Target region "${edit.targetId}" must be a single 1x1 cell (got ${target.width}x${target.height})`,
    );
  }
  if (
    target.x < 0 ||
    target.y < 0 ||
    target.x >= snapshot.width ||
    target.y >= snapshot.height
  ) {
    return incompleteLocality(`Target region "${edit.targetId}" is outside the pixel grid`);
  }

  const cell = target.x + target.y * snapshot.width;
  const sourceSlot = snapshot.data[cell];
  if (sourceSlot === undefined) {
    return incompleteLocality(`Target cell (${target.x}, ${target.y}) is missing from pixel data`);
  }

  const colorEntry =
    snapshot.colors[sourceSlot]?.index === sourceSlot
      ? snapshot.colors[sourceSlot]
      : snapshot.colors.find((entry) => entry.index === sourceSlot);
  let usedCount = colorEntry?.count;
  if (usedCount === undefined) {
    usedCount = 0;
    for (const value of snapshot.data) {
      if (value === sourceSlot) usedCount++;
    }
  }

  const slot =
    edit.scope === "cell" && usedCount > 1
      ? snapshot.palette.length / 4
      : sourceSlot;
  if (slot >= 256) {
    return incompleteLocality("No free palette slot available (< 256)");
  }

  const palette = new Uint8Array(Math.max(snapshot.palette.length, slot * 4 + 4));
  palette.set(snapshot.palette);
  palette.set(edit.rgba, slot * 4);
  const data = snapshot.data.slice();
  data[cell] = slot;

  const proposedFrame: PixelLocalityFrame = {
    width: snapshot.width,
    height: snapshot.height,
    palette,
    data,
  };

  const beforeRgba = expandRgba({
    width: snapshot.width,
    height: snapshot.height,
    palette: snapshot.palette,
    data: snapshot.data,
  });
  const afterRgba = expandRgba(proposedFrame);

  let changed = 0;
  let collateral = 0;
  let firstMismatch: PixelLocalityMismatch | undefined;
  const affectedRegionSet = new Set<string>();

  for (let i = 0; i < snapshot.data.length; i++) {
    const offset = i * 4;
    const beforeCell: RgbaTuple = [
      beforeRgba[offset]!,
      beforeRgba[offset + 1]!,
      beforeRgba[offset + 2]!,
      beforeRgba[offset + 3]!,
    ];
    const actualCell: RgbaTuple = [
      afterRgba[offset]!,
      afterRgba[offset + 1]!,
      afterRgba[offset + 2]!,
      afterRgba[offset + 3]!,
    ];

    const isChanged =
      actualCell[0] !== beforeCell[0] ||
      actualCell[1] !== beforeCell[1] ||
      actualCell[2] !== beforeCell[2] ||
      actualCell[3] !== beforeCell[3];

    if (isChanged) {
      changed++;
      const x = i % snapshot.width;
      const y = Math.floor(i / snapshot.width);
      for (const regionId of regionsAt(snapshot.regions, x, y)) {
        affectedRegionSet.add(regionId);
      }
      if (i !== cell) {
        collateral++;
      }
    }

    const expectedCell = i === cell ? edit.rgba : beforeCell;
    const matchesExpected =
      actualCell[0] === expectedCell[0] &&
      actualCell[1] === expectedCell[1] &&
      actualCell[2] === expectedCell[2] &&
      actualCell[3] === expectedCell[3];

    if (!matchesExpected && !firstMismatch) {
      const x = i % snapshot.width;
      const y = Math.floor(i / snapshot.width);
      firstMismatch = {
        x,
        y,
        regions: regionsAt(snapshot.regions, x, y),
        expected: expectedCell,
        actual: actualCell,
      };
    }
  }

  const affectedRegions = snapshot.regions
    .map((region) => region.id)
    .filter((id) => affectedRegionSet.has(id));

  const status = firstMismatch || changed === 0 ? "fail" : "pass";

  return {
    status,
    ...(changed === 0 && !firstMismatch
      ? { reason: `Target cell "${edit.targetId}" RGBA did not change` }
      : {}),
    evidence: "authored-rgba8",
    slot,
    changed,
    collateral,
    affectedRegions,
    ...(firstMismatch ? { firstMismatch } : {}),
    proposedFrame,
  };
}
