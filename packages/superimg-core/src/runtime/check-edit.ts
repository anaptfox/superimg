import { firstDifference, type Difference } from "../shared/first-difference.js";
import type { DisplayOp } from "@superimg/stdlib/tree";
import type { MediaOriginRef } from "@superimg/types";
import {
  editClock, EditObservationError, observeEditFrame, type EditLeaf, type ObservationGap,
} from "./check-edit-observation.js";
import type { OutputPlan, PlannedOutput } from "./outputs.js";

export interface CheckEditFrameRange {
  readonly from: number;
  /** Exclusive end on the output frame clock. */
  readonly until: number;
}

export interface CheckEditTarget {
  readonly id: string;
  /** Qualified composition path. Omit for a target drawn in only one occurrence. */
  readonly occurrence?: string;
}

export interface CheckEditOptions {
  readonly frames: "all" | CheckEditFrameRange;
  readonly target: CheckEditTarget;
  /** Called with a detached baseline operation, expressed in leaf-local Display List coordinates. */
  readonly expect: (baseline: Readonly<DisplayOp>) => DisplayOp;
}

type Address = Pick<PlannedOutput, "editionId" | "variantId" | "renditionId" | "format" | "size" | "seconds">;

export interface CheckEditGap extends Partial<Address> {
  readonly code: ObservationGap | "selection" | "clock" | "expectation" | "missing-target";
  readonly reason: string;
  readonly frame?: number;
  readonly side?: "before" | "after";
  readonly occurrence?: string;
}

export interface CheckEditMismatch extends Address, Difference {
  readonly frame?: number;
  readonly id?: string;
  readonly occurrence?: string;
  readonly sourceRef?: string;
  readonly origin?: MediaOriginRef;
  readonly actualSourceRef?: string;
  readonly actualOrigin?: MediaOriginRef;
}

export interface CheckEditRendition extends Address {
  readonly frames?: CheckEditFrameRange;
  readonly fps?: number;
  readonly totalFrames?: number;
  readonly planned: number;
  /** Frames that produced an ordered operation observation on both sides. */
  readonly observed: number;
  /** Effective expected operation changes across the observed frames. */
  readonly expectedChanges: number;
  readonly firstGap?: CheckEditGap;
}

export interface CheckEditScope {
  readonly evidence: "ordered-display-list-v1";
  readonly precision: "recorded";
  readonly declaredDependencies: "compared" | "partial" | "unobserved";
  readonly decodedPixels: "unobserved";
  readonly resolvedAssets: "unobserved";
  readonly resolvedFonts: "unobserved";
  readonly decodedAudio: "unobserved";
  readonly target: CheckEditTarget;
  readonly renditions: readonly CheckEditRendition[];
}

export interface CheckEditReport {
  readonly status: "pass" | "fail" | "incomplete";
  readonly scope: CheckEditScope;
  readonly planned: number;
  readonly observed: number;
  readonly expectedChanges: number;
  readonly firstMismatch?: CheckEditMismatch;
  readonly firstGap?: CheckEditGap;
}

function addressOf(target: PlannedOutput): Address {
  const { editionId, variantId, renditionId, format, size, seconds } = target;
  return { editionId, variantId, renditionId, format, size, ...(seconds === undefined ? {} : { seconds }) };
}

function renditionKey(target: PlannedOutput): string {
  return JSON.stringify([target.variantId, target.renditionId]);
}

function declarations(media: PlannedOutput["media"]) {
  const { config, composition, medium } = media;
  return {
    medium,
    composition: composition && { outputSize: composition.outputSize, schedule: composition.schedule },
    assets: config?.assets,
    fonts: config?.fonts,
    audio: config?.audio,
    inlineCss: config?.inlineCss,
    stylesheets: config?.stylesheets,
    tailwind: config?.tailwind,
    background: config?.background,
    watermark: config?.watermark,
    nativeModuleSets: config?.nativeModuleSets,
    temporal: config?.temporal ?? "once",
    mode: config?.mode ?? "frame",
  };
}

function comparableOp(op: DisplayOp | undefined) {
  if (op === undefined) return;
  const { sourceRef: _sourceRef, origin: _origin, ...fields } = op;
  return fields;
}

function opMismatch(difference: Difference, leaf: EditLeaf, before?: DisplayOp, after?: DisplayOp) {
  const id = before?.id ?? after?.id;
  return {
    ...difference,
    ...(id === undefined ? {} : { id }),
    ...(leaf.occurrence === "" ? {} : { occurrence: leaf.occurrence }),
    ...(before?.sourceRef === undefined ? {} : { sourceRef: before.sourceRef }),
    ...(before?.origin === undefined ? {} : { origin: before.origin }),
    ...(after?.sourceRef === undefined ? {} : { actualSourceRef: after.sourceRef }),
    ...(after?.origin === undefined ? {} : { actualOrigin: after.origin }),
  };
}

