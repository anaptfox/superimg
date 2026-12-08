//! Native ITU-R BS.1770-4 / EBU R128 loudness, true-peak, and silence verification.
//! Zero ffmpeg binary dependency — operates directly on decoded PCM or encoded files via mediabunny.

import { ensureServerCodecs } from "./media.js";

export interface AudioLoudnessMetrics {
  readonly sampleRate: number;
  readonly channels: number;
  readonly durationSeconds: number;
  /** Integrated loudness in LUFS (null when signal is silent below -70 LUFS). */
  readonly integratedLufs: number | null;
  /** Short-term loudness range estimate in LU (null when < 2 gated blocks). */
  readonly loudnessRangeLu: number | null;
  /** 4x oversampled true peak in dBTP (null when completely silent). */
  readonly truePeakDbtp: number | null;
  /** Number of PCM samples at or above 0.999 full scale. */
  readonly clippedSamples: number;
  /** Leading silence below -60 dBFS in milliseconds. */
  readonly leadingSilenceMs: number;
  /** Trailing silence below -60 dBFS in milliseconds. */
  readonly trailingSilenceMs: number;
}

export interface AudioLoudnessTargets {
  readonly targetLufs?: number;
  readonly truePeakMaxDb?: number;
  readonly toleranceLu?: number;
  readonly expectedDurationSeconds?: number;
  readonly durationToleranceSeconds?: number;
}

