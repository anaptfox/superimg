import Alea from "../../alea.js";
import type { CodeAudioClip, KeystrokeAudioOptions, KeystrokeSoundEvent } from "../types.js";
import { encodeWav16Mono, wavToDataUri } from "./wav.js";

const PROFILES = {
  "tactile-switch": { hz: 175, decay: 0.034, click: 0.32, low: 0.28 },
  topre: { hz: 140, decay: 0.038, click: 0.19, low: 0.36 },
  "soft-laptop": { hz: 520, decay: 0.018, click: 0.16, low: 0.19 },
} as const;
const KEYS = {
  key: { pitch: 1, gain: 1 },
  space: { pitch: 0.68, gain: 1.25 },
  enter: { pitch: 0.75, gain: 1.3 },
  backspace: { pitch: 0.88, gain: 1 },
  escape: { pitch: 1.18, gain: 1 },
  mode: { pitch: 1, gain: 0.45 },
  autocomplete: { pitch: 1, gain: 0.32, decay: 0.04 },
  error: { pitch: 1, gain: 0.55, decay: 0.055 },
} as const;
const MAX_DURATION_SECONDS = 600;

export function synthesizeKeystrokeAudio(
  events: readonly KeystrokeSoundEvent[],
  totalDurationSeconds: number,
  opts: KeystrokeAudioOptions = {},
) {
  const sampleRate = opts.sampleRate ?? 22050;
  if (sampleRate !== 16000 && sampleRate !== 22050 && sampleRate !== 44100) {
    throw new RangeError("Unsupported keystroke audio sample rate");
  }
  if (!Number.isFinite(totalDurationSeconds) || totalDurationSeconds < 0 || totalDurationSeconds > MAX_DURATION_SECONDS) {
    throw new RangeError(`Keystroke audio duration must be between 0 and ${MAX_DURATION_SECONDS} seconds`);
  }
  const volume = opts.volume ?? 0.5;
  if (!Number.isFinite(volume) || volume < 0 || volume > 1) {
    throw new RangeError("Keystroke audio volume must be between 0 and 1");
  }
  const profile = PROFILES[opts.profile ?? "tactile-switch"];
  if (!profile) throw new RangeError("Unsupported keystroke audio profile");

  const sampleCount = Math.ceil(totalDurationSeconds * sampleRate);
  const mix = new Float32Array(sampleCount);
  const transientSamples = Math.ceil(0.0015 * sampleRate);
  const releaseDelay = Math.round(0.036 * sampleRate);
  const releaseSamples = Math.ceil(0.006 * sampleRate);
  const cycle = 2 * Math.PI;

  events.forEach((event, index) => {
    const start = Math.round(event.timeSeconds * sampleRate);
    if (!Number.isFinite(start) || start < 0 || start >= sampleCount) return;
    const rng = Alea(opts.seed ?? "superimg-keystroke", event.key ?? "", event.kind, index);
    const key = KEYS[event.kind];
    const hz = profile.hz * key.pitch * (0.97 + rng() * 0.06);
    const decay = "decay" in key ? key.decay : profile.decay;
    const count = Math.min(sampleCount - start, Math.ceil(decay * sampleRate));
    let slowNoise = 0;
    let fastNoise = 0;
    for (let i = 0; i < count; i++) {
      const time = i / sampleRate;
      const envelope = Math.exp(-time / (decay * 0.29));
      const noise = rng() * 2 - 1;
      slowNoise += 0.18 * (noise - slowNoise);
      fastNoise += 0.72 * (noise - fastNoise);
      let value = Math.sin(cycle * hz * time) * profile.low + (fastNoise - slowNoise) * profile.click;
      if (i < transientSamples) value += (rng() * 2 - 1) * 0.12;
      if (event.kind === "autocomplete") {
        value += Math.sin(cycle * (880 + (index % 3) * 55) * time) * 0.12;
        value += Math.sin(cycle * 1320 * time) * 0.07;
      }
      if (event.kind === "error") {
        value += Math.sin(cycle * 330 * time) * 0.18 + Math.sin(cycle * 495 * time) * 0.08;
      }
      value *= envelope;
      if (event.kind === "enter" && time > decay * 0.28) {
        value += Math.sin(cycle * hz * time) * 0.16 * Math.exp(-(time - decay * 0.28) / 0.012);
      }
      mix[start + i] = mix[start + i]! + value * key.gain;
    }

    if (event.kind === "mode") return;
    const release = start + releaseDelay;
    for (let i = 0; i < Math.min(releaseSamples, sampleCount - release); i++) {
      mix[release + i] = mix[release + i]! + (rng() * 2 - 1) * 0.025 * Math.exp(-i / (sampleRate * 0.0015));
    }
  });

  for (let i = 0; i < mix.length; i++) mix[i] = Math.tanh(mix[i]! * 1.15);
  const wavBytes = encodeWav16Mono(mix, sampleRate);
  const dataUri = wavToDataUri(wavBytes);
  const clip: CodeAudioClip = {
    id: "code-tape-sfx",
    label: "Keystroke SFX",
    showInTimeline: false,
    src: dataUri,
    role: "sfx",
    at: "0s",
    volume,
  };
  return { wavBytes, dataUri, clip, sampleRate, sampleCount };
}
