import { describe, expect, it } from "vitest";
import { evaluateAudioLoudness, measurePcmLoudness } from "./audio-loudness.js";

function sineWave(freqHz: number, amplitude: number, durationSec: number, sampleRate = 48000): Float32Array {
  const n = Math.round(durationSec * sampleRate);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = amplitude * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return out;
}

describe("BS.1770-4 audio loudness verification", () => {
  it("measures calibrated 1 kHz stereo sine wave loudness and true peak accurately", () => {
    // 1 kHz sine at -18 dBFS amplitude (0.12589) in stereo is approx -18 LUFS (BS.1770 stereo sums two channels: +3 dB -> ~ -15 dB, minus 0.691 + slight K-weighting)
    const amp = 10 ** (-18 / 20);
    const left = sineWave(1000, amp, 1.5, 48000);
    const right = sineWave(1000, amp, 1.5, 48000);
    const metrics = measurePcmLoudness([left, right], 48000);

    expect(metrics.channels).toBe(2);
    expect(metrics.sampleRate).toBe(48000);
    expect(metrics.durationSeconds).toBeCloseTo(1.5, 2);
    expect(metrics.integratedLufs).not.toBeNull();
    // Stereo -18 dBFS 1kHz sine -> ~ -18 + 3 - 3.01 (rms) = -18 LUFS +/- 1 LU
    expect(metrics.integratedLufs!).toBeGreaterThan(-19.5);
    expect(metrics.integratedLufs!).toBeLessThan(-16.5);
    expect(metrics.truePeakDbtp!).toBeCloseTo(-18, 0);
    expect(metrics.clippedSamples).toBe(0);
    expect(evaluateAudioLoudness(metrics, { targetLufs: -16, toleranceLu: 4 })).toEqual([]);
  });

  it("flags silent, too-quiet, clipping, and duration-mismatched audio", () => {
    const silent = measurePcmLoudness([new Float32Array(48000)], 48000);
    expect(silent.integratedLufs).toBeNull();
    expect(evaluateAudioLoudness(silent).some((f) => f.code === "AUDIO_SILENT")).toBe(true);

    const clipped = measurePcmLoudness([sineWave(1000, 1.0, 1.0, 48000)], 48000);
    const clipFindings = evaluateAudioLoudness(clipped, {
      targetLufs: -16,
      truePeakMaxDb: -1.0,
      expectedDurationSeconds: 2.0,
    });
    expect(clipFindings.some((f) => f.code === "AUDIO_CLIPPING" && f.severity === "error")).toBe(true);
    expect(clipFindings.some((f) => f.code === "AUDIO_TOO_LOUD")).toBe(true);
    expect(clipFindings.some((f) => f.code === "AUDIO_DURATION_MISMATCH")).toBe(true);
  });
});
