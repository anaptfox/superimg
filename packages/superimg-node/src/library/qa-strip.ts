//! First-class Visual QA strip (540px color + 180px color + 180px greyscale),
//! semantic cue/phase auto-sampling, safe-zone overlays, and cold-read Frame 0 checks.

import sharp, { type OverlayOptions } from "sharp";
import { encodeCompactPng } from "./png.js";

export interface QaSafeArea {
  readonly left?: number;
  readonly top?: number;
  readonly right?: number;
  readonly bottom?: number;
}

export interface QaStripBeat {
  readonly frame: number;
  readonly seconds: number;
  readonly label: string;
  readonly kind?: "cold-read" | "cue" | "phase" | "boundary" | "uniform";
}

export interface ColdReadFinding {
  readonly code: "COLD_READ_BLANK_OPEN" | "LOW_SILHOUETTE_CONTRAST";
  readonly severity: "warning" | "error";
  readonly message: string;
  readonly suggestion: string;
  readonly details: Readonly<Record<string, number>>;
}

export interface ColdReadMetrics {
  readonly frame: number;
  readonly lumaMean: number;
  readonly lumaStdDev: number;
  readonly dynamicRange: number;
  readonly edgeEnergy: number;
  readonly findings: readonly ColdReadFinding[];
}

export interface QaStripOptions {
  /** Primary color preview width in px (default: 540). */
  readonly primaryWidth?: number;
  /** Secondary mobile-thumb color & greyscale width in px (default: 180). */
  readonly thumbWidth?: number;
  /** Include 180px greyscale luminance/silhouette check panel (default: true). */
  readonly greyscale?: boolean;
  /** Optional safe area in source canvas pixels to draw as a translucent overlay on the primary panel. */
  readonly safeArea?: QaSafeArea;
  /** Number of beat cards per row (default: 2). */
  readonly cols?: number;
}

export interface SemanticBeatClock {
  readonly fps: number;
  readonly duration: number;
  readonly totalFrames: number;
}

export interface MediaCueLike {
  readonly id?: string;
  readonly kind?: string;
  readonly start?: number;
  readonly end?: number;
  readonly still?: number;
  readonly who?: string;
  readonly text?: string;
}

export interface PhaseLike {
  readonly name: string;
  readonly startSec: number;
  readonly endSec: number;
}

