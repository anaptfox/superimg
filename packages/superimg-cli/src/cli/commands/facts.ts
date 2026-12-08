import { readFile } from "node:fs/promises";
import { createPreparedStdlibForTemplate, parseDuration } from "@superimg/core";
import { prepareRuntimeCompositionMedia } from "@superimg/core/runtime";
import { renderTemplateFrame } from "@superimg/core/testing";
import { metricFonts, prepareRuntimeResources } from "@superimg/node/runtime";
import type { AnyTemplateModule, FactValue, MediaFacts } from "@superimg/types";
import { prepareRuntimeReport, type PreparedRuntimeReport } from "@foxworth/superimg/internal/runtime-kernel";
import { commandResult } from "../utils/command-result.js";
import { createCliValueRuntime } from "../utils/media-interactions.js";
import { resolveTemplatePathOrSole } from "../utils/resolve-template.js";
import { loadCliMediaValue, prepareCliMediaSource } from "../utils/runtime-source.js";

type FrameRange = { start: number; end: number };
type Summary = { count: number; min: number; max: number; mean: number };

function parseFrameRange(raw: string): FrameRange {
  const match = /^(\d+)\.\.(\d+)$/.exec(raw);
  if (!match) throw new Error("--frames expects an inclusive range such as 0..23");
  const start = Number(match[1]);
  const end = Number(match[2]);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end) {
    throw new Error("Frame range must contain ascending non-negative safe integers");
  }
  return { start, end };
}

function validateFact(key: string, value: unknown): asserts value is FactValue {
  if (typeof key !== "string" || !key || !(typeof value === "string" || typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value)))) {
    throw new TypeError(`Invalid fact ${JSON.stringify(key)}: expected a non-empty key and a finite number, string, or boolean`);
  }
}

