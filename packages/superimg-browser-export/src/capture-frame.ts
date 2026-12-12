import type { AcceptedMediaFrame } from "@superimg/media";
import { BrowserRenderer } from "./preview.js";
import { get2DContext } from "./utils.js";

export interface FrameCaptureSettings {
  format?: "png" | "jpeg" | "webp";
  /** Output pixels per authored pixel, independent of the display DPR. */
  scale?: number;
  /** False uses nearest-neighbor scaling of the authored resolution for pixel art. */
  smoothing?: boolean;
  signal?: AbortSignal;
}

/**
 * Repaint an accepted static composition in an isolated renderer. Never seek
 * the player or read the live stage. Linked assets must still be available.
 */
export async function captureFrame(
  frame: AcceptedMediaFrame,
  { format = "png", scale = 1, smoothing = true, signal }: FrameCaptureSettings = {},
): Promise<Blob> {
  if (!["png", "jpeg", "webp"].includes(format)) throw new TypeError("Unsupported capture format");
  const width = Math.floor(frame.width * scale);
  const height = Math.floor(frame.height * scale);
  if (![width, height].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new RangeError("Frame scale must produce positive finite pixel dimensions");
  }
  if (/<(?:video|iframe)\b|data-superimg-clip\b/i.test(frame.compositeHtml)) {
    throw new Error("Frame capture requires static media. Use the Node renderer for embedded video.");
  }
  signal?.throwIfAborted();
  const renderer = new BrowserRenderer();
  const pixels = await renderer.render(frame.compositeHtml, {
    width: frame.width,
    height: frame.height,
    inlineCss: [...frame.inlineCss],
    stylesheets: [...frame.stylesheets],
    format,
    alpha: format === "jpeg" ? "discard" : "keep",
    capture: { dpr: smoothing ? scale : 1, scale: "device" },
    ...(signal ? { signal } : {}),
  }, { time: frame.seconds });
  signal?.throwIfAborted();
  const source = document.createElement("canvas");
  source.width = pixels.width;
  source.height = pixels.height;
  get2DContext(source).putImageData(pixels, 0, 0);
  let output = source;
  if (pixels.width !== width || pixels.height !== height) {
    output = document.createElement("canvas");
    output.width = width;
    output.height = height;
    const ctx = get2DContext(output);
    ctx.imageSmoothingEnabled = smoothing;
    ctx.drawImage(source, 0, 0, width, height);
  }
  const mime = "image/" + format;
  const blob = await new Promise<Blob | null>(resolve => output.toBlob(resolve, mime));
  signal?.throwIfAborted();
  if (blob?.type !== mime) throw new Error("Browser could not encode " + format);
  return blob;
}
