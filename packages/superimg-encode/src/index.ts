import { isStillOutputFormat, type EncodingOptions, type VideoEncoder, type VideoEncoderConfig } from "@superimg/types";
import type { StillFormat } from "./sharp-still-encoder.js";
export type { CapturedFrame, RawRgbaFrame } from "./encoder-frame.js";
export { resolveNodeVideoQualityOptions, resolveNodeAudioQualityOptions } from "./encoder-quality.js";
export { resolveLocalAssetPath } from "./resolve-local-asset-path.js";

/** Capture-independent encoder selection. The native codec graph stays cold until init. */
export function createNodeEncoder(format?: EncodingOptions["format"]): VideoEncoder<Buffer> {
  if (format === "svg" || format === "html") throw new TypeError("Documents do not use a frame encoder");
  if (format === "gif") return new LazyFfmpegGifEncoder();
  if (isStillOutputFormat(format)) return new LazySharpStillEncoder(format === "jpeg" || format === "webp" ? format : "png");
  return new LazyNodeVideoEncoder();
}

/**
 * Defers the native-backed video encoder graph until a video render actually
 * initializes its encoder. Still-only consumers can therefore import and use
 * the renderer without loading @mediabunny/server or node-av.
 */
class LazyNodeVideoEncoder implements VideoEncoder<Buffer> {
  private encoderPromise: Promise<VideoEncoder<Buffer>> | null = null;

  private load(): Promise<VideoEncoder<Buffer>> {
    this.encoderPromise ??= import(/* webpackIgnore: true */ /* turbopackIgnore: true */ "./node-encoder.js").then(
      ({ NodeVideoEncoder }) => new NodeVideoEncoder(),
    );
    return this.encoderPromise;
  }

  async init(config: VideoEncoderConfig): Promise<void> {
    await (await this.load()).init(config);
  }

  async addFrame(frame: Buffer, timestamp: number): Promise<void> {
    await (await this.load()).addFrame(frame, timestamp);
  }

  async finalize(): Promise<Uint8Array> {
    return (await this.load()).finalize();
  }

  async finalizeToFile(): Promise<{ path: string; byteLength: number }> {
    const encoder = await this.load();
    if (!encoder.finalizeToFile) throw new Error("This encoder does not support file output");
    return encoder.finalizeToFile();
  }

  async dispose(): Promise<void> {
    if (!this.encoderPromise) return;
    let encoder: VideoEncoder<Buffer>;
    try {
      encoder = await this.encoderPromise;
    } catch {
      return;
    }
    await encoder.dispose();
  }
}

/**
 * Keeps Sharp and its native binding outside the the renderer import graph.
 * The still encoder is loaded only when a caller initializes a binary still
 * output; check, inspect, HTML, and unused adapters remain native-free.
 */
class LazySharpStillEncoder implements VideoEncoder<Buffer> {
  private encoderPromise: Promise<VideoEncoder<Buffer>> | null = null;

  constructor(private readonly format: StillFormat) {}

  private load(): Promise<VideoEncoder<Buffer>> {
    this.encoderPromise ??= import("./sharp-still-encoder.js").then(
      ({ SharpStillEncoder }) => new SharpStillEncoder(this.format),
    );
    return this.encoderPromise;
  }

  async init(config: VideoEncoderConfig): Promise<void> {
    await (await this.load()).init(config);
  }

  async addFrame(frame: Buffer, timestamp: number): Promise<void> {
    await (await this.load()).addFrame(frame, timestamp);
  }

  async finalize(): Promise<Uint8Array> {
    return (await this.load()).finalize();
  }

  async dispose(): Promise<void> {
    if (!this.encoderPromise) return;
    let encoder: VideoEncoder<Buffer>;
    try {
      encoder = await this.encoderPromise;
    } catch {
      return;
    }
    await encoder.dispose();
  }
}

/** Defers execa and the ffmpeg implementation until GIF initialization. */
class LazyFfmpegGifEncoder implements VideoEncoder<Buffer> {
  private encoderPromise: Promise<VideoEncoder<Buffer>> | null = null;

  private load(): Promise<VideoEncoder<Buffer>> {
    this.encoderPromise ??= import("./ffmpeg-gif-encoder.js").then(
      ({ FfmpegGifEncoder }) => new FfmpegGifEncoder(),
    );
    return this.encoderPromise;
  }

  async init(config: VideoEncoderConfig): Promise<void> {
    await (await this.load()).init(config);
  }

  async addFrame(frame: Buffer, timestamp: number): Promise<void> {
    await (await this.load()).addFrame(frame, timestamp);
  }

  async finalize(): Promise<Uint8Array> {
    return (await this.load()).finalize();
  }

  async finalizeToFile(): Promise<{ path: string; byteLength: number }> {
    const encoder = await this.load();
    if (!encoder.finalizeToFile) throw new Error("This encoder does not support file output");
    return encoder.finalizeToFile();
  }

  async dispose(): Promise<void> {
    if (!this.encoderPromise) return;
    let encoder: VideoEncoder<Buffer>;
    try {
      encoder = await this.encoderPromise;
    } catch {
      return;
    }
    await encoder.dispose();
  }
}

