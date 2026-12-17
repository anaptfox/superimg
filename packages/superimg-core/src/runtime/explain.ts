import type { DisplayOp, DisplayPaint, DisplayRect, DisplayStroke } from "@superimg/stdlib/tree";
import { firstDifference } from "../shared/first-difference.js";
import type { CheckEditMismatch } from "./check-edit.js";
import { editClock, observeEditFrame, type EditLeaf } from "./check-edit-observation.js";
import type { OutputPlan, PlannedOutput } from "./outputs.js";

/** Detached snapshot of an observed DisplayOp for visual mismatch replay. */
export interface ExplainOpSnapshot {
  readonly id: string;
  readonly kind: DisplayOp["kind"];
  readonly bounds: DisplayRect;
  readonly opacity: number;
  readonly fill?: DisplayPaint;
  readonly stroke?: DisplayStroke;
}

/** Single frame entry in a verification-driven mismatch explanation strip. */
export interface ExplainMismatchFrame {
  readonly frame: number;
  readonly isMismatch: boolean;
  readonly beforeOp?: ExplainOpSnapshot;
  readonly afterOp?: ExplainOpSnapshot;
  readonly changed: boolean;
}

/** Options controlling the context window and edition selection for `explainMismatch()`. */
export interface ExplainMismatchOptions {
  /** Number of frames to include before the mismatch frame (default `1`). */
  readonly before?: number;
  /** Number of frames to include after the mismatch frame (default `1`). */
  readonly after?: number;
  /** Override the edition ID to inspect (defaults to `mismatch.editionId`). */
  readonly editionId?: string;
}

/** Structured visual replay plan for rendering a labeled mismatch inspection strip. */
export interface MismatchExplanation {
  readonly editionId: string;
  readonly mismatchFrame: number;
  readonly targetId?: string;
  readonly field: string;
  readonly expected: unknown;
  readonly actual: unknown;
  readonly focusBounds?: DisplayRect;
  readonly frames: readonly ExplainMismatchFrame[];
}

function findPlannedOutput(
  plan: OutputPlan,
  editionId: string,
  mismatch: CheckEditMismatch,
  explicitEdition: boolean,
): PlannedOutput | undefined {
  if (!explicitEdition) {
    const exact = plan.targets.find(
      (target) =>
        target.editionId === editionId &&
        target.variantId === mismatch.variantId &&
        target.renditionId === mismatch.renditionId,
    );
    if (exact) return exact;
  }
  return plan.targets.find((target) => target.editionId === editionId);
}

function comparableOp(op: DisplayOp | undefined): Record<string, unknown> | undefined {
  if (op === undefined) return undefined;
  const { sourceRef: _sourceRef, origin: _origin, ...fields } = op;
  return fields;
}

function snapshotOp(op: DisplayOp | undefined): ExplainOpSnapshot | undefined {
  if (!op) return undefined;
  const fill: DisplayPaint | undefined =
    "fill" in op && op.fill !== undefined
      ? structuredClone(op.fill)
      : op.kind === "text"
        ? { kind: "solid", color: op.color }
        : undefined;
  const stroke: DisplayStroke | undefined =
    "stroke" in op && op.stroke !== undefined ? structuredClone(op.stroke) : undefined;

  return {
    id: op.id,
    kind: op.kind,
    bounds: { ...op.bounds },
    opacity: op.opacity,
    ...(fill !== undefined ? { fill } : {}),
    ...(stroke !== undefined ? { stroke } : {}),
  };
}

function parseFieldOpPath(field: string): { leafIndex: number; opIndex: number } | undefined {
  const match = /^leaves\.(\d+)\.ops\.(\d+)(?:\.|$)/.exec(field);
  if (!match) return undefined;
  return { leafIndex: Number(match[1]), opIndex: Number(match[2]) };
}

function extractOp(
  leaves: readonly EditLeaf[],
  targetId: string | undefined,
  occurrence: string | undefined,
  fieldPath: { leafIndex: number; opIndex: number } | undefined,
): DisplayOp | undefined {
  if (targetId !== undefined) {
    for (const leaf of leaves) {
      if (occurrence !== undefined && leaf.occurrence !== occurrence) continue;
      if (leaf.target) return leaf.target;
    }
    return undefined;
  }
  if (fieldPath) {
    return leaves[fieldPath.leafIndex]?.list.ops[fieldPath.opIndex];
  }
  return undefined;
}

