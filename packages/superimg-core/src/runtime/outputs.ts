// A single deterministic definition, expanded by the same planner used by export.
import type { DeterministicMediaValue, ExportOptions, ExportTarget, OutputFormat } from "@superimg/types";
import { parseRuntimeAt } from "./semantic.js";
import { planMediaExport } from "../export/planner.js";
import { verify as verifyOne, type Reviewable, type ReviewData, type VerifyOptions, type VerifyReport } from "../critique/craft-review.js";

export interface OutputSelection {
  readonly variants?: readonly string[];
  readonly at?: ExportOptions["at"];
  readonly editions?: readonly string[];
  readonly format?: OutputFormat;
  /** Exact targets instead of deriving them from edition sizes. */
  readonly for?: readonly ExportTarget[];
}

export interface PlannedOutput {
  readonly media: DeterministicMediaValue;
  readonly editionId: string;
  readonly variantId: string;
  readonly renditionId: string;
  readonly format: OutputFormat;
  readonly seconds?: number;
  readonly size: { readonly width: number; readonly height: number };
  readonly data: Record<string, unknown>;
}
export interface OutputPlan extends Iterable<PlannedOutput> {
  readonly kind: "superimg.outputs";
  readonly media: DeterministicMediaValue;
  readonly options: ExportOptions;
  readonly targets: readonly PlannedOutput[];
}
export interface OutputVerification {
  readonly ok: boolean;
  readonly results: readonly { target: PlannedOutput; report: VerifyReport }[];
}

function freezeData<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) freezeData(item);
    Object.freeze(value);
  }
  return value;
}

export function planOutputs(media: DeterministicMediaValue, selection: OutputSelection = {}): OutputPlan {
  if (media.kind !== "media") throw new TypeError("Plan a single deterministic definition");
  if (selection.for && (selection.editions || selection.format)) throw new TypeError("Choose exact targets or editions");
  if (selection.variants === undefined && Object.keys(media.variants ?? {}).length > 1) {
    throw new TypeError("Select variants explicitly when more than one is declared");
  }
  const variantIds = Object.freeze([...(selection.variants ?? ["default"])]);
  if (!variantIds.length) throw new RangeError("Select at least one variant");
  // Detach mutable author data. Keep renderer closures and frozen resource handles intact.
  const definition = Object.freeze({
    ...media,
    config: Object.freeze({ ...media.config }),
    sample: freezeData(structuredClone(media.sample ?? {})),
    variants: freezeData(structuredClone(media.variants ?? {})),
    editions: Object.freeze(Object.fromEntries(Object.entries(media.editions ?? {}).map(([id, value]) =>
      [id, Object.freeze({ ...value, size: Object.freeze({ ...value.size }) })]))),
  }) as DeterministicMediaValue;
  const targets = selection.for ? freezeData(structuredClone(selection.for)) :
    Object.freeze((selection.editions ?? ["root"]).map(id => {
      const base = id === "root" || id === "default";
      const edition = base ? undefined : definition.editions?.[id];
      if (!base && !edition?.size) throw new RangeError("Unknown edition " + id);
      return Object.freeze({
        id, width: edition?.size.width ?? definition.config?.width ?? 1920,
        height: edition?.size.height ?? definition.config?.height ?? 1080,
        format: selection.format ?? definition.fallbackFormat,
      });
    }));
  const options = Object.freeze({ for: targets, variantIds, ...(selection.at !== undefined ? { at: selection.at } : {}) });
  const plan = planMediaExport({
    sourceId: "media", definition, selector: { variantIds },
    targets: targets.map(t => typeof t === "string" ? t : { ...t, kind: "custom" as const }),
    ...(selection.at !== undefined ? { stillFrame: { kind: "at", at: selection.at } } : {}),
  });
  const outputs = Object.freeze(plan.renditions.map(r => {
    const { editionId, variantId, renditionId } = r.coordinates;
    if (!selection.for && editionId !== (renditionId === "root" ? "default" : renditionId)) {
      throw new Error("Ambiguous edition size for " + renditionId);
    }
    const edition = definition.editions?.[editionId];
    const size = Object.freeze({ ...r.canvas });
    const data = freezeData(r.data);
    const selected = Object.freeze({
      ...definition, render: edition?.render ?? definition.render, sample: data,
      config: Object.freeze({ ...definition.config, ...size, ...(r.fps ? { fps: r.fps } : {}) }),
    }) as DeterministicMediaValue;
    return Object.freeze({ media: selected, editionId, variantId, renditionId, format: r.format, size, data,
      ...(r.stillFrame ? { seconds: parseRuntimeAt(r.stillFrame.at, r.fps ?? definition.config?.fps ?? 30) } : {}),
    });
  }));
  return Object.freeze({ kind: "superimg.outputs" as const, media: definition, options, targets: outputs,
    [Symbol.iterator]() { return outputs[Symbol.iterator](); } });
}

export function verify(input: OutputPlan, options?: VerifyOptions): OutputVerification;
export function verify<M extends Reviewable>(input: M, options?: VerifyOptions<NoInfer<ReviewData<M>>>): VerifyReport;
export function verify(input: OutputPlan | Reviewable, options: VerifyOptions = {}): OutputVerification | VerifyReport {
  if ("kind" in input && input.kind === "superimg.outputs") {
    const results = input.targets.map(target => ({
      target, report: verifyOne(target.media, { ...options, size: target.size, data: target.data,
        ...(options.times === undefined && target.seconds !== undefined ? { times: [target.seconds] } : {}) }),
    }));
    return { ok: results.every(row => row.report.ok), results };
  }
  return verifyOne(input, options);
}
