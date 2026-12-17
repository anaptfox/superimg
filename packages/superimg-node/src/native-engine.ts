//! Native host for bundled jobs, workers and diff sheets.
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { createNodeEncoder } from "@superimg/encode";
import { resolveCaptureRegion, type RenderEngine, type RasterizerConfig, type EncodingOptions, type Rasterizer } from "@superimg/types";
import { AssetRegistry } from "./asset-server.js";
import { rasterizeNodeSvgToPng } from "./runtime/native-rasterizer.js";

const imageTypes: Record<string, string> = {
  ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif",
};

export class NativeEngine implements RenderEngine<Buffer> {
  private readonly registry: AssetRegistry;
  private readonly images = new Map<string, string>();

  constructor(options: { maxRegisteredAssets?: number } = {}) {
    this.registry = new AssetRegistry(options.maxRegisteredAssets);
  }

  async init() { /* Rasterizer initializes lazily on first paint. */ }

  registerAsset(filePath: string) {
    const id = this.registry.register(filePath);
    const mime = imageTypes[extname(filePath).toLowerCase()];
    if (!mime) return this.registry.resolve(id)!;
    let url = this.images.get(id);
    if (!url) {
      url = `data:${mime};base64,${readFileSync(this.registry.resolve(id)!).toString("base64")}`;
      this.images.set(id, url);
    }
    return url;
  }

  clearRegisteredAssets() { this.registry.clear(); this.images.clear(); }
  async dispose() { this.clearRegisteredAssets(); }

  createAdapters(options: { encoding?: EncodingOptions } = {}) {
    let config: RasterizerConfig | undefined;
    const renderer: Rasterizer<Buffer> = {
      input: "svg",
      async init(input) {
        config = input;
      },
      async rasterize(svg, capture) {
        if (!config) throw new Error("Initialize the native rasterizer before painting");
        capture?.signal?.throwIfAborted();
        const { width, height, fontBuffers, capture: settings } = config;
        const scale = settings?.scale === "device" ? settings.dpr ?? 1 : 1;
        const region = resolveCaptureRegion(width, height, settings);
        const bytes = Buffer.from(await rasterizeNodeSvgToPng(svg, {
          width: Math.round(width * scale), height: Math.round(height * scale),
          fontBuffers: fontBuffers ?? [], defaultFontFamily: "Inter",
          ...(capture?.signal ? { signal: capture.signal } : {}),
        }));
        if (!settings?.region) return bytes;
        const { default: sharp } = await import("sharp");
        return sharp(bytes).extract({
          left: Math.floor(region.x * scale), top: Math.floor(region.y * scale),
          width: Math.round(region.width * scale), height: Math.round(region.height * scale),
        }).png().toBuffer();
      },
      async dispose() { config = undefined; },
    };
    return { renderer, encoder: createNodeEncoder(options.encoding?.format) };
  }
}
