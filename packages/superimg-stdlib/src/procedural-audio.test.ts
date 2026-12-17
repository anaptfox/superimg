import { describe, expect, it } from "vitest";
import { encodeWav, synthesizeAudio, type AudioCue } from "./procedural-audio.js";

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.slice(start, start + length));
}

describe("procedural-audio", () => {
  it("synthesizes deterministic mono audio from bed and timed cues with clamping", () => {
    const cue: AudioCue = {
      atSeconds: 0.25,
      durationSeconds: 0.25,
      render: (localTime) => Math.sin(2 * Math.PI * 440 * localTime) * 0.8,
    };

    const spec = {
      sampleRate: 8000,
      channels: 1 as const,
      durationSeconds: 1,
      bed: () => 0.5,
      cues: [cue],
      gain: 1,
    };

    const a = synthesizeAudio(spec);
    const b = synthesizeAudio(spec);

    expect(a.sampleRate).toBe(8000);
    expect(a.channels).toBe(1);
    expect(a.samples.length).toBe(8000);
    // Exact determinism
    expect(Array.from(a.samples)).toEqual(Array.from(b.samples));

    // Before cue (t = 0.1s -> frame 800): bed only (0.5)
    expect(a.samples[800]).toBeCloseTo(0.5, 5);
    // After cue (t = 0.75s -> frame 6000): bed only (0.5)
    expect(a.samples[6000]).toBeCloseTo(0.5, 5);

    // During cue: samples are clamped to [-1, 1] even when 0.5 + 0.8 > 1
    let hitCeiling = false;
    for (let i = 2000; i < 4000; i++) {
      const s = a.samples[i]!;
      expect(s).toBeGreaterThanOrEqual(-1);
      expect(s).toBeLessThanOrEqual(1);
      if (s === 1) hitCeiling = true;
    }
    expect(hitCeiling).toBe(true);
  });

  it("interleaves stereo channels cleanly and applies gain", () => {
    const audio = synthesizeAudio({
      sampleRate: 1000,
      channels: 2,
      durationSeconds: 0.1,
      bed: (_t, ch) => (ch === 0 ? 0.4 : -0.6),
      gain: 0.5,
    });

    expect(audio.channels).toBe(2);
    expect(audio.samples.length).toBe(200); // 100 frames * 2 channels
    expect(audio.samples[0]).toBeCloseTo(0.2, 5);
    expect(audio.samples[1]).toBeCloseTo(-0.3, 5);
    expect(audio.samples[198]).toBeCloseTo(0.2, 5);
    expect(audio.samples[199]).toBeCloseTo(-0.3, 5);
  });

  it("encodes valid 16-bit PCM RIFF/WAVE bytes", () => {
    const audio = synthesizeAudio({
      sampleRate: 16000,
      channels: 2,
      durationSeconds: 0.05, // 800 frames -> 1600 samples -> 3200 data bytes
      bed: (_t, ch) => (ch === 0 ? 1 : -1),
    });

    const wav = encodeWav(audio);
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);

    expect(wav.byteLength).toBe(44 + 1600 * 2);
    expect(readAscii(wav, 0, 4)).toBe("RIFF");
    expect(view.getUint32(4, true)).toBe(36 + 3200);
    expect(readAscii(wav, 8, 4)).toBe("WAVE");
    expect(readAscii(wav, 12, 4)).toBe("fmt ");
    expect(view.getUint32(16, true)).toBe(16); // PCM chunk size
    expect(view.getUint16(20, true)).toBe(1); // PCM format
    expect(view.getUint16(22, true)).toBe(2); // Stereo
    expect(view.getUint32(24, true)).toBe(16000); // Sample rate
    expect(view.getUint32(28, true)).toBe(16000 * 2 * 2); // Byte rate
    expect(view.getUint16(32, true)).toBe(4); // Block align
    expect(view.getUint16(34, true)).toBe(16); // Bits per sample
    expect(readAscii(wav, 36, 4)).toBe("data");
    expect(view.getUint32(40, true)).toBe(3200);

    // First stereo frame: +1 -> 32767, -1 -> -32768
    expect(view.getInt16(44, true)).toBe(32767);
    expect(view.getInt16(46, true)).toBe(-32768);
  });
});
