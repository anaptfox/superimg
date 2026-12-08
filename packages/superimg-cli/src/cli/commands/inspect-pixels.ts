import { basename, dirname, join, relative, resolve, sep } from "node:path";
import sharp, { type OverlayOptions } from "sharp";
import { encodeCompactPng, writeFileAtomic } from "@superimg/node/internal";
import { normalizeCues, resolveRuntimeTemplateInfo } from "@superimg/core";
import { prepareRuntimeReport, render } from "@foxworth/superimg/internal/runtime-kernel";
import { applyDestinationTarget, evaluatePreparedSourceIR } from "@foxworth/superimg-node/source/advanced";
import { loadCascadingConfig } from "@foxworth/superimg-node/project-tools";
import { loadProjectConfig } from "@foxworth/superimg-node/config";
import {
  analyzeColdReadFrame,
  renderQaStrip,
  selectSemanticStripBeats,
  type QaSafeArea,
  type QaStripBeat,
} from "@foxworth/superimg-node/review/advanced";
import type { JsonObject } from "@superimg/types";
import { commandResult } from "../utils/command-result.js";
import { findProjectRoot } from "../utils/find-project-root.js";
import { loadDataInput } from "../utils/data-loader.js";
import { resolveAtSample, type AtClock, type AtSample } from "../utils/inspect-at.js";
import { blendGhost, changedImage, decodeFrame, encodeFrame, measurePixels, modalBackground, parseBackground, type PixelFrame, type PixelMetrics, type PixelRect } from "../utils/inspect-pixels.js";
import { inspectUsage, validateRect, type PixelInspection } from "../utils/inspect-selection.js";
import { derivePhasesFromIR } from "../utils/ir-phases.js";
import { createCliValueRuntime } from "../utils/media-interactions.js";
import { resolveTemplatePath } from "../utils/resolve-template.js";
import { loadCliMediaValue, prepareCliMediaSource } from "../utils/runtime-source.js";

interface OutputOptions {
  output?: string;
  data?: string;
  entry?: string;
  variant?: string;
  edition?: string;
  for?: string;
  csv?: boolean;
  json?: boolean;
}

type CapturePng = (frame: number) => Promise<Uint8Array>;
type CapturePixels = (frame: number) => Promise<PixelFrame>;
type Canvas = { width: number; height: number };

function frameRange(from: AtSample | undefined, to: AtSample | undefined, config: AtClock) {
  const start = from === undefined ? 0 : resolveAtSample(from, config).frame;
  const end = to === undefined ? config.totalFrames - 1 : resolveAtSample(to, config).frame;
  if (start > end) throw inspectUsage("--from must resolve to a frame at or before --to");
  return { start, end };
}

async function captureStrip(config: Canvas, start: number, end: number, step: number, cols: number, capture: CapturePng) {
  const count = Math.floor((end - start) / step) + 1;
  const columns = Math.min(cols, count);
  const rows = Math.ceil(count / columns);
  const scale = Math.min(1, 480 / config.width, 480 / config.height);
  const thumbWidth = Math.max(1, Math.round(config.width * scale));
  const thumbHeight = Math.max(1, Math.round(config.height * scale));
  const cellWidth = Math.max(thumbWidth, 24 + String(end).length * 9);
  const cellHeight = thumbHeight + 22;
  const gap = 8;
  const width = gap + columns * (cellWidth + gap);
  const height = gap + rows * (cellHeight + gap);
  if (width > 16384 || height > 16384 || width * height > 48_000_000) {
    throw inspectUsage("Strip is too large. Narrow the range, increase --step, or adjust --cols");
  }

  const frames: number[] = [];
  for (let frame = start; frame <= end; frame += step) {
    frames.push(frame);
  }
  const capturedFrames: Uint8Array[] = [];
  for (const frame of frames) {
    capturedFrames.push(await capture(frame));
  }
  const tileLayers = await Promise.all(
    frames.map(async (frame, index): Promise<OverlayOptions[]> => {
      const left = gap + (index % columns) * (cellWidth + gap);
      const top = gap + Math.floor(index / columns) * (cellHeight + gap);
      const resized = await sharp(capturedFrames[index]!)
        .resize(thumbWidth, thumbHeight, { fit: "fill" })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const label = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${cellWidth}" height="22"><text x="0" y="16" font-family="sans-serif" font-size="14" fill="white">f:${frame}</text></svg>`);
      return [
        {
          input: resized.data,
          raw: {
            width: resized.info.width,
            height: resized.info.height,
            channels: resized.info.channels,
          },
          left,
          top,
        },
        { input: label, left, top: top + thumbHeight },
      ];
    }),
  );

  const { data, info } = await sharp({ create: { width, height, channels: 4, background: "#111318" } })
    .composite(tileLayers.flat())
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const png = await encodeCompactPng(data, info.width, info.height);
  return { png, frames, columns };
}