function xmlEscape(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function clampFrame(seconds: number, clock: SemanticBeatClock): number {
  const f = Math.round(seconds * clock.fps);
  return Math.max(0, Math.min(clock.totalFrames - 1, f));
}

/**
 * Automatically select meaningful review beats for a media program:
 * 1. Frame 0 cold-read opener (always included)
 * 2. Semantic cues from `resolve().cues` (e.g. Fireside `film()` shots & speech midpoints using `cue.still` or midpoint)
 * 3. Director phases midpoints (when no explicit cues are present)
 * 4. Evenly spaced uniform fallback beats
 */
export function selectSemanticStripBeats(input: {
  readonly clock: SemanticBeatClock;
  readonly cues?: readonly MediaCueLike[];
  readonly phases?: readonly PhaseLike[];
  readonly maxBeats?: number;
}): QaStripBeat[] {
  const { clock } = input;
  const maxBeats = Math.max(1, Math.min(32, input.maxBeats ?? 16));
  const byFrame = new Map<number, QaStripBeat>();

  const add = (beat: QaStripBeat): void => {
    if (!byFrame.has(beat.frame)) {
      byFrame.set(beat.frame, beat);
    }
  };

  // 1. Always capture Frame 0 for cold-read verification.
  add({ frame: 0, seconds: 0, label: "cold-read", kind: "cold-read" });

  // 2. Semantic cues (e.g. Fireside film() resolve().cues with `still` or midpoint).
  const validCues = (input.cues ?? []).filter(
    (c) =>
      (typeof c.still === "number" && Number.isFinite(c.still)) ||
      (typeof c.start === "number" && Number.isFinite(c.start)),
  );
  for (const cue of validCues) {
    const sampleSec =
      typeof cue.still === "number" && Number.isFinite(cue.still)
        ? cue.still
        : typeof cue.end === "number" && Number.isFinite(cue.end)
          ? (cue.start! + cue.end) / 2
          : cue.start!;
    const frame = clampFrame(sampleSec, clock);
    const labelParts = [cue.id, cue.who, cue.kind].filter((v): v is string => Boolean(v && v.trim()));
    const label = labelParts.length > 0 ? labelParts.slice(0, 2).join(" · ") : `cue@${sampleSec.toFixed(2)}s`;
    add({ frame, seconds: frame / clock.fps, label, kind: "cue" });
  }

  // 3. Director phases when no explicit cues were supplied.
  if (validCues.length === 0 && input.phases && input.phases.length > 0) {
    for (const phase of input.phases) {
      const midSec = (phase.startSec + phase.endSec) / 2;
      const frame = clampFrame(midSec, clock);
      add({ frame, seconds: frame / clock.fps, label: phase.name, kind: "phase" });
    }
  }

  // 4. Uniform fallback when only cold-read exists on a multi-frame video.
  if (byFrame.size <= 1 && clock.totalFrames > 1) {
    const count = Math.min(maxBeats, Math.min(8, clock.totalFrames));
    for (let i = 1; i < count; i++) {
      const frac = i / (count - 1);
      const frame = Math.round(frac * (clock.totalFrames - 1));
      add({ frame, seconds: frame / clock.fps, label: `${Math.round(frac * 100)}%`, kind: "uniform" });
    }
  }

  const ordered = [...byFrame.values()].sort((a, b) => a.frame - b.frame);
  if (maxBeats === 1) return [ordered[0]!];
  if (ordered.length <= maxBeats) return ordered;

  // Bounded down-selection that always keeps first (cold-read) and last beat.
  const selected: QaStripBeat[] = [ordered[0]!];
  const innerCount = maxBeats - 2;
  for (let i = 1; i <= innerCount; i++) {
    const idx = Math.round((i / (innerCount + 1)) * (ordered.length - 1));
    const candidate = ordered[idx]!;
    if (!selected.some((b) => b.frame === candidate.frame)) {
      selected.push(candidate);
    }
  }
  const last = ordered[ordered.length - 1]!;
  if (!selected.some((b) => b.frame === last.frame)) {
    selected.push(last);
  }
  return selected.sort((a, b) => a.frame - b.frame);
}

/**
 * Sample dense transition burst beats (`±windowSeconds` at `burstFps`, default `±0.4s` @ 5fps)
 * around cue/phase boundaries or explicit timestamps for catching mid-motion overlaps.
 */
export function selectTransitionBurstBeats(input: {
  readonly clock: SemanticBeatClock;
  readonly cues?: readonly MediaCueLike[];
  readonly phases?: readonly PhaseLike[];
  /** Explicit transition timestamps in seconds (overrides cue/phase boundary detection). */
  readonly aroundSeconds?: readonly number[];
  /** Half-window around each transition in seconds (default: 0.4, i.e. ±0.4s). */
  readonly windowSeconds?: number;
  /** Sampling rate inside each burst window in fps (default: 5). */
  readonly burstFps?: number;
  /** Maximum total frames across all bursts (default: 32). */
  readonly maxBeats?: number;
}): QaStripBeat[] {
  const { clock } = input;
  const windowSec = Math.max(0.05, input.windowSeconds ?? 0.4);
  const burstFps = Math.max(1, input.burstFps ?? 5);
  const maxBeats = Math.max(1, Math.min(64, input.maxBeats ?? 32));
  const stepSec = 1 / burstFps;

  const anchors: Array<{ readonly sec: number; readonly name: string }> = [];
  if (input.aroundSeconds && input.aroundSeconds.length > 0) {
    for (const sec of input.aroundSeconds) {
      if (Number.isFinite(sec)) anchors.push({ sec, name: `t=${sec.toFixed(2)}s` });
    }
  } else {
    const cues = input.cues ?? [];
    for (const cue of cues) {
      if (typeof cue.start === "number" && Number.isFinite(cue.start) && cue.start > 0.01) {
        anchors.push({ sec: cue.start, name: cue.id?.trim() || `cue@${cue.start.toFixed(2)}s` });
      }
    }
    if (anchors.length === 0 && input.phases && input.phases.length > 0) {
      for (const phase of input.phases) {
        if (Number.isFinite(phase.startSec) && phase.startSec > 0.01) {
          anchors.push({ sec: phase.startSec, name: phase.name });
        }
      }
    }
    if (anchors.length === 0 && clock.duration > 0) {
      // Fall back to interior quarter points when no explicit cues or phases exist.
      const splits = Math.min(3, Math.max(1, Math.floor(clock.duration / 2)));
      for (let i = 1; i <= splits; i += 1) {
        const sec = (clock.duration * i) / (splits + 1);
        anchors.push({ sec, name: `cut-${i}` });
      }
    }
  }

  const byFrame = new Map<number, QaStripBeat>();
  const halfSteps = Math.max(1, Math.round(windowSec * burstFps));
  for (const anchor of anchors) {
    for (let k = -halfSteps; k <= halfSteps; k += 1) {
      const offset = k * stepSec;
      const targetSec = Math.max(0, Math.min(clock.duration, anchor.sec + offset));
      const frame = clampFrame(targetSec, clock);
      if (byFrame.has(frame)) continue;
      const sign = offset >= 0 ? "+" : "";
      byFrame.set(frame, {
        frame,
        seconds: frame / clock.fps,
        label: `${anchor.name} ${sign}${offset.toFixed(2)}s`,
        kind: "boundary",
      });
    }
  }

  if (byFrame.size === 0) {
    byFrame.set(0, { frame: 0, seconds: 0, label: "t=0.00s", kind: "boundary" });
  }

  const ordered = [...byFrame.values()].sort((a, b) => a.frame - b.frame);
  if (ordered.length <= maxBeats) return ordered;
  const selected: QaStripBeat[] = [];
  for (let i = 0; i < maxBeats; i += 1) {
    const idx = Math.round((i / (maxBeats - 1)) * (ordered.length - 1));
    const beat = ordered[idx]!;
    if (!selected.some((b) => b.frame === beat.frame)) selected.push(beat);
  }
  return selected;
}

/**
 * Analyze Frame 0 (cold-read thumbnail) at 180px greyscale to detect blank openers
 * and collapsed value/silhouette contrast.
 */
export async function analyzeColdReadFrame(
  pngBytes: Uint8Array,
  frame = 0,
): Promise<ColdReadMetrics> {
  const { data, info } = await sharp(pngBytes)
    .resize(180, null, { withoutEnlargement: true })
    .flatten({ background: "#0b0e14" })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  const n = w * h;
  if (n === 0) {
    return { frame, lumaMean: 0, lumaStdDev: 0, dynamicRange: 0, edgeEnergy: 0, findings: [] };
  }

  let sum = 0;
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    const v = data[i]!;
    sum += v;
    hist[v]! += 1;
  }
  const mean = sum / n;
  let sqDiff = 0;
  for (let i = 0; i < n; i++) {
    const d = data[i]! - mean;
    sqDiff += d * d;
  }
  const stdDev = Math.sqrt(sqDiff / n);

  // 5th to 95th percentile luma dynamic range
  const p05Target = Math.floor(n * 0.05);
  const p95Target = Math.floor(n * 0.95);
  let acc = 0;
  let p05 = 0;
  let p95 = 255;
  let foundP05 = false;
  for (let v = 0; v < 256; v++) {
    acc += hist[v]!;
    if (!foundP05 && acc >= p05Target) {
      p05 = v;
      foundP05 = true;
    }
    if (acc >= p95Target) {
      p95 = v;
      break;
    }
  }
  const dynamicRange = p95 - p05;

  // Mean gradient magnitude (edge readability at 180px mobile thumb size)
  let edgeSum = 0;
  let edgeCount = 0;
  for (let y = 0; y < h - 1; y++) {
    const row = y * w;
    for (let x = 0; x < w - 1; x++) {
      const idx = row + x;
      const gx = Math.abs(data[idx + 1]! - data[idx]!);
      const gy = Math.abs(data[idx + w]! - data[idx]!);
      edgeSum += gx + gy;
      edgeCount += 1;
    }
  }
  const edgeEnergy = edgeCount > 0 ? edgeSum / edgeCount : 0;

  const findings: ColdReadFinding[] = [];
  if (stdDev < 3.5 && edgeEnergy < 1.5) {
    findings.push({
      code: "COLD_READ_BLANK_OPEN",
      severity: "warning",
      message: `Cold-read frame f:${frame} appears nearly blank/solid (luma σ=${stdDev.toFixed(1)}, range=${dynamicRange})`,
      suggestion: "Open with an immediate visual anchor on frame 0 so feeds/thumbnails don't display a blank frame.",
      details: { frame, lumaMean: Number(mean.toFixed(1)), lumaStdDev: Number(stdDev.toFixed(2)), dynamicRange, edgeEnergy: Number(edgeEnergy.toFixed(2)) },
    });
  } else if (dynamicRange < 28 || stdDev < 12) {
    findings.push({
      code: "LOW_SILHOUETTE_CONTRAST",
      severity: "warning",
      message: `Cold-read frame f:${frame} has low 180px greyscale contrast (range=${dynamicRange}, luma σ=${stdDev.toFixed(1)})`,
      suggestion: "Separate foreground subject value from background so silhouettes read at 180px greyscale.",
      details: { frame, lumaMean: Number(mean.toFixed(1)), lumaStdDev: Number(stdDev.toFixed(2)), dynamicRange, edgeEnergy: Number(edgeEnergy.toFixed(2)) },
    });
  }

  return {
    frame,
    lumaMean: Number(mean.toFixed(2)),
    lumaStdDev: Number(stdDev.toFixed(2)),
    dynamicRange,
    edgeEnergy: Number(edgeEnergy.toFixed(2)),
    findings,
  };
}

