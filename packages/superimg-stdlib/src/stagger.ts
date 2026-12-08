/**
 * Stagger utilities for SuperImg animations
 *
 * Distributes progress across multiple items so each starts
 * slightly after the previous, creating cascading animations.
 *
 * Omakase: default easing is easeOutCubic; use `stagger.ms` for
 * 30–80ms gaps with a hard 500ms total cascade cap.
 */

import * as easings from "./easing";
import { clamp01, EASING_NAMES, type EasingFn, type EasingName } from "./easing";
import { msToFraction } from "./timing.js";

const EASING_NAME_SET = new Set<string>(EASING_NAMES);

export type StaggerFrom = "start" | "end" | "center" | "edges" | number;

export interface StaggerOptions {
  /** Delay between item starts as fraction of total (0-1). Mutually exclusive with duration. */
  each?: number;
  /** Each item's animation window as fraction of total (0-1). Mutually exclusive with each. */
  duration?: number;
  /** Direction or focal index: which items start first. Default: "start" */
  from?: StaggerFrom;
  /** Per-item easing. Default: easeOutCubic */
  easing?: EasingName | EasingFn;
  /** Easing applied across item start delays (e.g. "easeOutQuad" makes early gaps wider). Default: linear */
  delayEase?: EasingName | EasingFn;
  /** Cap staggered wave ranks; items at rank >= maxStaggered share rank (maxStaggered - 1)'s delay. */
  maxStaggered?: number;
}

export interface StaggerItem<T> {
  item: T;
  /** Per-item progress (0-1, clamped) */
  progress: number;
  index: number;
  /** True when 0 < progress < 1 */
  active: boolean;
  /** True when progress >= 1 */
  done: boolean;
  /** Wall-clock start offset in ms (when using stagger.ms / plan) */
  startMs?: number;
  eachMs?: number;
  totalStaggerMs?: number;
}

export interface StaggerMsOptions {
  /** Gap between starts in ms. Default 50. */
  eachMs?: number;
  /** Hard cap on total cascade ms. Default 500. */
  capMs?: number;
  /** Parent window length in seconds (required for ms→fraction). */
  windowSeconds: number;
  from?: StaggerOptions["from"];
  easing?: StaggerOptions["easing"];
  delayEase?: StaggerOptions["delayEase"];
  maxStaggered?: StaggerOptions["maxStaggered"];
}

export interface StaggerPlan {
  each: number;
  duration: number;
  eachMs: number;
  totalMs: number;
}

/**
 * Compute fraction options that honor eachMs + capMs (and optional maxStaggered / from).
 * Shrinks each when steps * eachMs would exceed capMs.
 */
export function staggerPlan(
  count: number,
  opts: Pick<StaggerMsOptions, "eachMs" | "capMs" | "windowSeconds" | "maxStaggered" | "from">,
): StaggerPlan {
  const eachMs0 = opts.eachMs ?? 50;
  const capMs = opts.capMs ?? 500;
  const n = Math.max(1, count);
  const { maxRank } = computeRanks(n, opts.from ?? "start", opts.maxStaggered);
  const steps = Math.max(0, maxRank);
  const totalGap = Math.min(capMs, eachMs0 * steps);
  const eachMs = steps <= 0 ? 0 : totalGap / steps;
  const each = msToFraction(eachMs, opts.windowSeconds);
  const totalGapSec = totalGap / 1000;
  const durSec = Math.max(0.05, opts.windowSeconds - totalGapSec);
  const duration = Math.min(1, durSec / Math.max(1e-9, opts.windowSeconds));
  // When window is very short, each may push past 1 — clamp via duration path
  if (steps > 0 && each * steps >= 0.95) {
    const cappedEach = 0.5 / steps;
    return {
      each: cappedEach,
      duration: Math.max(0.05, 1 - cappedEach * steps),
      eachMs,
      totalMs: totalGap,
    };
  }
  return {
    each,
    duration: Math.max(0.05, duration),
    eachMs,
    totalMs: totalGap,
  };
}

/**
 * Distribute progress across items for staggered animations.
 *
 * @example Count-based
 * ```ts
 * const progresses = std.stagger(3, timeline.progress, { duration: 0.4 });
 * ```
 *
 * @example Items-based
 * ```ts
 * const staggered = std.stagger(["A", "B", "C"], timeline.progress, { from: "center" });
 * ```
 */