type FrameMetrics = PixelMetrics & { frame: number; seconds: number; regions: PixelMetrics[] };

function summarizeMotion(frames: readonly FrameMetrics[], select: (sample: FrameMetrics) => PixelMetrics) {
  let changedTotal = 0;
  let compared = 0;
  let inkTotal = 0;
  let inkCompared = 0;
  let worst: { frame: number; changedPercent: number } | null = null;
  for (const sample of frames) {
    const metric = select(sample);
    if (metric.changedPercent !== null) {
      changedTotal += metric.changedPercent;
      compared++;
      if (worst === null || metric.changedPercent > worst.changedPercent) {
        worst = { frame: sample.frame, changedPercent: metric.changedPercent };
      }
    }
    if (metric.inkMovedPercent !== null) {
      inkTotal += metric.inkMovedPercent;
      inkCompared++;
    }
  }
  return {
    comparedFrames: compared,
    meanChangedPercent: compared === 0 ? null : changedTotal / compared,
    meanInkMovedPercent: inkCompared === 0 ? null : inkTotal / inkCompared,
    worst,
  };
}

function percent(value: number | null) {
  return value === null ? "n/a" : `${value.toFixed(2)}%`;
}

function printMotionSummary(label: string, summary: ReturnType<typeof summarizeMotion>) {
  const worst = summary.worst ? ` · worst f:${summary.worst.frame} (${percent(summary.worst.changedPercent)})` : "";
  console.log(`${label} · mean changed ${percent(summary.meanChangedPercent)} · mean ink moved ${percent(summary.meanInkMovedPercent)}${worst}`);
}

async function inspectMotion(
  selection: Extract<PixelInspection, { mode: "motion" }>,
  options: OutputOptions,
  base: object,
  config: AtClock & Canvas,
  capture: CapturePixels,
  background: number | undefined,
) {
  const { start, end } = frameRange(selection.from, selection.to, config);
  const { regions, threshold } = selection;
  for (const region of regions) validateRect("region", region, config.width, config.height);
  let previous = start > 0 ? await capture(start - 1) : undefined;
  const frames: FrameMetrics[] = [];
  for (let frame = start; frame <= end; frame++) {
    const current = await capture(frame);
    const bg = background ?? modalBackground(current);
    frames.push({
      frame, seconds: frame / config.fps,
      ...measurePixels(current, previous, threshold, bg),
      regions: regions.map(region => measurePixels(current, previous, threshold, background ?? modalBackground(current, region), region)),
    });
    previous = current;
  }
  const summary = summarizeMotion(frames, frame => frame);
  const regionSummaries = regions.map((region, index) => ({ region, ...summarizeMotion(frames, frame => frame.regions[index]!) }));
  if (options.json) {
    console.log(JSON.stringify(commandResult({ ...base, threshold, background: selection.bg ?? "modal", frames, summary, regions: regionSummaries })));
  } else if (options.csv) {
    console.log("frame,seconds,region,x,y,width,height,changedPixels,changedPercent,inkPixels,inkMovedPercent");
    const row = (sample: FrameMetrics, name: string, rect: PixelRect, metrics: PixelMetrics) =>
      console.log([sample.frame, sample.seconds, name, rect.x, rect.y, rect.width, rect.height, metrics.changedPixels, metrics.changedPercent, metrics.inkPixels, metrics.inkMovedPercent].join(","));
    for (const sample of frames) {
      row(sample, "full", { x: 0, y: 0, width: config.width, height: config.height }, sample);
      for (const [index, region] of regions.entries()) row(sample, String(index + 1), region, sample.regions[index]!);
    }
  } else {
    printMotionSummary(`${frames.length} frames at ${config.width}×${config.height}`, summary);
    for (const result of regionSummaries) {
      const { x, y, width, height } = result.region;
      printMotionSummary(`Region ${x},${y},${width},${height}`, result);
    }
  }
}

