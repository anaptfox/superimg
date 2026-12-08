//! Pure, deterministic 2D spatial constraint solver for callouts, speech bubbles,
//! chart labels, and anchored annotations across arbitrary aspect ratios.

export interface SpatialRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type SpatialSide = "top" | "right" | "bottom" | "left" | "center";

export interface SpatialAnchorTarget {
  readonly x: number;
  readonly y: number;
  readonly width?: number;
  readonly height?: number;
}

export interface SpatialObstacle extends SpatialRect {
  readonly id?: string;
}

export interface SpatialCorridor {
  readonly id?: string;
  readonly from: Readonly<{ x: number; y: number }>;
  readonly to: Readonly<{ x: number; y: number }>;
  /** Corridor thickness in px around the line segment (default: 16). */
  readonly width?: number;
}

export interface SpatialConstraintItem {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  /** Explicit base x/y when not anchored to a target. */
  readonly x?: number;
  readonly y?: number;
  /** Anchor point or box to place beside. */
  readonly anchor?: SpatialAnchorTarget;
  /** Ordered placement preferences around `anchor` (default: `["top", "right", "left", "bottom"]`). */
  readonly prefer?: readonly SpatialSide[];
  /** Distance between item edge and anchor edge in px (default: 12). */
  readonly gap?: number;
  /** Extra clearance around obstacles/siblings in px (default: options.padding ?? 8). */
  readonly padding?: number;
  /** Optional bounding box override (defaults to `options.bounds`). */
  readonly keepInside?: SpatialRect;
  /** Optional explicit obstacle/sibling ids to avoid. When omitted, avoids all obstacles and earlier items. */
  readonly avoid?: readonly string[];
  /** Disable collision avoidance for this item (still honors `keepInside`). */
  readonly allowOverlap?: boolean;
  /** Higher priority items are placed first (ties keep original declaration order). */
  readonly priority?: number;
}

export interface ResolveSpatialLayoutOptions {
  /** Stage or safe-area bounding rectangle (`getSafeBox(...)` fits directly). */
  readonly bounds: SpatialRect;
  /** Fixed subjects/obstacles to avoid overlapping (e.g. characters, bars, logos). */
  readonly obstacles?: readonly SpatialObstacle[];
  /** Line/sightline corridors to avoid crossing (e.g. eyelines, diagram connectors, motion paths). */
  readonly corridors?: readonly SpatialCorridor[];
  /** Default minimum clearance between placed items and obstacles in px (default: 8). */
  readonly padding?: number;
  /** Deterministic nudge iterations when preferred sides all collide (default: 12). */
  readonly maxPushSteps?: number;
}

export interface ResolvedSpatialItem extends SpatialRect {
  readonly id: string;
  readonly side?: SpatialSide;
  readonly clamped: boolean;
  /** Residual overlap area in px² (`0` when completely collision-free). */
  readonly overlapArea: number;
}

export interface SpatialLayoutResult {
  readonly items: readonly ResolvedSpatialItem[];
  readonly byId: Readonly<Record<string, ResolvedSpatialItem>>;
  /** `true` when every placed item achieved `overlapArea === 0`. */
  readonly allClear: boolean;
}

const DEFAULT_PREFER: readonly SpatialSide[] = ["top", "right", "left", "bottom"];

function rectOverlapArea(a: SpatialRect, b: SpatialRect, padding = 0): number {
  const ax1 = a.x - padding;
  const ay1 = a.y - padding;
  const ax2 = a.x + a.width + padding;
  const ay2 = a.y + a.height + padding;
  const x = Math.min(ax2, b.x + b.width) - Math.max(ax1, b.x);
  const y = Math.min(ay2, b.y + b.height) - Math.max(ay1, b.y);
  if (x <= 0 || y <= 0) return 0;
  return x * y;
}

/** Liang-Barsky segment intersection area against a rectangle expanded by corridor half-width + padding. */
function corridorOverlapArea(rect: SpatialRect, corridor: SpatialCorridor, padding = 0): number {
  const halfW = Math.max(1, (corridor.width ?? 16) / 2);
  const pad = halfW + padding;
  const minX = rect.x - pad;
  const minY = rect.y - pad;
  const maxX = rect.x + rect.width + pad;
  const maxY = rect.y + rect.height + pad;
  const dx = corridor.to.x - corridor.from.x;
  const dy = corridor.to.y - corridor.from.y;
  let t0 = 0;
  let t1 = 1;
  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-9) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  if (
    !clip(-dx, corridor.from.x - minX) ||
    !clip(dx, maxX - corridor.from.x) ||
    !clip(-dy, corridor.from.y - minY) ||
    !clip(dy, maxY - corridor.from.y)
  ) {
    return 0;
  }
  const segLen = Math.hypot(dx, dy);
  const insideLen = Math.max(1, (t1 - t0) * segLen);
  return insideLen * (halfW * 2);
}