function staggerImpl<T>(
  countOrItems: number | T[],
  progress: number,
  options?: StaggerOptions,
  meta?: { eachMs: number; totalMs: number },
): number[] | StaggerItem<T>[] {
  const isArray = Array.isArray(countOrItems);
  const count = isArray ? countOrItems.length : (countOrItems as number);
  const easing = options?.easing ?? "easeOutCubic";

  if (count <= 0) return [];
  if (count === 1) {
    const p = applyEasing(clamp01(progress), easing);
    if (isArray) {
      return [{
        item: countOrItems[0] as T,
        progress: p,
        index: 0,
        active: p > 0 && p < 1,
        done: p >= 1,
        ...(meta !== undefined
          ? { startMs: 0, eachMs: meta.eachMs, totalStaggerMs: meta.totalMs }
          : {}),
      }];
    }
    return [p];
  }

  const { delays, maxRank } = computeDelays(
    count,
    options?.from ?? "start",
    options?.delayEase,
    options?.maxStaggered,
  );

  let totalDelaySpan: number;
  let dur: number;
  if (options?.each != null) {
    totalDelaySpan = options.each * maxRank;
    dur = Math.max(0.05, 1 - totalDelaySpan);
  } else if (options?.duration != null) {
    dur = options.duration;
    totalDelaySpan = 1 - dur;
  } else if (maxRank <= 0) {
    totalDelaySpan = 0;
    dur = 1;
  } else {
    const each = 1 / (maxRank + 2);
    totalDelaySpan = each * maxRank;
    dur = 1 - totalDelaySpan;
  }

  const results: number[] = [];
  for (let i = 0; i < count; i++) {
    const start = (delays[i] ?? 0) * totalDelaySpan;
    const end = start + dur;
    let itemProgress: number;
    if (start === end) {
      itemProgress = progress >= start ? 1 : 0;
    } else {
      itemProgress = clamp01((progress - start) / (end - start));
    }
    results.push(applyEasing(itemProgress, easing));
  }

  if (isArray) {
    return results.map((p, i) => ({
      item: countOrItems[i] as T,
      progress: p,
      index: i,
      active: p > 0 && p < 1,
      done: p >= 1,
      ...(meta !== undefined
        ? {
            startMs: (delays[i] ?? 0) * meta.totalMs,
            eachMs: meta.eachMs,
            totalStaggerMs: meta.totalMs,
          }
        : {}),
    }));
  }

  return results;
}

/** Enrich items with correct startMs from plan. */
function staggerMsImpl<T>(
  items: T[],
  progress: number,
  opts: StaggerMsOptions,
): StaggerItem<T>[] {
  const plan = staggerPlan(items.length, opts);
  return staggerImpl(
    items,
    progress,
    {
      each: plan.each,
      easing: opts.easing ?? "easeOutCubic",
      ...(opts.from !== undefined ? { from: opts.from } : {}),
      ...(opts.delayEase !== undefined ? { delayEase: opts.delayEase } : {}),
      ...(opts.maxStaggered !== undefined ? { maxStaggered: opts.maxStaggered } : {}),
    },
    { eachMs: plan.eachMs, totalMs: plan.totalMs },
  ) as StaggerItem<T>[];
}

export interface StaggerFn {
  (count: number, progress: number, options?: StaggerOptions): number[];
  <T>(items: T[], progress: number, options?: StaggerOptions): StaggerItem<T>[];
  lead: typeof staggerLead;
  plan: typeof staggerPlan;
  ms: {
    <T>(items: T[], progress: number, opts: StaggerMsOptions): StaggerItem<T>[];
    (count: number, progress: number, opts: StaggerMsOptions): number[];
  };
  wave: {
    <T>(items: T[], progress: number, opts: StaggerMsOptions): StaggerItem<T>[];
    (count: number, progress: number, opts: StaggerMsOptions): number[];
  };
}

function staggerBase<T>(
  countOrItems: number | T[],
  progress: number,
  options?: StaggerOptions,
): number[] | StaggerItem<T>[] {
  return staggerImpl(countOrItems, progress, options);
}

export const stagger = staggerBase as StaggerFn;

function resolveEasingFn(easing: EasingName | EasingFn): EasingFn {
  if (typeof easing === "function") return easing;
  if (EASING_NAME_SET.has(easing)) {
    const fn = (easings as unknown as Record<string, unknown>)[easing];
    if (typeof fn === "function") return fn as EasingFn;
  }
  throw new Error(`Unknown easing "${easing}". Valid names: ${EASING_NAMES.join(", ")}`);
}

function applyEasing(t: number, easing: EasingName | EasingFn | undefined): number {
  if (!easing || t === 0 || t === 1) return t;
  return resolveEasingFn(easing)(clamp01(t));
}

