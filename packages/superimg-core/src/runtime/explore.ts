//! Bounded creative exploration over typed parameter axes.
//!
//! Expands a finite Cartesian space within an explicit budget, deduplicates
//! poster persistence by SHA-256 fingerprint, and evaluates every candidate
//! independently so acceptance is never shared across thumbnails.

import { sha256Hex } from "../ir/pure/sha256.js";

export type ExploreAxisValue = string | number | boolean;

export type ExploreAxes = Readonly<Record<string, readonly ExploreAxisValue[]>>;

export type ExploreChoice<A extends ExploreAxes> = {
  readonly [K in keyof A]: A[K][number];
};

export interface ExploreDecision {
  readonly pass: boolean;
  readonly reason: string;
  readonly evidence: string;
  readonly observed: number;
  readonly planned: number;
}

export type ExploreStatus = "eligible" | "reject" | "incomplete";

export interface ExploreEvaluationResult {
  readonly poster: Uint8Array;
  readonly check: ExploreDecision;
}

export interface ExploreCandidateRow<A extends ExploreAxes> {
  readonly id: string;
  readonly choice: ExploreChoice<A>;
  readonly status: ExploreStatus;
  readonly fingerprint?: string;
  readonly pass?: boolean;
  readonly reason: string;
  readonly evidence?: string;
  readonly observed?: number;
  readonly planned?: number;
}

export interface ExploreSpec<A extends ExploreAxes> {
  readonly id: string;
  readonly axes: A;
  readonly budget: number;
  readonly savePoster?: (fingerprint: string, bytes: Uint8Array) => Promise<void> | void;
  readonly evaluate: (
    choice: ExploreChoice<A>,
  ) => Promise<ExploreEvaluationResult> | ExploreEvaluationResult;
}

export interface ExploreReport<A extends ExploreAxes> {
  readonly id: string;
  readonly count: number;
  readonly uniquePosters: number;
  readonly eligible: number;
  readonly rejected: number;
  readonly incomplete: number;
  readonly rows: readonly ExploreCandidateRow<A>[];
}

export type ExploreAxisControlKind = "boolean" | "number" | "enum";

export interface ExploreAxisDescriptor<V extends ExploreAxisValue = ExploreAxisValue> {
  readonly name: string;
  readonly kind: ExploreAxisControlKind;
  readonly values: readonly V[];
  readonly defaultValue: V;
}

function validateAxis(name: string, values: readonly ExploreAxisValue[] | undefined): readonly ExploreAxisValue[] {
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error(`invalid axis ${name}: must be a non-empty array`);
  }
  for (const value of values) {
    const type = typeof value;
    if (type !== "string" && type !== "number" && type !== "boolean") {
      throw new Error(`invalid axis ${name}: unsupported value type ${type}`);
    }
    if (type === "number" && !Number.isFinite(value)) {
      throw new Error(`invalid axis ${name}: numeric values must be finite`);
    }
  }
  if (new Set(values).size !== values.length) {
    throw new Error(`invalid axis ${name}: values must be unique`);
  }
  return values;
}

function inferAxisKind(values: readonly ExploreAxisValue[]): ExploreAxisControlKind {
  if (values.every((value) => typeof value === "boolean")) {
    return "boolean";
  }
  if (values.every((value) => typeof value === "number")) {
    return "number";
  }
  return "enum";
}

function classifyDecision(check: ExploreDecision): ExploreStatus {
  if (
    !Number.isSafeInteger(check.observed) ||
    !Number.isSafeInteger(check.planned) ||
    check.observed !== check.planned ||
    check.observed <= 0
  ) {
    return "incomplete";
  }
  return check.pass ? "eligible" : "reject";
}

/**
 * Describe exploration axes as structured control descriptors so UI inspectors
 * and parameter panels can be generated from the exact same axis definitions.
 */
export function describeExploreAxes<const A extends ExploreAxes>(
  axes: A,
): readonly ExploreAxisDescriptor<A[keyof A][number]>[] {
  const descriptors: ExploreAxisDescriptor<A[keyof A][number]>[] = [];
  for (const name of Object.keys(axes)) {
    const values = validateAxis(name, axes[name]) as readonly A[keyof A][number][];
    descriptors.push({
      name,
      kind: inferAxisKind(values),
      values: [...values],
      defaultValue: values[0]!,
    });
  }
  return descriptors;
}

/**
 * Expand a bounded parameter space and evaluate every candidate independently.
 *
 * A poster preview is a cost optimization only: `savePoster` is deduplicated by
 * poster SHA-256 fingerprint, while acceptance is never shared across thumbnails.
 */
export async function explore<const A extends ExploreAxes>(
  spec: ExploreSpec<A>,
): Promise<ExploreReport<A>> {
  if (!Number.isSafeInteger(spec.budget) || spec.budget < 1) {
    throw new RangeError(`invalid budget: ${String(spec.budget)}`);
  }

  const keys = Object.keys(spec.axes).sort();
  let plannedCandidates = 1;
  for (const key of keys) {
    const values = validateAxis(key, spec.axes[key]);
    plannedCandidates *= values.length;
    if (plannedCandidates > spec.budget) {
      throw new RangeError(
        `exploration exceeds budget: ${plannedCandidates} > ${spec.budget}`,
      );
    }
  }

  let options: Record<string, ExploreAxisValue>[] = [{}];
  for (const key of keys) {
    const values = spec.axes[key]!;
    options = options.flatMap((partial) =>
      values.map((value) => ({ ...partial, [key]: value })),
    );
  }

  const rows: ExploreCandidateRow<A>[] = [];
  const seen = new Set<string>();
  let eligible = 0;
  let rejected = 0;
  let incomplete = 0;

  for (const option of options) {
    const choice = option as ExploreChoice<A>;
    const id = `${spec.id}-${sha256Hex(JSON.stringify(option)).slice(0, 12)}`;
    try {
      const { poster, check } = await spec.evaluate(choice);
      const fingerprint = sha256Hex(poster);
      if (!seen.has(fingerprint)) {
        await spec.savePoster?.(fingerprint, poster);
      }
      seen.add(fingerprint);
      const status = classifyDecision(check);
      if (status === "eligible") eligible += 1;
      else if (status === "reject") rejected += 1;
      else incomplete += 1;

      rows.push({
        id,
        choice,
        fingerprint,
        status,
        pass: check.pass,
        reason: check.reason,
        evidence: check.evidence,
        observed: check.observed,
        planned: check.planned,
      });
    } catch (error) {
      incomplete += 1;
      rows.push({
        id,
        choice,
        status: "incomplete",
        reason: String(error),
      });
    }
  }

  return {
    id: spec.id,
    count: rows.length,
    uniquePosters: seen.size,
    eligible,
    rejected,
    incomplete,
    rows,
  };
}