function corridorBounds(corridor: SpatialCorridor): SpatialRect {
  const halfW = Math.max(1, (corridor.width ?? 16) / 2);
  const x0 = Math.min(corridor.from.x, corridor.to.x) - halfW;
  const y0 = Math.min(corridor.from.y, corridor.to.y) - halfW;
  const x1 = Math.max(corridor.from.x, corridor.to.x) + halfW;
  const y1 = Math.max(corridor.from.y, corridor.to.y) + halfW;
  return { x: x0, y: y0, width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) };
}

/** Clamp a rectangle strictly inside `bounds` (when larger than bounds, pins to origin edge). */
export function keepRectInside(
  rect: SpatialRect,
  bounds: SpatialRect,
): { readonly rect: SpatialRect; readonly clamped: boolean } {
  const maxX = Math.max(bounds.x, bounds.x + bounds.width - rect.width);
  const maxY = Math.max(bounds.y, bounds.y + bounds.height - rect.height);
  const nextX = Math.min(maxX, Math.max(bounds.x, rect.x));
  const nextY = Math.min(maxY, Math.max(bounds.y, rect.y));
  const clamped = Math.abs(nextX - rect.x) > 1e-6 || Math.abs(nextY - rect.y) > 1e-6;
  return {
    rect: {
      x: Number(nextX.toFixed(2)),
      y: Number(nextY.toFixed(2)),
      width: rect.width,
      height: rect.height,
    },
    clamped,
  };
}

/** Compute an item's candidate rectangle positioned on `side` of `anchor` with `gap` px clearance. */
export function placeBesideAnchor(
  anchor: SpatialAnchorTarget,
  size: Readonly<{ width: number; height: number }>,
  side: SpatialSide,
  gap = 12,
): SpatialRect {
  const aw = anchor.width ?? 0;
  const ah = anchor.height ?? 0;
  const cx = anchor.x + aw / 2;
  const cy = anchor.y + ah / 2;

  switch (side) {
    case "top":
      return { x: cx - size.width / 2, y: anchor.y - gap - size.height, width: size.width, height: size.height };
    case "bottom":
      return { x: cx - size.width / 2, y: anchor.y + ah + gap, width: size.width, height: size.height };
    case "left":
      return { x: anchor.x - gap - size.width, y: cy - size.height / 2, width: size.width, height: size.height };
    case "right":
      return { x: anchor.x + aw + gap, y: cy - size.height / 2, width: size.width, height: size.height };
    case "center":
      return { x: cx - size.width / 2, y: cy - size.height / 2, width: size.width, height: size.height };
  }
}

/**
 * Pure, deterministic 2D spatial layout solver. Places anchored or positioned
 * items inside `bounds` while minimizing/eliminating overlap against fixed
 * `obstacles` and already-placed sibling items.
 */
