/** A timed procedural audio cue evaluated in cue-local seconds. */
export interface AudioCue {
  readonly atSeconds: number;
  readonly durationSeconds: number;
  readonly render: (localTime: number, channel: number) => number;
}

/** Specification for deterministic pure-TS procedural audio synthesis. */
export interface ProceduralAudioSpec {
  readonly sampleRate?: number;
  readonly channels?: 1 | 2;
  readonly durationSeconds: number;
  readonly cues?: readonly AudioCue[];
  readonly bed?: (time: number, channel: number) => number;
  readonly gain?: number;
}

/** Interleaved floating-point PCM buffer in [-1, 1]. */
export interface SynthesizedAudio {
  readonly sampleRate: number;
  readonly channels: 1 | 2;
  readonly samples: Float32Array;
}

const DEFAULT_SAMPLE_RATE = 44100;

function clampSample(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < -1 ? -1 : value > 1 ? 1 : value;
}

/**
 * Deterministically synthesize interleaved PCM audio samples in `[-1, 1]`
 * from an optional continuous `bed` and discrete timed `cues`.
 */
export function synthesizeAudio(spec: ProceduralAudioSpec): SynthesizedAudio {
  const sampleRate = spec.sampleRate ?? DEFAULT_SAMPLE_RATE;
  const channels: 1 | 2 = spec.channels ?? 1;
  const gain = spec.gain ?? 1;

  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new RangeError(`sampleRate must be a positive finite number, got ${sampleRate}`);
  }
  if (channels !== 1 && channels !== 2) {
    throw new RangeError(`channels must be 1 or 2, got ${String(channels)}`);
  }
  if (!Number.isFinite(spec.durationSeconds) || spec.durationSeconds < 0) {
    throw new RangeError(`durationSeconds must be a non-negative finite number, got ${spec.durationSeconds}`);
  }

  const totalFrames = Math.round(spec.durationSeconds * sampleRate);
  const samples = new Float32Array(totalFrames * channels);

  if (spec.bed) {
    for (let frame = 0; frame < totalFrames; frame++) {
      const time = frame / sampleRate;
      const base = frame * channels;
      for (let ch = 0; ch < channels; ch++) {
        const value = spec.bed(time, ch);
        if (Number.isFinite(value)) {
          samples[base + ch] = value;
        }
      }
    }
  }

  if (spec.cues) {
    for (const cue of spec.cues) {
      if (!(cue.durationSeconds > 0) || !Number.isFinite(cue.atSeconds)) continue;
      const startFrame = Math.max(0, Math.floor(cue.atSeconds * sampleRate));
      const endFrame = Math.min(totalFrames, Math.ceil((cue.atSeconds + cue.durationSeconds) * sampleRate));
      for (let frame = startFrame; frame < endFrame; frame++) {
        const localTime = frame / sampleRate - cue.atSeconds;
        if (localTime < 0 || localTime >= cue.durationSeconds) continue;
        const base = frame * channels;
        for (let ch = 0; ch < channels; ch++) {
          const value = cue.render(localTime, ch);
          if (Number.isFinite(value)) {
            samples[base + ch] = samples[base + ch]! + value;
          }
        }
      }
    }
  }

  for (let i = 0; i < samples.length; i++) {
    samples[i] = clampSample(samples[i]! * gain);
  }

  return { sampleRate, channels, samples };
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/**
 * Encode synthesized audio into a standard 16-bit signed little-endian PCM RIFF/WAVE binary.
 */
export function encodeWav(audio: SynthesizedAudio): Uint8Array {
  const { sampleRate, channels, samples } = audio;
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new RangeError(`sampleRate must be a positive finite number, got ${sampleRate}`);
  }
  if (channels !== 1 && channels !== 2) {
    throw new RangeError(`channels must be 1 or 2, got ${String(channels)}`);
  }

  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = channels * bytesPerSample;
  const byteRate = Math.round(sampleRate) * blockAlign;
  const dataByteLength = samples.length * bytesPerSample;
  const totalBytes = 44 + dataByteLength;

  const buffer = new ArrayBuffer(totalBytes);
  const view = new DataView(buffer);

  // RIFF chunk descriptor
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, "WAVE");

  // fmt sub-chunk (PCM = 1)
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, Math.round(sampleRate), true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);

  // data sub-chunk
  writeAscii(view, 36, "data");
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = clampSample(samples[i]!);
    const pcm = s < 0 ? Math.max(-32768, Math.round(s * 32768)) : Math.min(32767, Math.round(s * 32767));
    view.setInt16(offset, pcm, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}