function readDeclared(value: unknown): MediaFacts {
  if (!isRecord(value)) throw new TypeError("facts() must return a record");
  return Object.fromEntries(Object.entries(value).map(([key, fact]) => {
    validateFact(key, fact);
    return [key, fact];
  }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function collectFacts(prepared: PreparedRuntimeReport, requestedRange?: FrameRange) {
  const [selection] = prepared.analysis.selections;
  if (!selection || prepared.analysis.selections.length !== 1) {
    throw new Error("Frame facts require one deterministic media projection");
  }
  const authored = selection.media;
  const fps = authored.config?.fps ?? 30;
  const composition = await prepareRuntimeCompositionMedia(authored, selection.data, {
    fps,
    size: { width: authored.config?.width ?? 1920, height: authored.config?.height ?? 1080 },
  });
  const { media, data } = composition ?? selection;
  const { coordinates } = selection;
  const template = media as unknown as AnyTemplateModule;
  const config = media.config;
  const duration = media.animated ? parseDuration(config?.duration, "duration", fps) : 0;
  const totalFrames = media.composition?.schedule.totalFrames ?? Math.max(1, Math.ceil(duration * fps));
  const loop = config?.temporal === "loop";
  const range = requestedRange ?? { start: 0, end: totalFrames - 1 };
  if (!Number.isSafeInteger(totalFrames) || range.end >= totalFrames) {
    throw new RangeError(`Fact frame range ends at ${range.end} but media has ${totalFrames} frames`);
  }

  const declared = authored.facts === undefined ? {} : readDeclared(authored.facts());
  const preparedStdlib = await createPreparedStdlibForTemplate(template);
  const resources = await prepareRuntimeResources(media, globalThis.fetch);
  const failure = resources.findings.find(finding => finding.severity === "error");
  if (failure) throw Object.assign(new Error(failure.message), { code: failure.code });
  const fonts = metricFonts(resources);
  const assets = resources.assetMetadata;
  const urls = resources.assetUrls;
  const assetResolver = (name: string) => urls[name] ?? name;
  const frames: { frame: number; values: MediaFacts }[] = [];
  const summary = new Map<string, Summary>();
  for (let frame = range.start; frame <= range.end; frame++) {
    const values = new Map<string, FactValue>();
    renderTemplateFrame({
      template, frame, fps, durationSeconds: duration, totalFrames, data, preparedStdlib,
      composite: false, assets, assetResolver, fonts,
      onReport(key, value) {
        validateFact(key, value);
        values.set(key, value);
      },
    });
    for (const [key, value] of values) {
      if (typeof value !== "number") continue;
      const previous = summary.get(key);
      if (previous === undefined) {
        summary.set(key, { count: 1, min: value, max: value, mean: value });
      } else {
        const count = previous.count + 1;
        summary.set(key, {
          count,
          min: Math.min(previous.min, value),
          max: Math.max(previous.max, value),
          mean: previous.mean * (previous.count / count) + value / count,
        });
      }
    }
    frames.push({ frame, values: Object.fromEntries(values) });
  }

  return { schemaVersion: 1, coordinates, fps, totalFrames, loop, range, declared, frames, summary: Object.fromEntries(summary) };
}

export async function factsCommand(
  template: string,
  options: { json?: boolean; frames?: string; variant?: string; edition?: string; entry?: string },
): Promise<void> {
  const range = options.frames === undefined ? undefined : parseFrameRange(options.frames);
  const path = resolveTemplatePathOrSole(template);
  const preparedSource = await prepareCliMediaSource(path);
  if (preparedSource.descriptor.kind === "collection" &&
      preparedSource.descriptor.entries.kind === "provider") {
    throw new Error("Frame facts require a static collection");
  }
  const loaded = await loadCliMediaValue(path, { preparedSource });
  const runtime = createCliValueRuntime();
  try {
    const prepared = await prepareRuntimeReport(runtime, loaded.value, {
      providers: "skip",
      ...(options.variant === undefined ? {} : { variantId: options.variant }),
      ...(options.edition === undefined ? {} : { editionId: options.edition }),
      ...(options.entry === undefined ? {} : { entryId: options.entry }),
    });
    const result = await collectFacts(prepared, range);
    if (options.json) {
      console.log(JSON.stringify(commandResult(result), null, 2));
    } else {
      console.log(`Frames ${result.range.start}..${result.range.end} at ${result.fps} fps`);
      console.log(`Declared: ${JSON.stringify(result.declared)}`);
      for (const { frame, values } of result.frames) console.log(`${frame}: ${JSON.stringify(values)}`);
      console.log(`Summary: ${JSON.stringify(result.summary)}`);
    }
  } finally {
    await runtime.dispose();
  }
}

export async function compareFacts(
  prepared: PreparedRuntimeReport,
  path: string,
  tolerance: number,
): Promise<string | undefined> {
  const expected: unknown = JSON.parse(await readFile(path, "utf8"));
  if (!isRecord(expected) || expected.schemaVersion !== 1 || !isRecord(expected.range)) {
    throw new Error("Expected a schema-1 snapshot from superimg facts --json");
  }
  const { start, end } = expected.range;
  if (typeof start !== "number" || typeof end !== "number") {
    throw new Error("Fact snapshot requires a numeric frame range");
  }
  const range = parseFrameRange(`${start}..${end}`);
  const actual = await collectFacts(prepared, range);
  for (const key of ["coordinates", "fps", "totalFrames", "loop", "range", "declared", "frames", "summary"] as const) {
    const drift = firstDrift(expected[key], actual[key], key, tolerance);
    if (drift) return drift;
  }
  return undefined;
}

function firstDrift(expected: unknown, actual: unknown, path: string, tolerance: number): string | undefined {
  if (Object.is(expected, actual)) return;
  if (typeof expected === "number" && typeof actual === "number" &&
      /^(declared\.|frames\.\d+\.values\.|summary\..*\.(min|max|mean)$)/.test(path) &&
      Math.abs(expected - actual) <= tolerance) return;
  if ((isRecord(expected) && isRecord(actual)) || (Array.isArray(expected) && Array.isArray(actual))) {
    const want = Object.fromEntries(Object.entries(expected));
    const got = Object.fromEntries(Object.entries(actual));
    for (const key of new Set([...Object.keys(want), ...Object.keys(got)])) {
      const drift = firstDrift(
        Object.hasOwn(want, key) ? want[key] : undefined,
        Object.hasOwn(got, key) ? got[key] : undefined,
        `${path}.${key}`,
        tolerance,
      );
      if (drift) return drift;
    }
    return;
  }
  return `${path} expected ${JSON.stringify(expected) ?? "missing"}, got ${JSON.stringify(actual) ?? "missing"}`;
}