function computeRanks(
  count: number,
  from: StaggerFrom,
  maxStaggered?: number,
): { ranks: number[]; maxRank: number } {
  if (count <= 1) return { ranks: count === 1 ? [0] : [], maxRank: 0 };

  const last = count - 1;
  const rawRanks: number[] = [];

  if (typeof from === "number") {
    const origin = Number.isFinite(from) ? Math.max(0, Math.min(last, from)) : 0;
    let minDist = Infinity;
    for (let i = 0; i < count; i++) {
      const d = Math.abs(i - origin);
      rawRanks.push(d);
      if (d < minDist) minDist = d;
    }
    for (let i = 0; i < count; i++) {
      rawRanks[i] = (rawRanks[i] ?? 0) - minDist;
    }
  } else {
    switch (from) {
      case "start":
        for (let i = 0; i < count; i++) rawRanks.push(i);
        break;
      case "end":
        for (let i = 0; i < count; i++) rawRanks.push(last - i);
        break;
      case "center": {
        const mid = last / 2;
        const minDist = count % 2 === 0 ? 0.5 : 0;
        for (let i = 0; i < count; i++) {
          rawRanks.push(Math.abs(i - mid) - minDist);
        }
        break;
      }
      case "edges": {
        const mid = last / 2;
        for (let i = 0; i < count; i++) {
          rawRanks.push(mid - Math.abs(i - mid));
        }
        break;
      }
    }
  }

  const capRank =
    maxStaggered !== undefined && Number.isFinite(maxStaggered)
      ? Math.max(0, Math.floor(maxStaggered) - 1)
      : Infinity;

  let maxRank = 0;
  const ranks = rawRanks.map((r) => {
    const capped = Math.min(r, capRank);
    if (capped > maxRank) maxRank = capped;
    return capped;
  });

  return { ranks, maxRank };
}

/**
 * Compute normalized delay multipliers (0-1) for each index.
 * 0 = starts first, 1 = starts last.
 */
function computeDelays(
  count: number,
  from: StaggerFrom,
  delayEase?: EasingName | EasingFn,
  maxStaggered?: number,
): { delays: number[]; maxRank: number } {
  const { ranks, maxRank } = computeRanks(count, from, maxStaggered);
  if (maxRank <= 0) {
    return { delays: ranks.map(() => 0), maxRank: 0 };
  }
  const delays = ranks.map((r) => applyEasing(r / maxRank, delayEase));
  return { delays, maxRank };
}

export interface StaggerLeadOptions extends StaggerOptions {
  /** Minimum per-item progress to count as lead (default 0.35) */
  threshold?: number;
}

/**
 * Index of the item currently leading a stagger (highest progress above threshold).
 * Useful for syncing external UI (e.g. phone mockup) with staggered cards.
 */
export function staggerLead<T>(
  items: T[],
  progress: number,
  options?: StaggerLeadOptions,
): number {
  if (items.length === 0) return 0;
  const threshold = options?.threshold ?? 0.35;
  const staggered = stagger(items, progress, options);
  let best = 0;
  let bestP = -1;
  for (const entry of staggered) {
    if (entry.progress >= threshold && entry.progress > bestP) {
      bestP = entry.progress;
      best = entry.index;
    }
  }
  return bestP < 0 ? 0 : best;
}

function staggerMsOverload(
  countOrItems: number | unknown[],
  progress: number,
  opts: StaggerMsOptions,
): number[] | StaggerItem<unknown>[] {
  if (Array.isArray(countOrItems)) {
    return staggerMsImpl(countOrItems, progress, opts);
  }
  const plan = staggerPlan(countOrItems, opts);
  return staggerImpl(countOrItems, progress, {
    each: plan.each,
    easing: opts.easing ?? "easeOutCubic",
    ...(opts.from !== undefined ? { from: opts.from } : {}),
    ...(opts.delayEase !== undefined ? { delayEase: opts.delayEase } : {}),
    ...(opts.maxStaggered !== undefined ? { maxStaggered: opts.maxStaggered } : {}),
  }) as number[];
}

function staggerWaveOverload(
  countOrItems: number | unknown[],
  progress: number,
  opts: StaggerMsOptions,
): number[] | StaggerItem<unknown>[] {
  return staggerMsOverload(countOrItems, progress, {
    ...opts,
    eachMs: opts.eachMs ?? 55,
    capMs: opts.capMs ?? 450,
    delayEase: opts.delayEase ?? "easeOutQuad",
    maxStaggered: opts.maxStaggered ?? 6,
  });
}

stagger.lead = staggerLead;
stagger.plan = staggerPlan;
stagger.ms = staggerMsOverload as StaggerFn["ms"];
stagger.wave = staggerWaveOverload as StaggerFn["wave"];
