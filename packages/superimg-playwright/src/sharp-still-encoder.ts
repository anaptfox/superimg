//! Still image encoder — Playwright buffer → PNG / WebP / JPEG via sharp.
//! Option B quality: 8-bit deband + optional 16-bit PNG masters.

import sharp, { type Sharp } from "sharp";
import type {
  StillEncodeOptions,
  StillDebandMode,
  VideoEncoder,
  VideoEncoderConfig,
  EncodedFileResult,
} from "@superimg/types";
import { debandRaw } from "./still-deband.js";
import { EncoderFileOutput } from "./encoder-file-output.js";
import { validateFrameSize } from "./encoder-frame.js";
import { encodeIndexedPngIfSmallPalette } from "./indexed-png.js";
import { writeFileAtomic } from "./atomic-fs.js";

export {
  encodeIndexedPngIfSmallPalette,
  encodeCompactPng,
  optimizePngBuffer,
  isIndexedPng,
  type IndexedPngOptions,
} from "./indexed-png.js";
export {
  writeFileAtomic,
  writeFileAtomicSync,
  copyFileAtomic,
  siblingTempPath,
} from "./atomic-fs.js";

export type StillFormat = "png" | "webp" | "jpeg";

function clampPngCompression(value: number | undefined, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(9, Math.round(value)));
}

function resolveDeband(
  format: StillFormat,
  still: StillEncodeOptions,
): { mode: StillDebandMode; strength: number } {
  const bitDepth = still.bitDepth ?? 8;
  // Writing 16-bit samples preserves the captured precision; it does not create extra precision.
  if (bitDepth === 16) return { mode: "none", strength: 0 };
  const mode: StillDebandMode =
    still.deband ?? (format === "png" ? "blue-noise" : "none");
  const strength = still.debandStrength ?? 0.35;
  return { mode, strength };
}

export class SharpStillEncoder implements VideoEncoder<Buffer> {
  private frame: Buffer | null = null;
  private width = 0;
  private height = 0;
  private still: StillEncodeOptions = {};
  private fileOutput = new EncoderFileOutput();

  constructor(private readonly format: StillFormat = "png") {}

  async init(config: VideoEncoderConfig): Promise<void> {
    validateFrameSize(config.width, config.height);
    await this.dispose();
    this.fileOutput = new EncoderFileOutput();
    this.width = config.width;
    this.height = config.height;
    this.still = config.encoding?.still ?? {};
    try {
      await this.fileOutput.reserve(config.output);
    } catch (error) {
      await this.dispose();
      throw error;
    }
  }

  async addFrame(frameBuffer: Buffer): Promise<void> {
    if (!this.frame) this.frame = frameBuffer;
  }

  async finalize(): Promise<Buffer> {
    if (this.fileOutput.path) throw new Error("File output requires finalizeToFile()");
    return this.encodeBuffer();
  }

  async finalizeToFile(): Promise<EncodedFileResult> {
    if (!this.fileOutput.path) throw new Error("Encoder was not initialized with file output");
    try {
      const bytes = await this.encodeBuffer();
      await writeFileAtomic(this.fileOutput.path, bytes);
      return await this.fileOutput.result();
    } catch (error) {
      await this.fileOutput.dispose();
      throw error;
    }
  }

  private async encodeBuffer(): Promise<Buffer> {
    if (!this.frame) {
      throw new Error("SharpStillEncoder: no frame was captured");
    }

    let pipeline = sharp(this.frame);
    const meta = await pipeline.metadata();
    if (!meta.width || !meta.height || (meta.pages ?? 1) !== 1) {
      throw new TypeError("Still encoder input must contain exactly one image with known dimensions");
    }
    const needsResize =
      meta.width !== this.width || meta.height !== this.height;
    if (needsResize) {
      pipeline = pipeline.resize(this.width, this.height, {
        kernel: "lanczos3",
        fit: "fill",
      });
    }

    const quality = this.still.quality ?? 95;
    const lossless = this.still.lossless ?? this.format === "webp";
    const chroma = this.still.chromaSubsampling ?? "4:4:4";
    const bitDepth = this.still.bitDepth ?? 8;
    const { mode, strength } = resolveDeband(this.format, this.still);

    const compressionLevel = clampPngCompression(
      this.still.compressionLevel,
      bitDepth === 16 ? 9 : 4,
    );

    // 16-bit PNG master path
    if (this.format === "png" && bitDepth === 16) {
      return pipeline
        .toColourspace("rgb16")
        .png({ compressionLevel, adaptiveFiltering: true })
        .toBuffer();
    }

    // 8-bit PNG path: attempt exact lossless 8-bit indexed PLTE (+ tRNS) fast path
    // whenever <= 256 unique RGBA colors are present and caller did not explicitly opt in to debanding.
    if (this.format === "png") {
      const explicitDeband =
        this.still.deband !== undefined && this.still.deband !== "none";
      const { data, info } = await pipeline
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

      if (!explicitDeband) {
        const indexed = encodeIndexedPngIfSmallPalette(
          data,
          info.width,
          info.height,
          { compressionLevel },
        );
        if (indexed !== null) {
          return indexed;
        }
      }

      const finalRaw =
        mode !== "none" && strength > 0
          ? debandRaw(data, info.width, info.height, 4, { mode, strength })
          : data;
      let truecolor: Sharp = sharp(finalRaw, {
        raw: {
          width: info.width,
          height: info.height,
          channels: 4,
        },
      });
      if (!meta.hasAlpha) {
        truecolor = truecolor.removeAlpha();
      }
      return truecolor
        .png({
          compressionLevel,
          adaptiveFiltering: true,
        })
        .toBuffer();
    }

    // Optional deband on 8-bit raw before final encode (WebP / JPEG)
    if (mode !== "none" && strength > 0) {
      const { data, info } = await pipeline
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const channels = (info.channels === 4 ? 4 : 3) as 3 | 4;
      const debanded = debandRaw(
        data,
        info.width,
        info.height,
        channels,
        { mode, strength },
      );
      pipeline = sharp(debanded, {
        raw: {
          width: info.width,
          height: info.height,
          channels,
        },
      });
    }

    switch (this.format) {
      case "webp":
        return pipeline
          .webp(
            lossless
              ? { lossless: true, effort: 6 }
              : { quality, effort: 6, smartSubsample: true },
          )
          .toBuffer();
      case "jpeg":
        return pipeline
          .jpeg({
            quality,
            chromaSubsampling: chroma,
            mozjpeg: true,
          })
          .toBuffer();
    }
  }

  async dispose(): Promise<void> {
    this.frame = null;
    await this.fileOutput.dispose();
  }
}