export interface AudioLoudnessFinding {
  readonly code: "AUDIO_SILENT" | "AUDIO_TOO_QUIET" | "AUDIO_TOO_LOUD" | "AUDIO_CLIPPING" | "AUDIO_DURATION_MISMATCH";
  readonly severity: "error" | "warning";
  readonly message: string;
  readonly suggestion: string;
  readonly details: Readonly<Record<string, number | null>>;
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/**
 * Compute BS.1770-4 Stage 1 (pre-filter high-shelf) + Stage 2 (RLB high-pass)
 * biquad coefficients for arbitrary sample rates, matching exact published 48 kHz values.
 */
function kWeightingCoeffs(sampleRate: number): [BiquadCoeffs, BiquadCoeffs] {
  if (sampleRate === 48000) {
    return [
      { b0: 1.53512485958697, b1: -2.69169618940638, b2: 1.19839281085285, a1: -1.69065929318241, a2: 0.73248077421585 },
      { b0: 1.0, b1: -2.0, b2: 1.0, a1: -1.99004745483398, a2: 0.99007225036621 },
    ];
  }
  // Bilinear transform derivation for arbitrary sample rates (BS.1770-4 / pyloudnorm standard)
  const fs = sampleRate;
  // Stage 1: +3.999843853973347 dB high shelf at f0 = 1681.974450955533 Hz, Q = 0.7071752369554196
  const db = 3.999843853973347;
  const f0 = 1681.974450955533;
  const Q1 = 0.7071752369554196;
  const K1 = Math.tan((Math.PI * f0) / fs);
  const Vh = 10 ** (db / 20);
  const Vb = Vh ** 0.4996667741545416;
  const a0_1 = 1 + K1 / Q1 + K1 * K1;
  const stage1: BiquadCoeffs = {
    b0: (Vh + (Vb * K1) / Q1 + K1 * K1) / a0_1,
    b1: (2 * (K1 * K1 - Vh)) / a0_1,
    b2: (Vh - (Vb * K1) / Q1 + K1 * K1) / a0_1,
    a1: (2 * (K1 * K1 - 1)) / a0_1,
    a2: (1 - K1 / Q1 + K1 * K1) / a0_1,
  };
  // Stage 2: RLB high-pass at f0 = 38.13547087602444 Hz, Q = 0.5003270373238773
  const f2 = 38.13547087602444;
  const Q2 = 0.5003270373238773;
  const K2 = Math.tan((Math.PI * f2) / fs);
  const a0_2 = 1 + K2 / Q2 + K2 * K2;
  const stage2: BiquadCoeffs = {
    b0: 1.0,
    b1: -2.0,
    b2: 1.0,
    a1: (2 * (K2 * K2 - 1)) / a0_2,
    a2: (1 - K2 / Q2 + K2 * K2) / a0_2,
  };
  return [stage1, stage2];
}

function applyBiquad(input: Float32Array, c: BiquadCoeffs): Float32Array {
  const out = new Float32Array(input.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x0 = input[i]!;
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

/** 4x Catmull-Rom oversampled true peak across all channels. */
function measureTruePeakAndClipping(channels: readonly Float32Array[]): { peak: number; clippedSamples: number } {
  let peak = 0;
  let clippedSamples = 0;
  for (const ch of channels) {
    const n = ch.length;
    for (let i = 0; i < n; i++) {
      const s0 = ch[i]!;
      const abs0 = Math.abs(s0);
      if (abs0 > peak) peak = abs0;
      if (abs0 >= 0.999) clippedSamples += 1;
      if (i > 0 && i + 2 < n) {
        const xm1 = ch[i - 1]!;
        const x1 = ch[i + 1]!;
        const x2 = ch[i + 2]!;
        // Evaluate at t = 0.25, 0.5, 0.75 using cubic Catmull-Rom interpolation
        for (const t of [0.25, 0.5, 0.75]) {
          const t2 = t * t;
          const t3 = t2 * t;
          const v =
            0.5 *
            (2 * s0 +
              (-xm1 + x1) * t +
              (2 * xm1 - 5 * s0 + 4 * x1 - x2) * t2 +
              (-xm1 + 3 * s0 - 3 * x1 + x2) * t3);
          const av = Math.abs(v);
          if (av > peak) peak = av;
        }
      }
    }
  }
  return { peak, clippedSamples };
}

/** Measure ITU-R BS.1770-4 / EBU R128 loudness metrics from planar Float32 PCM channels. */
export function measurePcmLoudness(
  channels: readonly Float32Array[],
  sampleRate: number,
): AudioLoudnessMetrics {
  const numChannels = channels.length;
  const totalSamples = numChannels > 0 ? channels[0]!.length : 0;
  const durationSeconds = sampleRate > 0 ? totalSamples / sampleRate : 0;
  if (numChannels === 0 || totalSamples === 0 || sampleRate <= 0) {
    return {
      sampleRate,
      channels: numChannels,
      durationSeconds: 0,
      integratedLufs: null,
      loudnessRangeLu: null,
      truePeakDbtp: null,
      clippedSamples: 0,
      leadingSilenceMs: 0,
      trailingSilenceMs: 0,
    };
  }

  // Silence detection (-60 dBFS = 0.001 linear amplitude)
  const silenceThreshold = 0.001;
  let firstActive = totalSamples;
  let lastActive = -1;
  for (let i = 0; i < totalSamples; i++) {
    let active = false;
    for (let c = 0; c < numChannels; c++) {
      if (Math.abs(channels[c]![i]!) >= silenceThreshold) {
        active = true;
        break;
      }
    }
    if (active) {
      if (firstActive === totalSamples) firstActive = i;
      lastActive = i;
    }
  }
  const leadingSilenceMs = Math.round((firstActive / sampleRate) * 1000);
  const trailingSilenceMs = lastActive < 0
    ? Math.round((totalSamples / sampleRate) * 1000)
    : Math.round(((totalSamples - 1 - lastActive) / sampleRate) * 1000);

  const { peak, clippedSamples } = measureTruePeakAndClipping(channels);
  const truePeakDbtp = peak > 0 ? Number((20 * Math.log10(peak)).toFixed(2)) : null;

  // BS.1770-4 K-weighting + channel weights (1.0 for L/R/C, 1.41 for surround, 0 for LFE)
  const [stage1, stage2] = kWeightingCoeffs(sampleRate);
  const filtered = channels.map((ch) => applyBiquad(applyBiquad(ch, stage1), stage2));
  const channelWeights = filtered.map((_, idx) => (idx === 3 && numChannels >= 6 ? 0 : idx >= 3 ? 1.41 : 1.0));

  const blockSize = Math.max(1, Math.round(sampleRate * 0.4));
  const hopSize = Math.max(1, Math.round(sampleRate * 0.1));
  const blockPowers: number[] = [];

  if (totalSamples < blockSize) {
    // Short clip < 400ms: evaluate whole clip as one block.
    let power = 0;
    for (let c = 0; c < numChannels; c++) {
      const w = channelWeights[c]!;
      if (w === 0) continue;
      let sumSq = 0;
      const buf = filtered[c]!;
      for (let i = 0; i < totalSamples; i++) sumSq += buf[i]! * buf[i]!;
      power += w * (sumSq / totalSamples);
    }
    blockPowers.push(power);
  } else {
    for (let start = 0; start + blockSize <= totalSamples; start += hopSize) {
      let power = 0;
      for (let c = 0; c < numChannels; c++) {
        const w = channelWeights[c]!;
        if (w === 0) continue;
        let sumSq = 0;
        const buf = filtered[c]!;
        for (let i = start; i < start + blockSize; i++) sumSq += buf[i]! * buf[i]!;
        power += w * (sumSq / blockSize);
      }
      blockPowers.push(power);
    }
  }

  const absGatePower = 10 ** ((-70 + 0.691) / 10);
  const absGated = blockPowers.filter((p) => p > absGatePower);
  if (absGated.length === 0) {
    return {
      sampleRate,
      channels: numChannels,
      durationSeconds: Number(durationSeconds.toFixed(3)),
      integratedLufs: null,
      loudnessRangeLu: null,
      truePeakDbtp,
      clippedSamples,
      leadingSilenceMs,
      trailingSilenceMs,
    };
  }

  const ungatedMean = absGated.reduce((acc, p) => acc + p, 0) / absGated.length;
  const relGateLufs = -0.691 + 10 * Math.log10(ungatedMean) - 10;
  const relGatePower = 10 ** ((relGateLufs + 0.691) / 10);
  const relGated = absGated.filter((p) => p > relGatePower);
  const finalBlocks = relGated.length > 0 ? relGated : absGated;
  const meanPower = finalBlocks.reduce((acc, p) => acc + p, 0) / finalBlocks.length;
  const integratedLufs = Number((-0.691 + 10 * Math.log10(meanPower)).toFixed(2));

  let loudnessRangeLu: number | null = null;
  if (finalBlocks.length >= 2) {
    const sortedDb = finalBlocks
      .map((p) => -0.691 + 10 * Math.log10(p))
      .sort((a, b) => a - b);
    const p10 = sortedDb[Math.floor(sortedDb.length * 0.1)]!;
    const p95 = sortedDb[Math.min(sortedDb.length - 1, Math.floor(sortedDb.length * 0.95))]!;
    loudnessRangeLu = Number(Math.max(0, p95 - p10).toFixed(2));
  }

  return {
    sampleRate,
    channels: numChannels,
    durationSeconds: Number(durationSeconds.toFixed(3)),
    integratedLufs,
    loudnessRangeLu,
    truePeakDbtp,
    clippedSamples,
    leadingSilenceMs,
    trailingSilenceMs,
  };
}

/** Evaluate measured loudness metrics against target broadcast/web delivery bounds. */
export function evaluateAudioLoudness(
  metrics: AudioLoudnessMetrics,
  targets: AudioLoudnessTargets = {},
): AudioLoudnessFinding[] {
  const findings: AudioLoudnessFinding[] = [];
  const targetLufs = targets.targetLufs ?? -16;
  const toleranceLu = targets.toleranceLu ?? 4;
  const truePeakMaxDb = targets.truePeakMaxDb ?? -1.0;

  if (metrics.integratedLufs === null) {
    findings.push({
      code: "AUDIO_SILENT",
      severity: "warning",
      message: "Audio track is silent (below -70 LUFS)",
      suggestion: "Verify score/voiceover tracks are connected and non-zero.",
      details: { integratedLufs: null, truePeakDbtp: metrics.truePeakDbtp },
    });
  } else {
    if (metrics.integratedLufs < targetLufs - toleranceLu) {
      findings.push({
        code: "AUDIO_TOO_QUIET",
        severity: "warning",
        message: `Integrated loudness ${metrics.integratedLufs} LUFS is below target ${targetLufs} ± ${toleranceLu} LUFS`,
        suggestion: `Raise audio gain by ~${(targetLufs - metrics.integratedLufs).toFixed(1)} dB (with limiter at ${truePeakMaxDb} dBTP).`,
        details: { integratedLufs: metrics.integratedLufs, targetLufs, toleranceLu },
      });
    } else if (metrics.integratedLufs > targetLufs + toleranceLu) {
      findings.push({
        code: "AUDIO_TOO_LOUD",
        severity: "warning",
        message: `Integrated loudness ${metrics.integratedLufs} LUFS exceeds target ${targetLufs} ± ${toleranceLu} LUFS`,
        suggestion: `Lower audio gain by ~${(metrics.integratedLufs - targetLufs).toFixed(1)} dB to avoid platform loudness normalization pumping.`,
        details: { integratedLufs: metrics.integratedLufs, targetLufs, toleranceLu },
      });
    }
  }

  if (metrics.truePeakDbtp !== null && metrics.truePeakDbtp > truePeakMaxDb) {
    findings.push({
      code: "AUDIO_CLIPPING",
      severity: metrics.truePeakDbtp > 0 || metrics.clippedSamples > 0 ? "error" : "warning",
      message: `True peak ${metrics.truePeakDbtp} dBTP exceeds ceiling ${truePeakMaxDb} dBTP (${metrics.clippedSamples} clipped samples)`,
      suggestion: `Apply a true-peak limiter at ${truePeakMaxDb} dBTP before muxing.`,
      details: { truePeakDbtp: metrics.truePeakDbtp, truePeakMaxDb, clippedSamples: metrics.clippedSamples },
    });
  }

  if (targets.expectedDurationSeconds !== undefined) {
    const diff = Math.abs(metrics.durationSeconds - targets.expectedDurationSeconds);
    const tol = targets.durationToleranceSeconds ?? 0.25;
    if (diff > tol) {
      findings.push({
        code: "AUDIO_DURATION_MISMATCH",
        severity: "warning",
        message: `Audio duration ${metrics.durationSeconds}s differs from video duration ${targets.expectedDurationSeconds.toFixed(3)}s by ${diff.toFixed(3)}s`,
        suggestion: "Check audio clip duration/trimming so audio and picture end together cleanly.",
        details: { audioDurationSeconds: metrics.durationSeconds, videoDurationSeconds: targets.expectedDurationSeconds },
      });
    }
  }

  return findings;
}

/**
 * Decode the primary audio track of an encoded file (MP4, WebM, WAV, etc.)
 * via mediabunny and compute BS.1770-4 loudness metrics without invoking ffmpeg.
 * Returns `null` when the container has no decodable audio track.
 */
export async function measureEncodedAudioLoudness(
  filePath: string,
  signal?: AbortSignal,
): Promise<AudioLoudnessMetrics | null> {
  signal?.throwIfAborted();
  await ensureServerCodecs();
  const media = await import("mediabunny");
  const input = new media.Input({
    source: new media.FilePathSource(filePath),
    formats: media.ALL_FORMATS,
  });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) return null;
    const sampleRate = await track.getSampleRate();
    const channelCount = await track.getNumberOfChannels();
    if (!Number.isFinite(sampleRate) || sampleRate <= 0 || channelCount <= 0) return null;

    const chunks: Float32Array[][] = Array.from({ length: channelCount }, () => []);
    let totalFrames = 0;
    for await (const sample of new media.AudioSampleSink(track).samples()) {
      try {
        signal?.throwIfAborted();
        const frames = sample.numberOfFrames;
        if (frames <= 0) continue;
        for (let ch = 0; ch < channelCount; ch++) {
          const buf = new Float32Array(frames);
          sample.copyTo(buf, { planeIndex: ch, format: "f32-planar" });
          chunks[ch]!.push(buf);
        }
        totalFrames += frames;
      } finally {
        sample.close();
      }
    }

    const planar = chunks.map((list) => {
      const merged = new Float32Array(totalFrames);
      let offset = 0;
      for (const piece of list) {
        merged.set(piece, offset);
        offset += piece.length;
      }
      return merged;
    });
    return measurePcmLoudness(planar, sampleRate);
  } finally {
    input.dispose();
  }
}