export function resolveSpatialLayout(
  items: readonly SpatialConstraintItem[],
  options: ResolveSpatialLayoutOptions,
): SpatialLayoutResult {
  const defaultPadding = Math.max(0, options.padding ?? 8);
  const maxPushSteps = Math.max(0, Math.floor(options.maxPushSteps ?? 12));
  const fixedObstacles: readonly SpatialObstacle[] = options.obstacles ?? [];
  const fixedCorridors: readonly SpatialCorridor[] = options.corridors ?? [];

  // Stable priority sort (highest priority first, preserving declaration order on ties).
  const indexed = items.map((item, index) => ({ item, index }));
  indexed.sort((a, b) => {
    const diff = (b.item.priority ?? 0) - (a.item.priority ?? 0);
    return diff !== 0 ? diff : a.index - b.index;
  });

  const placedByIndex: ResolvedSpatialItem[] = new Array(items.length);
  const placedRects: Array<SpatialRect & { id: string }> = [];

  for (const { item, index } of indexed) {
    const bounds = item.keepInside ?? options.bounds;
    const gap = item.gap ?? 12;
    const padding = item.padding ?? defaultPadding;
    const avoidSet = item.avoid ? new Set(item.avoid) : null;

    const relevantBlockers: SpatialRect[] = [];
    const relevantCorridors: SpatialCorridor[] = [];
    if (!item.allowOverlap) {
      for (const obs of fixedObstacles) {
        if (!avoidSet || (obs.id && avoidSet.has(obs.id))) {
          relevantBlockers.push(obs);
        }
      }
      for (const corr of fixedCorridors) {
        if (!avoidSet || (corr.id && avoidSet.has(corr.id))) {
          relevantCorridors.push(corr);
        }
      }
      for (const placed of placedRects) {
        if (!avoidSet || avoidSet.has(placed.id)) {
          relevantBlockers.push(placed);
        }
      }
    }

    const rawOverlap = (rect: SpatialRect): number => {
      if (item.allowOverlap) return 0;
      let total = 0;
      for (const blocker of relevantBlockers) {
        total += rectOverlapArea(rect, blocker, 0);
      }
      for (const corr of relevantCorridors) {
        total += corridorOverlapArea(rect, corr, 0);
      }
      return total;
    };

    const paddedScore = (rect: SpatialRect, clamped: boolean, sideIndex: number): number => {
      let paddedOverlap = 0;
      if (!item.allowOverlap) {
        for (const blocker of relevantBlockers) {
          paddedOverlap += rectOverlapArea(rect, blocker, padding);
        }
        for (const corr of relevantCorridors) {
          paddedOverlap += corridorOverlapArea(rect, corr, padding);
        }
      }
      // Prefer zero overlap above all, then unclamped, then earlier preferred side.
      return paddedOverlap * 1000 + (clamped ? 20 : 0) + sideIndex;
    };

    const candidates: Array<{ rect: SpatialRect; side?: SpatialSide; clamped: boolean; score: number }> = [];
    if (item.anchor) {
      const sides = item.prefer && item.prefer.length > 0 ? item.prefer : DEFAULT_PREFER;
      sides.forEach((side, sideIdx) => {
        const raw = placeBesideAnchor(item.anchor!, item, side, gap);
        const { rect, clamped } = keepRectInside(raw, bounds);
        candidates.push({ rect, side, clamped, score: paddedScore(rect, clamped, sideIdx) });
      });
    } else {
      const raw: SpatialRect = {
        x: item.x ?? bounds.x,
        y: item.y ?? bounds.y,
        width: item.width,
        height: item.height,
      };
      const { rect, clamped } = keepRectInside(raw, bounds);
      candidates.push({ rect, clamped, score: paddedScore(rect, clamped, 0) });
    }

    candidates.sort((a, b) => a.score - b.score);
    let best = candidates[0]!;

    // If best candidate still collides, run bounded deterministic separation nudges.
    if (!item.allowOverlap && best.score >= 1000 && maxPushSteps > 0) {
      let current = best.rect;
      let currentClamped = best.clamped;
      for (let step = 0; step < maxPushSteps; step++) {
        let worstBlocker: SpatialRect | null = null;
        let worstArea = 0;
        for (const blocker of relevantBlockers) {
          const area = rectOverlapArea(current, blocker, padding);
          if (area > worstArea) {
            worstArea = area;
            worstBlocker = blocker;
          }
        }
        for (const corr of relevantCorridors) {
          const area = corridorOverlapArea(current, corr, padding);
          if (area > worstArea) {
            worstArea = area;
            worstBlocker = corridorBounds(corr);
          }
        }
        if (!worstBlocker || worstArea <= 0) break;

        const pushOptions: SpatialRect[] = [
          { ...current, y: worstBlocker.y - current.height - padding }, // up
          { ...current, y: worstBlocker.y + worstBlocker.height + padding }, // down
          { ...current, x: worstBlocker.x - current.width - padding }, // left
          { ...current, x: worstBlocker.x + worstBlocker.width + padding }, // right
        ];

        let improved = false;
        let bestNextScore = paddedScore(current, currentClamped, 0);
        for (const candidateRaw of pushOptions) {
          const clampedNext = keepRectInside(candidateRaw, bounds);
          const nextScore = paddedScore(clampedNext.rect, clampedNext.clamped, 0);
          if (nextScore + 1e-3 < bestNextScore) {
            bestNextScore = nextScore;
            current = clampedNext.rect;
            currentClamped = clampedNext.clamped;
            improved = true;
          }
        }
        if (!improved) break;
      }

      const finalScore = paddedScore(current, currentClamped, 0);
      if (finalScore < best.score) {
        best = {
          rect: current,
          ...(best.side ? { side: best.side } : {}),
          clamped: currentClamped,
          score: finalScore,
        };
      }
    }

    const residualOverlap = Number(rawOverlap(best.rect).toFixed(2));
    const resolved: ResolvedSpatialItem = {
      id: item.id,
      x: best.rect.x,
      y: best.rect.y,
      width: best.rect.width,
      height: best.rect.height,
      ...(best.side ? { side: best.side } : {}),
      clamped: best.clamped,
      overlapArea: residualOverlap,
    };
    placedByIndex[index] = resolved;
    placedRects.push(resolved);
  }

  const byId: Record<string, ResolvedSpatialItem> = {};
  let allClear = true;
  for (const resolved of placedByIndex) {
    byId[resolved.id] = resolved;
    if (resolved.overlapArea > 0) allClear = false;
  }

  return {
    items: placedByIndex,
    byId,
    allClear,
  };
}
