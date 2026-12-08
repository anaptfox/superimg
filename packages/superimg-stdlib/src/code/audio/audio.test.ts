import { describe, expect, it } from "vitest";
import { synthesizeKeystrokeAudio } from "./keystroke-synth.js";
import { bytesToBase64, encodeWav16Mono } from "./wav.js";

describe("code keystroke audio", () => {
  it("writes canonical mono PCM WAV and exact duration", () => {
    const result = synthesizeKeystrokeAudio([], 1);
    const view = new DataView(result.wavBytes.buffer);
    expect(new TextDecoder().decode(result.wavBytes.slice(0, 4))).toBe("RIFF");
    expect(new TextDecoder().decode(result.wavBytes.slice(8, 12))).toBe("WAVE");
    expect(new TextDecoder().decode(result.wavBytes.slice(36, 40))).toBe("data");
    expect(view.getUint32(4, true)).toBe(result.wavBytes.length - 8);
    expect(view.getUint32(40, true)).toBe(result.sampleCount * 2);
    expect(result.sampleCount).toBe(22050);
    expect(result.wavBytes.length).toBe(44 + result.sampleCount * 2);
  });
  it("is bit-exact deterministic and encodes exact base64", () => {
    const events = [{ timeSeconds: .1, kind: "key" as const, key: "a" }, { timeSeconds: .2, kind: "space" as const }];
    const a = synthesizeKeystrokeAudio(events, .5, { seed: 44 }), b = synthesizeKeystrokeAudio(events, .5, { seed: 44 });
    expect(a.wavBytes).toEqual(b.wavBytes);
    const decoded = Uint8Array.from(atob(bytesToBase64(a.wavBytes)), c => c.charCodeAt(0));
    expect(decoded).toEqual(a.wavBytes);
  });
  it("has energy at events and silence away from them", () => {
    const { wavBytes } = synthesizeKeystrokeAudio([{ timeSeconds: .5, kind: "key" }], 1);
    const view = new DataView(wavBytes.buffer);
    const energy = (s: number, e: number) => { let sum = 0; for (let i = s; i < e; i++) sum += Math.abs(view.getInt16(44 + i * 2, true)); return sum; };
    expect(energy(11025, 12000)).toBeGreaterThan(0);
    expect(energy(0, 9000)).toBe(0);
  });
  it("renders distinct profiles and every kind without invalid samples", () => {
    const kinds = ["key", "space", "enter", "backspace", "escape", "mode", "autocomplete", "error"] as const;
    const events = kinds.map((kind, index) => ({ timeSeconds: index * 0.08, kind }));
    const tactile = synthesizeKeystrokeAudio(events, 1, { profile: "tactile-switch" });
    const topre = synthesizeKeystrokeAudio(events, 1, { profile: "topre" });
    const laptop = synthesizeKeystrokeAudio(events, 1, { profile: "soft-laptop" });
    expect(tactile.wavBytes).not.toEqual(topre.wavBytes);
    expect(topre.wavBytes).not.toEqual(laptop.wavBytes);
    expect(tactile.wavBytes).not.toEqual(laptop.wavBytes);
  });
  it("applies gain through the clip exactly once and rejects an oversized bake", () => {
    const events = [{ timeSeconds: 0.1, kind: "key" as const }];
    const audible = synthesizeKeystrokeAudio(events, 0.2);
    const muted = synthesizeKeystrokeAudio(events, 0.2, { volume: 0 });
    expect(audible.wavBytes).toEqual(muted.wavBytes);
    expect(muted.clip.volume).toBe(0);
    expect(() => synthesizeKeystrokeAudio([], 601)).toThrow(RangeError);
  });
  it("encodes clipped samples and empty input as valid silence", () => {
    expect(new DataView(encodeWav16Mono(new Float32Array([-2, 2]), 8000).buffer).getInt16(44, true)).toBe(-32768);
    const empty = synthesizeKeystrokeAudio([], 0);
    expect(empty.sampleCount).toBe(0);
    expect(empty.wavBytes.length).toBe(44);
  });
});