function leavesMetadata(leaves: readonly EditLeaf[]) {
  return leaves.map(({ occurrence, canvas, placement, list }) => ({
    occurrence, canvas, placement, width: list.width, height: list.height, anchors: list.anchors,
  }));
}

function firstDrawingMismatch(
  before: readonly EditLeaf[], after: readonly EditLeaf[], replacements: ReadonlyMap<DisplayOp, DisplayOp | undefined>,
): Omit<CheckEditMismatch, keyof Address | "frame"> | undefined {
  const metadata = firstDifference(leavesMetadata(before), leavesMetadata(after), "leaves");
  if (metadata) return metadata;
  for (const [index, leaf] of before.entries()) {
    const actualOps = after[index]!.list.ops;
    const beforeOps = leaf.list.ops;
    for (let i = 0; i < Math.max(beforeOps.length, actualOps.length); i++) {
      const original = beforeOps[i];
      const actual = actualOps[i];
      const expected = original && replacements.has(original) ? replacements.get(original) : original;
      if (original && !expected) continue;
      const difference = firstDifference(comparableOp(expected), comparableOp(actual), `leaves.${index}.ops.${i}`);
      if (difference) return opMismatch(difference, leaf, original, actual);
    }
  }
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function checkedRange(range: CheckEditOptions["frames"], clock: ReturnType<typeof editClock>): CheckEditFrameRange {
  const available = clock.stillFrame === undefined
    ? { from: 0, until: clock.totalFrames }
    : { from: clock.stillFrame, until: clock.stillFrame + 1 };
  if (range === "all") return available;
  if (range.from < available.from || range.until > available.until) {
    throw new RangeError(`Requested frames exceed the selected range [${available.from}, ${available.until})`);
  }
  return { from: range.from, until: range.until };
}

/** Check an independently specified edit against each selected rendition at authored operation precision. */
export function checkEdit(before: OutputPlan, after: OutputPlan, options: CheckEditOptions): CheckEditReport {
  const frames = options.frames === "all" ? "all" : { ...options.frames };
  const expectOp = options.expect;
  const target = { ...options.target };
  const renditions: CheckEditRendition[] = [];
  let firstGap: CheckEditGap | undefined;
  let firstMismatch: CheckEditMismatch | undefined;
  let seenOccurrence: string | undefined;
  let comparedDeclarations = 0;

  if (typeof target.id !== "string" || !target.id || target.id.trim() !== target.id || typeof expectOp !== "function") {
    firstGap = { code: "expectation", reason: "An exact authored id and an expectation callback are required" };
  } else if (frames !== "all" && (!Number.isSafeInteger(frames.from) || !Number.isSafeInteger(frames.until) || frames.from < 0 || frames.from >= frames.until)) {
    firstGap = { code: "selection", reason: "A frame range must be a non-empty interval of nonnegative safe integers" };
  } else if (!before.targets.length || !after.targets.length) {
    firstGap = { code: "selection", reason: "Both output plans must select at least one rendition" };
  } else {
    const beforeCounts = new Map<string, number>();
    const afterTargets = new Map<string, PlannedOutput | undefined>();
    for (const output of before.targets) {
      const key = renditionKey(output);
      beforeCounts.set(key, (beforeCounts.get(key) ?? 0) + 1);
    }
    for (const output of after.targets) {
      const key = renditionKey(output);
      afterTargets.set(key, afterTargets.has(key) ? undefined : output);
      if (!beforeCounts.has(key)) firstGap ??= { ...addressOf(output), code: "selection", side: "before", reason: "Rendition is missing from the baseline plan" };
    }

    for (const baseline of before.targets) {
      const key = renditionKey(baseline);
      const candidate = afterTargets.get(key);
      const address = addressOf(baseline);
      let firstRenditionGap: CheckEditGap | undefined;
      let planned = 0;
      let observed = 0;
      let found = 0;
      let expectedChanges = 0;
      let range: CheckEditFrameRange | undefined;
      let clock: ReturnType<typeof editClock> | undefined;
      const gap = (details: Omit<CheckEditGap, keyof Address>) => {
        const item = { ...address, ...details };
        firstRenditionGap ??= item;
        firstGap ??= item;
      };
      const mismatch = (details: Omit<CheckEditMismatch, keyof Address>) => {
        firstMismatch ??= { ...address, ...details };
      };
      try {
        clock = editClock(baseline);
        range = checkedRange(frames, clock);
        planned = range.until - range.from;
      } catch (error) {
        gap({ code: clock ? "selection" : "clock", reason: reasonOf(error), side: "before" });
      }
      if (!candidate || beforeCounts.get(key) !== 1) {
        gap({ code: "selection", reason: "Rendition must occur exactly once in each output plan" });
      } else if (clock && range) {
        try {
          const otherClock = editClock(candidate);
          const dependencyDifference = firstDifference(declarations(baseline.media), declarations(candidate.media), "declarations");
          comparedDeclarations++;
          const scopeDifference = firstDifference(address, addressOf(candidate), "rendition") ??
            firstDifference(clock, otherClock, "clock") ?? dependencyDifference;
          if (scopeDifference) mismatch(scopeDifference);

          for (let frame = range.from; frame < range.until; frame++) {
            if (frame >= otherClock.totalFrames || (otherClock.stillFrame !== undefined && frame !== otherClock.stillFrame)) {
              gap({ code: "coverage", reason: "The candidate rendition does not cover this authored frame", frame, side: "after" });
              continue;
            }
            let side: "before" | "after" = "before";
            let left: EditLeaf[];
            let right: EditLeaf[];
            try {
              left = observeEditFrame(baseline, clock, frame, target);
              side = "after";
              right = observeEditFrame(candidate, otherClock, frame, target);
            } catch (error) {
              const occurrence = error instanceof EditObservationError ? error.occurrence : undefined;
              gap({ code: error instanceof EditObservationError ? error.code : "render", reason: reasonOf(error), frame, side,
                ...(occurrence ? { occurrence } : {}) });
              continue;
            }
            observed++;
            const drawnTargets = left.filter(leaf => leaf.target);
            if (target.occurrence === undefined) {
              for (const leaf of [...drawnTargets, ...right.filter(leaf => leaf.target)]) {
                seenOccurrence ??= leaf.occurrence;
                if (seenOccurrence !== leaf.occurrence) {
                  gap({ code: "ambiguous-target", reason: "Select an occurrence for an id drawn in more than one occurrence", frame, occurrence: leaf.occurrence });
                }
              }
            }

            const replacements = new Map<DisplayOp, DisplayOp | undefined>();
            for (const leaf of drawnTargets) {
              const op = leaf.target!;
              found++;
              try {
                const edit = expectOp(structuredClone(op));
                if (!edit || typeof edit.kind !== "string" || !edit.bounds || !Number.isFinite(edit.opacity) || edit.id !== op.id) {
                  throw new TypeError("The expectation must return a DisplayOp with the same authored id");
                }
                replacements.set(op, edit);
                if (firstDifference(comparableOp(op), comparableOp(edit), "op")) expectedChanges++;
              } catch (error) {
                replacements.set(op, undefined);
                gap({ code: "expectation", reason: reasonOf(error), frame, ...(leaf.occurrence ? { occurrence: leaf.occurrence } : {}) });
              }
            }

            if (firstMismatch) continue;
            const difference = firstDrawingMismatch(left, right, replacements);
            if (difference) mismatch({ ...difference, frame });
          }
          if (!firstRenditionGap && !found) gap({ code: "missing-target", reason: "The selected id has no operation in this rendition's frame range" });
          if (!firstRenditionGap && !expectedChanges) gap({ code: "expectation", reason: "The expectation changes no recorded operation in this rendition" });
        } catch (error) {
          gap({ code: "clock", reason: reasonOf(error), side: "after" });
        }
      }
      renditions.push({
        ...address,
        ...(range ? { frames: range } : {}),
        ...(clock ? { fps: clock.fps, totalFrames: clock.totalFrames } : {}),
        planned, observed, expectedChanges,
        ...(firstRenditionGap ? { firstGap: firstRenditionGap } : {}),
      });
    }
  }

  return {
    status: firstGap ? "incomplete" : firstMismatch ? "fail" : "pass",
    scope: {
      target, renditions,
      evidence: "ordered-display-list-v1", precision: "recorded",
      declaredDependencies: comparedDeclarations === 0 ? "unobserved"
        : comparedDeclarations === Math.max(before.targets.length, after.targets.length) ? "compared" : "partial",
      decodedPixels: "unobserved", resolvedAssets: "unobserved", resolvedFonts: "unobserved", decodedAudio: "unobserved",
    },
    planned: renditions.reduce((sum, row) => sum + row.planned, 0),
    observed: renditions.reduce((sum, row) => sum + row.observed, 0),
    expectedChanges: renditions.reduce((sum, row) => sum + row.expectedChanges, 0),
    ...(firstMismatch ? { firstMismatch } : {}),
    ...(firstGap ? { firstGap } : {}),
  };
}