/**
 * Render a multi-scale + greyscale QA strip PNG:
 * For each beat card, lays out a primary color preview (default 540px wide) beside
 * stacked 180px color + 180px greyscale mobile-thumb panels and optional safe-zone guides.
 */
export async function renderQaStrip(input: {
  readonly canvas: { readonly width: number; readonly height: number };
  readonly beats: readonly { readonly beat: QaStripBeat; readonly png: Uint8Array }[];
  readonly options?: QaStripOptions;
}): Promise<{ readonly png: Uint8Array; readonly width: number; readonly height: number; readonly columns: number }> {
  const { canvas, beats } = input;
  const primaryW = Math.min(input.options?.primaryWidth ?? 540, canvas.width);
  const primaryH = Math.max(1, Math.round((primaryW * canvas.height) / canvas.width));
  const thumbW = Math.min(input.options?.thumbWidth ?? 180, canvas.width);
  const thumbH = Math.max(1, Math.round((thumbW * canvas.height) / canvas.width));
  const includeGreyscale = input.options?.greyscale !== false;

  const innerGap = 8;
  const labelH = 30;
  const thumbLabelH = 18;
  const thumbStackH = includeGreyscale
    ? thumbH + thumbLabelH + innerGap + thumbH + thumbLabelH
    : thumbH + thumbLabelH;
  const cardW = primaryW + innerGap + thumbW;
  const cardBodyH = Math.max(primaryH, thumbStackH);
  const cardH = labelH + cardBodyH;
  const pad = 16;
  const cardGap = 20;
  const columns = Math.min(Math.max(1, input.options?.cols ?? 2), Math.max(1, beats.length));
  const rows = Math.ceil(beats.length / columns);

  const sheetW = pad * 2 + columns * cardW + (columns - 1) * cardGap;
  const sheetH = pad * 2 + rows * cardH + (rows - 1) * cardGap;

  const safeArea = input.options?.safeArea;
  let safeOverlaySvg: Buffer | undefined;
  if (safeArea && (safeArea.left || safeArea.top || safeArea.right || safeArea.bottom)) {
    const sx = primaryW / canvas.width;
    const sy = primaryH / canvas.height;
    const x = Math.round((safeArea.left ?? 0) * sx);
    const y = Math.round((safeArea.top ?? 0) * sy);
    const w = Math.max(1, Math.round(primaryW - ((safeArea.left ?? 0) + (safeArea.right ?? 0)) * sx));
    const h = Math.max(1, Math.round(primaryH - ((safeArea.top ?? 0) + (safeArea.bottom ?? 0)) * sy));
    safeOverlaySvg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${primaryW}" height="${primaryH}"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#38bdf8" stroke-width="2" stroke-dasharray="6 4" opacity="0.75"/></svg>`,
    );
  }

  const layers = await Promise.all(
    beats.map(async ({ beat, png }, idx): Promise<OverlayOptions[]> => {
      const col = idx % columns;
      const row = Math.floor(idx / columns);
      const cardX = pad + col * (cardW + cardGap);
      const cardY = pad + row * (cardH + cardGap);
      const bodyY = cardY + labelH;
      const thumbX = cardX + primaryW + innerGap;

      const [primaryRaw, colorThumbRaw, greyThumbRaw] = await Promise.all([
        sharp(png).resize(primaryW, primaryH, { fit: "fill" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
        sharp(png).resize(thumbW, thumbH, { fit: "fill" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
        includeGreyscale
          ? sharp(png).resize(thumbW, thumbH, { fit: "fill" }).greyscale().toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true })
          : Promise.resolve(undefined),
      ]);

      const headerText = `f:${beat.frame} · ${beat.seconds.toFixed(2)}s · ${beat.label}`;
      const headerSvg = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${cardW}" height="${labelH}"><rect width="${cardW}" height="${labelH}" fill="#181c24" rx="4"/><text x="10" y="20" font-family="sans-serif" font-size="14" font-weight="600" fill="#e5eaf3">${xmlEscape(headerText.slice(0, 72))}</text></svg>`,
      );
      const colorBadge = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${thumbW}" height="${thumbLabelH}"><text x="2" y="13" font-family="sans-serif" font-size="11" fill="#9da8ba">${thumbW}px color</text></svg>`,
      );

      const cardLayers: OverlayOptions[] = [
        { input: headerSvg, left: cardX, top: cardY },
        {
          input: primaryRaw.data,
          raw: { width: primaryRaw.info.width, height: primaryRaw.info.height, channels: primaryRaw.info.channels },
          left: cardX,
          top: bodyY,
        },
        ...(safeOverlaySvg ? [{ input: safeOverlaySvg, left: cardX, top: bodyY }] : []),
        {
          input: colorThumbRaw.data,
          raw: { width: colorThumbRaw.info.width, height: colorThumbRaw.info.height, channels: colorThumbRaw.info.channels },
          left: thumbX,
          top: bodyY,
        },
        { input: colorBadge, left: thumbX, top: bodyY + thumbH },
      ];

      if (greyThumbRaw) {
        const greyY = bodyY + thumbH + thumbLabelH + innerGap;
        const greyBadge = Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${thumbW}" height="${thumbLabelH}"><text x="2" y="13" font-family="sans-serif" font-size="11" fill="#9da8ba">${thumbW}px greyscale</text></svg>`,
        );
        cardLayers.push(
          {
            input: greyThumbRaw.data,
            raw: { width: greyThumbRaw.info.width, height: greyThumbRaw.info.height, channels: greyThumbRaw.info.channels },
            left: thumbX,
            top: greyY,
          },
          { input: greyBadge, left: thumbX, top: greyY + thumbH },
        );
      }
      return cardLayers;
    }),
  );

  const { data, info } = await sharp({
    create: { width: sheetW, height: sheetH, channels: 4, background: "#0b0e14" },
  })
    .composite(layers.flat())
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const png = await encodeCompactPng(data, info.width, info.height);
  return { png, width: info.width, height: info.height, columns };
}
