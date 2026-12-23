// A single deterministic definition, expanded by the same planner used by export.
import type { DeterministicMediaValue, ExportOptions, ExportTarget, JsonObject, OutputFormat } from "@superimg/types";
import { parseRuntimeAt } from "./semantic.js";
import { planMediaExport } from "../export/planner.js";
import { renderToHtml } from "../edge.js";
import { computeTotalFrames } from "../shared/frame-clock.js";
import { parseDuration } from "../shared/utils.js";
import { verify as verifyOne, type Reviewable, type ReviewData, type VerifyOptions, type VerifyReport } from "../critique/craft-review.js";

export interface OutputSelection {
  readonly data?: Record<string, unknown>;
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

export interface ChangedRange { readonly from: number; readonly until: number }
export interface ChangedRangeGap { readonly frame?: number; readonly reason: string }
export interface ChangedRangesOptions { readonly mapFrame?: (beforeFrame: number, before: PlannedOutput, after: PlannedOutput) => number }
export interface ChangedRendition {
  readonly key: string;
  readonly evidence: "rendered-html";
  readonly planned: number | null;
  readonly observed: number;
  readonly ranges: readonly ChangedRange[];
  readonly gaps: readonly ChangedRangeGap[];
}
export interface ChangedRangesReport { readonly renditions: readonly ChangedRendition[] }

/** Compare exhaustive, frame-aligned HTML observations for matching planned outputs. */
export function changedRanges(before: OutputPlan, after: OutputPlan, options: ChangedRangesOptions = {}): ChangedRangesReport {
  const index = (plan: OutputPlan) => new Map(plan.targets.map(t => [JSON.stringify([t.editionId, t.variantId, t.renditionId]), t]));
  const a = index(before), b = index(after);
  if (a.size !== before.targets.length || b.size !== after.targets.length) throw new Error("Duplicate rendition");
  const renditions = [...new Set([...a.keys(), ...b.keys()])].map(key => {
    const x = a.get(key), y = b.get(key);
    const ranges: ChangedRange[] = [], gaps: ChangedRangeGap[] = [];
    const row = { key, evidence: "rendered-html" as const, planned: null as number | null, observed: 0, ranges, gaps };
    if (!x || !y) { gaps.push({reason:"missing rendition"}); return row; }
    const clock = (t: PlannedOutput) => {
      if (!t.media.animated || t.seconds !== undefined) return;
      const schedule = t.media.composition?.schedule;
      const fps = t.media.config?.fps ?? schedule?.fps;
      if (!(typeof fps === "number" && Number.isFinite(fps) && fps > 0)) return;
      if (t.media.config?.duration === undefined && !schedule) return;
      let durationSeconds: number;
      try {
        durationSeconds = parseDuration(t.media.config?.duration, "duration", fps);
      } catch {
        return;
      }
      if (!(Number.isFinite(durationSeconds) && durationSeconds > 0)) return;
      const totalFrames = schedule?.totalFrames ?? computeTotalFrames(durationSeconds, fps);
      if (!(Number.isSafeInteger(totalFrames) && totalFrames > 0)) return;
      if (schedule && (fps !== schedule.fps || Math.abs(durationSeconds * fps - totalFrames) > 1e-7)) return;
      return { count: totalFrames, key: [totalFrames, fps, t.size.width, t.size.height].join(":") };
    };
    const c=clock(x), d=clock(y);
    if(!c||!d){gaps.push({reason:"unsupported clock"});return row;}
    if(c.key!==d.key){gaps.push({reason:"clock or size mismatch"});return row;}
    const count=c.count; row.planned=count;
    for(let frame=0;frame<count;frame++) try {
      const mapped=options.mapFrame?.(frame,x,y) ?? frame;
      if (!Number.isSafeInteger(mapped) || mapped < 0 || mapped >= count) { gaps.push({frame,reason:"mapped frame outside comparable clock"}); continue; }
      const p=renderToHtml({template:x.media,width:x.size.width,height:x.size.height,data:x.data,frame}), q=renderToHtml({template:y.media,width:y.size.width,height:y.size.height,data:y.data,frame:mapped});
      if(typeof p!=="string"||typeof q!=="string")throw new Error("unsupported surface");
      row.observed++;
      if(p!==q){const last=ranges.at(-1);if(last?.until===frame)ranges[ranges.length-1]={from:last.from,until:frame+1};else ranges.push({from:frame,until:frame+1});}
    } catch(e) { gaps.push({frame,reason:e instanceof Error?e.message:String(e)}); }
    return row;
  });
  return {renditions};
}

function freezeData<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) freezeData(item);
    Object.freeze(value);
  }
  return value;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function planOutputs(media: DeterministicMediaValue, selection: OutputSelection = {}): OutputPlan {
  if (media.kind !== "media") throw new TypeError("Plan a single deterministic definition");
  if (selection.for && (selection.editions || selection.format)) throw new TypeError("Choose exact targets or editions");
  if (selection.variants === undefined && Object.keys(media.variants ?? {}).length > 1) {
    throw new TypeError("Select variants explicitly when more than one is declared");
  }
  if (selection.data !== undefined && !isPlainObject(selection.data)) {
    throw new TypeError("Selection data must be a plain object");
  }
  const variantIds = Object.freeze([...(selection.variants ?? ["default"])]);
  if (!variantIds.length) throw new RangeError("Select at least one variant");
  if (selection.editions !== undefined && selection.editions.length === 0) {
    throw new RangeError("Select at least one edition");
  }
  const plannedData = selection.data !== undefined ? freezeData(structuredClone(selection.data)) : undefined;
  // Detach mutable author data. Keep renderer closures and frozen resource handles intact.
  const definition = Object.freeze({
    ...media,
    config: Object.freeze({ ...media.config }),
    sample: freezeData(structuredClone(media.sample ?? {})),
    variants: freezeData(structuredClone(media.variants ?? {})),
    editions: Object.freeze(Object.fromEntries(Object.entries(media.editions ?? {}).map(([id, value]) =>
      [id, value && typeof value === "object"
        ? Object.freeze({
            ...value,
            ...(value.size && typeof value.size === "object" ? { size: Object.freeze({ ...value.size }) } : {}),
          })
        : value]))),
  }) as DeterministicMediaValue;
  const seenEditions = new Set<string>();
  const targets = selection.for ? freezeData(structuredClone(selection.for)) :
    Object.freeze((selection.editions ?? ["root"]).map(id => {
      if (typeof id !== "string" || !id.trim()) throw new RangeError("Unknown edition " + String(id));
      if (id === "root" && Object.prototype.hasOwnProperty.call(definition.editions ?? {}, "root")) {
        throw new RangeError('Edition "root" is reserved');
      }
      const base = id === "root" || id === "default";
      const edition = base
        ? undefined
        : Object.prototype.hasOwnProperty.call(definition.editions ?? {}, id)
          ? definition.editions?.[id]
          : undefined;
      if (!base && !edition?.size) throw new RangeError("Unknown edition " + id);
      const editionId = base ? "default" : id;
      const folded = editionId.normalize("NFC").toLocaleLowerCase("en-US");
      if (seenEditions.has(folded)) throw new RangeError("Duplicate edition " + id);
      seenEditions.add(folded);
      return Object.freeze({
        id,
        editionId,
        width: edition?.size.width ?? definition.config?.width ?? 1920,
        height: edition?.size.height ?? definition.config?.height ?? 1080,
        format: selection.format ?? definition.fallbackFormat,
      });
    }));
  const options = Object.freeze({
    for: targets,
    variantIds,
    ...(plannedData !== undefined ? { data: plannedData as JsonObject } : {}),
    ...(selection.at !== undefined ? { at: selection.at } : {}),
  });
  const plannerDefinition = plannedData === undefined
    ? definition
    : Object.freeze({
        ...definition,
        sample: freezeData({ ...(definition.sample ?? {}), ...plannedData }),
      }) as DeterministicMediaValue;
  const plan = planMediaExport({
    sourceId: "media",
    definition: plannerDefinition,
    selector: { variantIds },
    targets: targets.map(t => typeof t === "string" ? t : { ...t, kind: "custom" as const }),
    ...(selection.at !== undefined ? { stillFrame: { kind: "at", at: selection.at } } : {}),
  });
  const outputs = Object.freeze(plan.renditions.map(r => {
    const { editionId, variantId, renditionId } = r.coordinates;
    if (!selection.for && editionId !== (renditionId === "root" ? "default" : renditionId)) {
      throw new Error("Ambiguous edition size for " + renditionId);
    }
    const edition = editionId === "default" ? undefined : definition.editions?.[editionId];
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
    if (options.pixels && input.targets.some(target => target.seconds !== undefined)) {
      throw new RangeError("Pixel invariants require an animated output. Use inspectPixels for a selected still.");
    }
    const results = input.targets.map(target => ({
      target, report: verifyOne(target.media, { ...options, size: target.size, data: target.data,
        ...(options.times === undefined && target.seconds !== undefined ? { times: [target.seconds] } : {}) }),
    }));
    return { ok: results.every(row => row.report.ok), results };
  }
  return verifyOne(input, options);
}
