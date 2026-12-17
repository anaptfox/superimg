//! Live canvas resources belong to one DOM player, independent of its media clock.
import type { AcceptedFrame } from "./player-types.js";
import type { IndexedRaster } from "@superimg/stdlib/pixel";

// Structural across the separately bundled player and authoring entrypoints.
export type RasterBinding = Pick<IndexedRaster, "width" | "height" | "ready" | "draw" | "subscribe" | "toDataURL">;

type PaintSource = { raster: RasterBinding; fallbackUrl?: string };
type Binding = PaintSource & { unsubscribe: () => void };

function canvases(stage: HTMLElement | null): HTMLCanvasElement[] {
  const root = stage?.querySelector("iframe")?.contentDocument?.getElementById("root");
  return root ? Array.from(root.querySelectorAll<HTMLCanvasElement>("canvas[data-superimg-raster]")) : [];
}

function validate(canvas: HTMLCanvasElement, raster: RasterBinding): void {
  if (canvas.width !== raster.width || canvas.height !== raster.height) {
    throw new RangeError(`Raster "${canvas.dataset.superimgRaster}" needs ${canvas.width}×${canvas.height} cells, received ${raster.width}×${raster.height}`);
  }
}

// A script-disabled iframe can lay out canvas children instead of presenting
// the bitmap, even when the parent can draw and read back every pixel.
const fallbackLayout = new WeakMap<Document, boolean>();

function showsFallback(canvas: HTMLCanvasElement): boolean {
  const doc = canvas.ownerDocument;
  const cached = fallbackLayout.get(doc);
  if (cached !== undefined) return cached;
  const marker = doc.createElement("span");
  marker.style.cssText = "display:block;width:1px;height:1px";
  canvas.append(marker);
  const visible = marker.offsetWidth > 0;
  marker.remove();
  if (visible || canvas.getClientRects().length) fallbackLayout.set(doc, visible);
  return visible;
}

function paint(canvas: HTMLCanvasElement, binding?: PaintSource): void {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas 2D is unavailable for raster presentation");
  context.clearRect(0, 0, canvas.width, canvas.height);
  if (!binding?.raster.ready) {
    canvas.replaceChildren();
    return;
  }
  binding.raster.draw(context);
  if (!showsFallback(canvas)) return;
  let image = canvas.querySelector("img");
  if (!image) {
    image = canvas.ownerDocument.createElement("img");
    image.alt = "";
    image.style.cssText = "display:block;width:100%;height:100%;image-rendering:pixelated";
    canvas.append(image);
  }
  // Reuse across duplicate placements and media seeks until the host publishes.
  const url = binding.fallbackUrl ??= binding.raster.toDataURL();
  if (image.getAttribute("src") !== url) image.src = url;
}

export class RasterBindings {
  private readonly bindings = new Map<string, Binding>();

  constructor(
    private readonly stage: () => HTMLElement | null,
    private readonly onError: (error: Error) => void,
  ) {}

  bind(source: string, raster: RasterBinding): () => void {
    if (!source.trim()) throw new TypeError("Expected a nonempty raster source");
    const targets = canvases(this.stage()).filter(canvas => canvas.dataset.superimgRaster === source);
    for (const canvas of targets) validate(canvas, raster);
    const binding: Binding = { raster, unsubscribe: () => {} };
    for (const canvas of targets) paint(canvas, binding);

    binding.unsubscribe = raster.subscribe(() => {
      delete binding.fallbackUrl;
      this.refresh(source);
    });
    this.bindings.get(source)?.unsubscribe();
    this.bindings.set(source, binding);
    return () => {
      if (this.bindings.get(source) !== binding) return;
      this.bindings.delete(source);
      binding.unsubscribe();
      this.refresh(source);
    };
  }

  // Paint the hidden candidate before releasing the previous stage.
  prepare(stage: HTMLElement): void {
    if (!this.bindings.size) return;
    for (const canvas of canvases(stage)) {
      const binding = this.bindings.get(canvas.dataset.superimgRaster!);
      if (!binding) continue;
      validate(canvas, binding.raster);
      paint(canvas, binding);
    }
  }

  // Morphing a frame may replace a canvas or reuse it with a different key.
  refresh(source?: string): void {
    if (source === undefined && !this.bindings.size) return;
    for (const canvas of canvases(this.stage())) {
      const key = canvas.dataset.superimgRaster!;
      if (source !== undefined && source !== key) continue;
      const binding = this.bindings.get(key);
      try {
        if (binding) validate(canvas, binding.raster);
        paint(canvas, binding);
      } catch (error) {
        this.onError(error instanceof Error ? error : new Error(String(error)));
      }
    }
  }

  // Freeze from accepted markup rather than a possibly pending DOM update.
  snapshot(frame: AcceptedFrame | null): AcceptedFrame | null {
    if (!frame) return null;
    const urls = new Map<string, string>();
    const inline = (html: string): string => {
      if (!html.includes("data-superimg-raster")) return html;
      const template = document.createElement("template");
      template.innerHTML = html;
      for (const canvas of template.content.querySelectorAll<HTMLCanvasElement>("canvas[data-superimg-raster]")) {
        const key = canvas.dataset.superimgRaster!;
        const raster = this.bindings.get(key)?.raster;
        if (!raster?.ready) throw new Error(`Cannot capture raster "${key}" without a bound frame`);
        validate(canvas, raster);
        const url = urls.get(key) ?? raster.toDataURL();
        urls.set(key, url);
        const image = document.createElement("img");
        image.alt = canvas.getAttribute("aria-label") ?? "";
        image.style.cssText = canvas.style.cssText;
        image.src = url;
        canvas.replaceWith(image);
      }
      return template.innerHTML;
    };
    const html = inline(frame.html);
    const compositeHtml = frame.html === frame.compositeHtml ? html : inline(frame.compositeHtml);
    return urls.size ? Object.freeze({ ...frame, html, compositeHtml }) : frame;
  }

  dispose(): void {
    for (const { unsubscribe } of this.bindings.values()) unsubscribe();
    this.bindings.clear();
  }
}