function unionRects(a: DisplayRect | undefined, b: DisplayRect | undefined): DisplayRect | undefined {
  if (!a) return b ? { ...b } : undefined;
  if (!b) return { ...a };
  const minX = Math.min(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxX = Math.max(a.x + a.width, b.x + b.width);
  const maxY = Math.max(a.y + a.height, b.y + b.height);
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * Build a verification-driven visual replay plan around a `CheckEditMismatch`.
 *
 * Extracts the surrounding context frames `[max(0, frame - before) .. min(totalFrames - 1, frame + after)]`
 * from the matching `PlannedOutput` edition, captures before/after operation snapshots on each frame,
 * and computes `focusBounds` so any `video()` or `Frame()` can render a labeled inspection strip.
 */
export function explainMismatch(
  before: OutputPlan,
  after: OutputPlan,
  mismatch: CheckEditMismatch,
  options?: ExplainMismatchOptions,
): MismatchExplanation {
  const explicitEdition = options?.editionId !== undefined;
  const editionId = options?.editionId ?? mismatch.editionId;

  const beforeTarget = findPlannedOutput(before, editionId, mismatch, explicitEdition);
  const afterTarget = findPlannedOutput(after, editionId, mismatch, explicitEdition);
  if (!beforeTarget || !afterTarget) {
    throw new Error(`No matching planned output found for edition ${JSON.stringify(editionId)}`);
  }

  const beforeClock = editClock(beforeTarget);
  const afterClock = editClock(afterTarget);
  const totalFrames = Math.max(1, beforeClock.totalFrames);

  const rawMismatchFrame = mismatch.frame ?? beforeClock.stillFrame ?? 0;
  const mismatchFrame = Math.min(totalFrames - 1, Math.max(0, rawMismatchFrame));
  const beforeCount = Math.max(0, Math.floor(options?.before ?? 1));
  const afterCount = Math.max(0, Math.floor(options?.after ?? 1));

  const startFrame = Math.max(0, mismatchFrame - beforeCount);
  const endFrame = Math.min(totalFrames - 1, mismatchFrame + afterCount);

  const targetId = mismatch.id;
  const selector = {
    id: targetId ?? "",
    ...(mismatch.occurrence !== undefined ? { occurrence: mismatch.occurrence } : {}),
  };
  const fieldPath = parseFieldOpPath(mismatch.field);

  const frames: ExplainMismatchFrame[] = [];
  let mismatchBounds: DisplayRect | undefined;
  let fallbackBounds: DisplayRect | undefined;

  for (let frame = startFrame; frame <= endFrame; frame++) {
    const beforeLeaves = observeEditFrame(beforeTarget, beforeClock, frame, selector);
    const afterLeaves =
      frame < afterClock.totalFrames ? observeEditFrame(afterTarget, afterClock, frame, selector) : [];

    const rawBefore = extractOp(beforeLeaves, targetId, mismatch.occurrence, fieldPath);
    const rawAfter = extractOp(afterLeaves, targetId, mismatch.occurrence, fieldPath);

    const beforeOp = snapshotOp(rawBefore);
    const afterOp = snapshotOp(rawAfter);
    const changed = firstDifference(comparableOp(rawBefore), comparableOp(rawAfter), "op") !== undefined;
    const isMismatch = frame === mismatchFrame;

    const frameBounds = unionRects(beforeOp?.bounds, afterOp?.bounds);
    if (isMismatch) {
      mismatchBounds = frameBounds;
    }
    fallbackBounds = unionRects(fallbackBounds, frameBounds);

    frames.push({
      frame,
      isMismatch,
      ...(beforeOp !== undefined ? { beforeOp } : {}),
      ...(afterOp !== undefined ? { afterOp } : {}),
      changed,
    });
  }

  const focusBounds = mismatchBounds ?? fallbackBounds;

  return {
    editionId,
    mismatchFrame,
    ...(targetId !== undefined ? { targetId } : {}),
    field: mismatch.field,
    expected: mismatch.expected,
    actual: mismatch.actual,
    ...(focusBounds !== undefined ? { focusBounds } : {}),
    frames,
  };
}