export async function inspectPixels(templateArg: string, selection: PixelInspection, options: OutputOptions): Promise<void> {
  let background: number | undefined;
  if (selection.mode === "motion" && selection.bg !== undefined) {
    try { background = await parseBackground(selection.bg); }
    catch { throw inspectUsage(`--bg expects a color, got ${JSON.stringify(selection.bg)}`); }
  }

  const template = resolveTemplatePath(templateArg);
  const preparedSource = await prepareCliMediaSource(template);
  const descriptor = preparedSource.descriptor;
  if (descriptor.kind === "collection" && descriptor.entries.kind === "provider") {
    throw Object.assign(new Error("Pixel inspection requires deterministic media or a static collection entry"), { code: "UNSUPPORTED_SELECTION" });
  }
  const { loaded, edition } = applyDestinationTarget(await loadCliMediaValue(template, { preparedSource }), options.for, options.edition);
  const media = loaded.value;
  if (media.kind === "interactive") {
    throw Object.assign(new Error("Interactive media is host-driven and cannot produce deterministic pixel inspection"), { code: "INTERACTIVE_ARTIFACT_UNSUPPORTED" });
  }

  const data = options.data === undefined ? undefined : await loadDataInput(options.data, dirname(template));
  if (options.data !== undefined && (!data || typeof data !== "object" || Array.isArray(data))) {
    throw Object.assign(new Error("--data for inspect must be a single object"), { code: "INVALID_DATA" });
  }
  const entryId = options.entry ?? loaded.snapshot?.entries[0]?.id;
  const renderSelection = {
    providers: "skip" as const,
    ...(entryId === undefined ? {} : { entryId }),
    ...(data === undefined ? {} : { data: data as JsonObject }),
    ...(options.variant === undefined ? {} : { variantId: options.variant }),
    ...(edition === undefined ? {} : { editionId: edition }),
  };
  const runtime = createCliValueRuntime();
  try {
    const prepared = await prepareRuntimeReport(runtime, media, renderSelection);
    const resolved = prepared.analysis.selections[0];
    if (prepared.analysis.selections.length !== 1 || resolved === undefined) {
      throw Object.assign(new Error(prepared.analysis.findings[0]?.message ?? "Pixel inspection requires exactly one media selection"), { code: prepared.analysis.findings[0]?.code ?? "UNSUPPORTED_SELECTION" });
    }
    const { width, height, duration, fps, totalFrames } = resolveRuntimeTemplateInfo(resolved.media, { data: resolved.data });
    const config = { width, height, duration, fps, totalFrames };
    const base = { mode: selection.mode, template, config, coordinates: resolved.coordinates };
    const capture: CapturePng = async frame => (await render(runtime, media, {
      ...renderSelection,
      as: "png",
      at: `${frame}f`,
      // Match authored pixel coordinates. The native SVG lane already uses DPR 1.
      ...(resolved.media.medium === "svg" ? {} : { encoding: { capture: { dpr: 1 } } }),
    }, prepared)).bytes();
    const pixels: CapturePixels = async frame => {
      const result = await decodeFrame(await capture(frame));
      if (result.width !== width || result.height !== height) {
        throw new Error(`Frame ${frame} was ${result.width}×${result.height}, expected ${width}×${height}`);
      }
      return result;
    };

    if (selection.mode === "motion") {
      await inspectMotion(selection, options, base, config, pixels, background);
      return;
    }

    const projectRoot = (() => {
      try { return findProjectRoot(dirname(template)); } catch { return dirname(template); }
    })();
    const loadedProjectConfig = await loadProjectConfig(projectRoot);
    const relFromRoot = relative(projectRoot, template).split(sep).join("/").replace(/\.media\.[^.]+$/i, "");
    const outDir = options.output
      ? resolve(options.output)
      : join(projectRoot, loadedProjectConfig.config.stateDir ?? ".superimg", "inspect", relFromRoot.replace(/^\/+/, ""));
    const stem = basename(template).replace(/\.media\.[^.]+$/i, "");
    async function publish(name: string, png: Uint8Array, description: string, details: object) {
      const pngPath = join(outDir, `${stem}-${name}.png`);
      await writeFileAtomic(pngPath, png);
      if (options.json) console.log(JSON.stringify(commandResult({ ...base, ...details, pngPath })));
      else console.log(`${pngPath}\n${description}`);
    }

    if (selection.mode === "strip") {
      const cascading = await loadCascadingConfig(template, projectRoot);
      const stripCfg = loadedProjectConfig.config.review?.strip;
      const resolvedSafeArea: QaSafeArea | undefined =
        selection.safeZone || (selection.qa && stripCfg?.safeZoneOverlay !== false)
          ? (cascading.safeArea ?? loadedProjectConfig.config.defaults?.safeArea)
          : undefined;

      // Extract semantic cues from `resolve().cues` (e.g. Fireside film() shot/speech marks)
      // and director phases when semantic sampling is requested.
      let beats: QaStripBeat[];
      if (selection.sample === "uniform" && selection.from && selection.to) {
        const { start, end } = frameRange(selection.from, selection.to, config);
        beats = [];
        for (let frame = start; frame <= end; frame += selection.step) {
          beats.push({ frame, seconds: frame / config.fps, label: `f:${frame}`, kind: "uniform" });
        }
      } else {
        const cues = selection.sample === "auto" || selection.sample === "cues"
          ? normalizeCues(resolved.preparedResolve?.resolved?.cues ?? [], fps, duration)
              .map((cue) => ({ id: cue.id, still: cue.stillSeconds }))
          : [];
        let phases: { name: string; startSec: number; endSec: number }[] = [];
        if ((selection.sample === "auto" && cues.length === 0) || selection.sample === "phases") {
          try {
            const irEval = await evaluatePreparedSourceIR({
              loaded,
              preparedReport: prepared,
              ...(renderSelection.data ? { data: renderSelection.data } : {}),
              ...(entryId ? { entry: entryId } : {}),
              ...(options.variant ? { variant: options.variant } : {}),
              ...(edition ? { edition } : {}),
            });
            phases = irEval.ir ? derivePhasesFromIR(irEval.ir).allPhases : [];
          } catch {
            // Fall back cleanly to uniform sampling.
          }
        }
        beats = selectSemanticStripBeats({
          clock: { fps, duration, totalFrames },
          cues,
          phases,
          maxBeats: selection.maxBeats,
        });
      }

      if (selection.qa) {
        const captured: { beat: QaStripBeat; png: Uint8Array }[] = [];
        for (const beat of beats) {
          captured.push({ beat, png: await capture(beat.frame) });
        }
        const coldFrame = stripCfg?.coldReadFrame ?? 0;
        if (!Number.isInteger(coldFrame) || coldFrame < 0 || coldFrame >= totalFrames) {
          throw inspectUsage(`coldReadFrame must be an integer between 0 and ${totalFrames - 1}`);
        }
        const coldPng = captured.find((c) => c.beat.frame === coldFrame)?.png ?? await capture(coldFrame);
        const coldRead = await analyzeColdReadFrame(coldPng, coldFrame);
        const primaryWidth = stripCfg?.scales?.[0] ?? 540;
        const thumbWidth = stripCfg?.scales?.[1] ?? 180;
        const greyscale = stripCfg?.greyscale !== false;
        const { png, columns } = await renderQaStrip({
          canvas: config,
          beats: captured,
          options: {
            primaryWidth,
            thumbWidth,
            greyscale,
            cols: selection.cols,
            ...(resolvedSafeArea ? { safeArea: resolvedSafeArea } : {}),
          },
        });
        const coldSummary = coldRead
          ? ` · cold-read f:${coldRead.frame} range=${coldRead.dynamicRange} σ=${coldRead.lumaStdDev}${coldRead.findings.length ? ` (${coldRead.findings.map((f) => f.code).join(",")})` : ""}`
          : "";
        await publish(
          `qa-strip-${beats[0]?.frame ?? 0}-${beats.at(-1)?.frame ?? 0}`,
          png,
          `${beats.length} QA beats (${primaryWidth}px + ${thumbWidth}px${greyscale ? ` + ${thumbWidth}px greyscale` : ""}) · ${columns} columns${coldSummary}`,
          {
            qa: true,
            sample: selection.sample,
            beats,
            frames: beats.map((b) => b.frame),
            columns,
            ...(coldRead ? { coldRead } : {}),
          },
        );
        return;
      }

      const start = beats[0]?.frame ?? 0;
      const end = beats.at(-1)?.frame ?? 0;
      if (selection.sample === "uniform" && selection.from && selection.to) {
        const { png, frames, columns } = await captureStrip(config, start, end, selection.step, selection.cols, capture);
        await publish(`strip-${start}-${end}`, png, `${frames.length} frames · f:${start}–f:${frames.at(-1)} · ${columns} columns`, { frames, columns, step: selection.step });
        return;
      }
      // Semantic non-QA labeled grid using sharp tiles
      const captured: { beat: QaStripBeat; png: Uint8Array }[] = [];
      for (const beat of beats) captured.push({ beat, png: await capture(beat.frame) });
      const { png, columns } = await renderQaStrip({
        canvas: config,
        beats: captured,
        options: { primaryWidth: 480, thumbWidth: 160, greyscale: false, cols: selection.cols },
      });
      await publish(`strip-${start}-${end}`, png, `${beats.length} semantic beats · f:${start}–f:${end} · ${columns} columns`, { sample: selection.sample, beats, frames: beats.map((b) => b.frame), columns });
      return;
    }

    const at = resolveAtSample(selection.at, config);
    const { frame } = at;
    if (selection.mode === "still") {
      const { crop } = selection;
      if (crop) validateRect("crop", crop, width, height);
      const source = await capture(frame);
      let png: Uint8Array = source;
      if (crop) {
        const cropped = await sharp(source)
          .extract({ left: crop.x, top: crop.y, width: crop.width, height: crop.height })
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
        png = await encodeCompactPng(cropped.data, cropped.info.width, cropped.info.height);
      }
      const outputSize = crop ? { width: crop.width, height: crop.height } : { width, height };
      await publish(`still-${frame}`, png, `f:${frame} · ${outputSize.width}×${outputSize.height}`, { at, outputSize, ...(crop ? { crop } : {}) });
    } else if (selection.mode === "changed") {
      const current = await pixels(frame);
      const previous = frame === 0 ? undefined : await pixels(frame - 1);
      const { image, changedPercent, changedPixels } = changedImage(current, previous, selection.threshold);
      const description = previous === undefined ? "no previous frame" : `${percent(changedPercent)} changed`;
      await publish(`changed-${frame}`, await encodeFrame(image), `f:${frame} · ${description}`, { at, threshold: selection.threshold, changedPercent, changedPixels });
    } else {
      const image = await pixels(frame);
      const ghosts = Math.min(frame, selection.ghosts);
      let totalWeight = 1;
      let ghostWeight = 0.35;
      for (let lag = 1; lag <= ghosts; lag++) {
        totalWeight += ghostWeight;
        blendGhost(image, await pixels(frame - lag), ghostWeight / totalWeight);
        ghostWeight /= 2;
      }
      await publish(`onion-${frame}`, await encodeFrame(image), `f:${frame} · ${ghosts} earlier frames`, { at, ghosts });
    }
  } finally {
    await runtime.dispose();
  }
}
