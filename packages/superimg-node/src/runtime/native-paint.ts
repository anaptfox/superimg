//! The Node graphics boundary. No markup document, browser or encoder is needed
//! to evaluate a typed frame. Only explicit Html boxes can call an HTML provider.
import { decideFrameLane, evaluateFrameTree, type RenderTemplateFrameOptions } from "@superimg/core";
import { aliasSvgFont, UnsupportedSvgFontAliasError } from "@superimg/core/edge";
import { countSvgTextElements } from "@superimg/core/rendering/resvg-rasterizer.node";
import type { RawRgbaFrame } from "@superimg/encode";
import { checkNativePortability, layoutTree, lowerDisplayList, encodeDisplayListBinary, type MediaChild } from "@superimg/stdlib/tree";
import { isMediaElement, SuperImgError, type InitOptions, type MediaElement } from "@superimg/types";
import { blocksNativePaint, TRANSFORM_GUIDANCE } from "./native-support.js";
import { paintIndexedLayers, paintIndexedLayersRgba } from "./indexed-paint.js";
import { rasterizeNodeSvgToPng, rasterizeNodeSvgToRgba } from "./native-rasterizer.js";
import type { PreparedRuntimeResources } from "./resources.js";

export type PaintHost = Pick<InitOptions, "htmlSurface"> & { renderer?: NonNullable<InitOptions["renderer"]> | "document" };

function unsupported(reason: string): never {
  throw new SuperImgError(
    `Native rendering does not support ${reason}`, "UNSUPPORTED_NATIVE_PAINT", { reason },
    reason.includes("style:transform") ? TRANSFORM_GUIDANCE : "Use typed primitives or supply a compatible surface provider.",
  );
}

function checkPng(bytes: Uint8Array, width: number, height: number): Uint8Array {
  const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.length < 24 || view.readUInt32BE(0) !== 0x89504e47 || view.readUInt32BE(4) !== 0x0d0a1a0a ||
      view.readUInt32BE(16) !== width || view.readUInt32BE(20) !== height) {
    throw new TypeError(`Expected a ${width}×${height} PNG from the frame provider`);
  }
  return bytes;
}

// Use the same bounded decoder as media preparation. Only accept inline bytes
// here: ctx.asset() already resolved local paths and URLs under the job's policy.
async function decodeVideo(node: MediaElement, seconds: number, signal?: AbortSignal): Promise<MediaElement> {
  const { src, at, start, playbackRate = 1, loop } = node.props;
  if (typeof src !== "string" || !/^data:[^,]*;base64,/i.test(src)) {
    unsupported("unresolved Video source (declare an asset and use ctx.asset)");
  }
  if (typeof playbackRate !== "number" || !Number.isFinite(playbackRate) || playbackRate <= 0) unsupported("Video playbackRate");
  const offset = start ?? 0;
  const position = at ?? seconds;
  if (typeof offset !== "number" || typeof position !== "number") unsupported("Video time");
  // Match std.video.sync before the decoder selects the source frame.
  const time = offset + position * playbackRate;
  if (!Number.isFinite(time) || time < 0) unsupported("Video time");
  signal?.throwIfAborted();
  const { inspectNativeMedia } = await import("./media.js");
  const { extractFrames } = await import("./media-preparation.js");
  const input = { kind: "bytes" as const, bytes: Buffer.from(src.slice(src.indexOf(",") + 1), "base64") };
  const inspection = await inspectNativeMedia(input, fetch, signal);
  const track = inspection.tracks.find(t => t.kind === "video");
  if (!track?.displayWidth || !track.displayHeight || !track.durationSeconds) unsupported("missing Video track metadata");
  // Use display dimensions before applying the authored image fit, clipping and transforms.
  const sampleTime = loop ? time % track.durationSeconds : Math.min(time, Math.max(0, track.durationSeconds - 0.000001));
  const decoded = await extractFrames(input, {
    trackId: track.id, width: track.displayWidth, height: track.displayHeight,
    timesSeconds: [sampleTime], ...(signal ? { signal } : {}),
  });
  try {
    const png = Buffer.from(decoded.frames[0]!.png).toString("base64");
    return { ...node, type: "Image", props: { ...node.props, src: `data:image/png;base64,${png}` } };
  } finally { decoded.dispose(); }
}

async function prepareBoxes(
  root: MediaElement, provider: NonNullable<PaintHost["htmlSurface"]> | "svg",
  canvas: Parameters<typeof layoutTree>[1], seconds: number, signal?: AbortSignal,
): Promise<MediaElement> {
  async function visit(node: MediaElement): Promise<MediaElement> {
    if (provider === "svg" && node.type === "Video") return decodeVideo(node, seconds, signal);
    // The WASM build of resvg silently ignores WebP. Preserve the image box,
    // alpha and fit by converting the frozen source before SVG serialization.
    if (provider === "svg" && node.type === "Image" && typeof node.props.src === "string" &&
        /^data:image\/webp;base64,/i.test(node.props.src)) {
      signal?.throwIfAborted();
      const sharp = (await import("sharp")).default;
      const bytes = Buffer.from(node.props.src.slice(node.props.src.indexOf(",") + 1), "base64");
      const png = await sharp(bytes).png().toBuffer();
      signal?.throwIfAborted();
      return { ...node, props: { ...node.props, src: `data:image/png;base64,${png.toString("base64")}` } };
    }
    if (provider !== "svg" && node.type === "Html") {
      signal?.throwIfAborted();
      const width = Math.ceil(node.layout?.width ?? 0);
      const height = Math.ceil(node.layout?.height ?? 0);
      const { html, ...props } = node.props;
      if (typeof html !== "string" || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
          width <= 0 || height <= 0 || width * height > 67_108_864) unsupported("invalid HTML surface dimensions");
      const bytes = checkPng(await provider.rasterize({ html, width, height, seconds, ...(signal ? { signal } : {}) }), width, height);
      signal?.throwIfAborted();
      return { ...node, type: "Image", props: { ...props, src: `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`, fit: "fill" } };
    }
    async function child(value: MediaChild): Promise<MediaChild> {
      if (isMediaElement(value)) return visit(value);
      if (Array.isArray(value)) return Promise.all(value.map(child));
      return value;
    }
    const children: MediaChild[] = [];
    for (const value of node.children) children.push(await child(value));
    return { ...node, children };
  }
  return visit(provider === "svg" ? root : layoutTree(root, canvas));
}

type PreparedSvgFrame =
  | { readonly kind: "tree"; readonly tree: MediaElement; readonly width: number; readonly height: number; readonly canUseIndexed: boolean; readonly svg: string; readonly fontBuffers: Uint8Array[] }
  | { readonly kind: "custom-renderer"; readonly bytes: Uint8Array };

async function prepareNativeFrame(
  host: PaintHost, options: RenderTemplateFrameOptions, resources: PreparedRuntimeResources,
  pixels: { width: number; height: number }, signal?: AbortSignal,
): Promise<PreparedSvgFrame> {
  signal?.throwIfAborted();
  const { output, width, height, ctx, measurer } = evaluateFrameTree(options);
  const canvas = { width, height, ...(measurer ? { measurer } : {}) };
  const config = options.template.config;
  const seconds = ctx.timeline.seconds;
  const reasons = checkNativePortability(output, {
    ...(config?.inlineCss ? { inlineCss: config.inlineCss } : {}),
    ...(config?.stylesheets ? { stylesheets: config.stylesheets } : {}),
    ...(config?.tailwind ? { tailwind: config.tailwind } : {}),
    ...(typeof config?.background === "string" ? { background: config.background } : {}),
  }).reasons;
  const blockers = reasons.filter(r => blocksNativePaint(r, !!host.htmlSurface));
  if (blockers.length) unsupported([...new Set(blockers.map(r => r.reason))].join(", "));
  const tree = host.htmlSurface && reasons.some(r => r.reason === "Html")
    ? await prepareBoxes(output, host.htmlSurface, canvas, seconds, signal) : output;

  if (typeof host.renderer === "object") {
    if (config?.watermark || (config?.background && typeof config.background !== "string")) unsupported("watermark or image background");
    const frame = lowerDisplayList(tree, { ...canvas, strict: true, ...(typeof config?.background === "string" ? { background: config.background } : {}) });
    const bytes = await host.renderer.paint({
      displayList: encodeDisplayListBinary(frame), ...pixels, seconds, ...(signal ? { signal } : {}),
    });
    signal?.throwIfAborted();
    return { kind: "custom-renderer", bytes: checkPng(bytes, pixels.width, pixels.height) };
  }

  const canUseIndexed = config?.background === undefined && !config?.watermark && width === pixels.width && height === pixels.height;
  // The time has already been sampled. Apply the same SVG eligibility rules
  // to each animation frame as to an exact still, including late-appearing nodes.
  const choose = (frame: MediaElement) => decideFrameLane({ ...options.template, animated: false }, frame, canvas, {
    ...(config?.background !== undefined ? { background: config.background } : {}),
    ...(config?.watermark !== undefined ? { watermark: config.watermark } : {}),
  });
  let decision = choose(tree);
  if (decision.browserReasons.some(reason => reason.reason === "Video") || /data:image\/webp;base64,/i.test(decision.svg ?? "")) {
    decision = choose(await prepareBoxes(tree, "svg", canvas, seconds, signal));
  }
  if (!decision.svg) unsupported(decision.browserReasons.map(r => r.reason).join(", ") || "missing SVG lowering");
  const fontBuffers = svgFontBuffers(decision.svg, resources);
  return { kind: "tree", tree, width, height, canUseIndexed, svg: decision.svg, fontBuffers };
}

export async function paintNativeFrame(
  host: PaintHost, options: RenderTemplateFrameOptions, resources: PreparedRuntimeResources,
  pixels: { width: number; height: number }, signal?: AbortSignal,
): Promise<Uint8Array> {
  const prepared = await prepareNativeFrame(host, options, resources, pixels, signal);
  if (prepared.kind === "custom-renderer") return prepared.bytes;
  if (prepared.canUseIndexed) {
    const indexed = await paintIndexedLayers(prepared.tree, prepared.width, prepared.height);
    signal?.throwIfAborted();
    if (indexed) return indexed;
  }
  return rasterizeNodeSvgToPng(prepared.svg, {
    ...pixels,
    fontBuffers: prepared.fontBuffers,
    defaultFontFamily: "Inter",
    ...(signal ? { signal } : {}),
  });
}

/**
 * Evaluate and rasterize a native frame directly to tightly packed straight
 * RGBA8 (`RawRgbaFrame`) for video export, skipping PNG compression and Sharp
 * decode while running SVG rasterization on `@resvg/resvg-js`'s native thread
 * pool when available.
 */
export async function paintNativeFrameRgba(
  host: PaintHost, options: RenderTemplateFrameOptions, resources: PreparedRuntimeResources,
  pixels: { width: number; height: number }, signal?: AbortSignal,
): Promise<RawRgbaFrame> {
  if (typeof host.renderer === "object") {
    throw new TypeError("paintNativeFrameRgba does not handle custom PNG host renderers");
  }
  const prepared = await prepareNativeFrame(host, options, resources, pixels, signal);
  if (prepared.kind === "custom-renderer") {
    throw new TypeError("Unexpected custom renderer result in paintNativeFrameRgba");
  }
  if (prepared.canUseIndexed) {
    const indexed = await paintIndexedLayersRgba(prepared.tree, prepared.width, prepared.height);
    signal?.throwIfAborted();
    if (indexed) return indexed;
  }
  return rasterizeNodeSvgToRgba(prepared.svg, {
    ...pixels,
    fontBuffers: prepared.fontBuffers,
    defaultFontFamily: "Inter",
    ...(signal ? { signal } : {}),
  });
}

const aliasedFontCache = new WeakMap<PreparedRuntimeResources, Uint8Array[]>();

export function svgFontBuffers(svg: string, resources: PreparedRuntimeResources): Uint8Array[] {
  if (countSvgTextElements(svg) === 0) return [];
  const cached = aliasedFontCache.get(resources);
  if (cached) return cached;
  const aliased = resources.fontBuffers.map((bytes, index) => {
    const face = resources.fonts[index]!;
    try {
      return aliasSvgFont(bytes, face.family, face.weight ?? 400, face.style ?? "normal");
    } catch (error) {
      if (error instanceof UnsupportedSvgFontAliasError && bytes.length >= 12) {
        const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        if (header.getUint32(0) === 0x74746366 && header.getUint32(8) > 1) {
          throw new TypeError("SVG font collections with unsupported face metadata cannot be selected reliably. Provide a standalone font.", { cause: error });
        }
      }
      throw error;
    }
  });
  aliasedFontCache.set(resources, aliased);
  return aliased;
}

function toRgbCss(color: string): string {
  const trimmed = color.trim();
  if (/^rgb\(/i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("#")) {
    const hex = trimmed.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0]! + hex[0]!, 16);
      const g = parseInt(hex[1]! + hex[1]!, 16);
      const b = parseInt(hex[2]! + hex[2]!, 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return `rgb(${r}, ${g}, ${b})`;
    } else if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return `rgb(${r}, ${g}, ${b})`;
    }
  }
  const rgba = trimmed.match(/^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/i);
  if (rgba) return `rgb(${Math.round(Number(rgba[1]))}, ${Math.round(Number(rgba[2]))}, ${Math.round(Number(rgba[3]))})`;
  if (trimmed.toLowerCase() === "black") return "rgb(0, 0, 0)";
  if (trimmed.toLowerCase() === "white") return "rgb(255, 255, 255)";
  return trimmed;
}

function hideTextNodes(node: MediaElement): MediaElement {
  const hideChild = (value: MediaChild): MediaChild => {
    if (isMediaElement(value)) return hideTextNodes(value);
    if (Array.isArray(value)) return value.map(hideChild);
    return value;
  };
  const children = node.children.map(hideChild);
  if (node.type === "Text" || node.type === "VectorText") {
    return { ...node, props: { ...node.props, opacity: 0 }, children };
  }
  return { ...node, children };
}

/**
 * Observe rendered layout bounds and optional visible/background text-contrast
 * pixel pairs natively via DisplayList v1 + native SVG rasterization (no browser).
 */
export async function inspectNativeRenderedLayout(
  host: PaintHost,
  options: RenderTemplateFrameOptions,
  resources: PreparedRuntimeResources,
  opts: { readonly dpr?: number; readonly captureTextPair?: boolean; readonly signal?: AbortSignal } = {},
): Promise<{
  coordinateSpace: "document-viewport";
  nodes: Array<Record<string, unknown>>;
  coverage: { sampledNodes: number; truncated: boolean; maxNodes: number; maxTextLength: number; opaque: string[] };
  diagnostics: Record<string, unknown>;
  paintPair?: { visible: Uint8Array; background: Uint8Array };
}> {
  opts.signal?.throwIfAborted();
  const { output, width, height, ctx, measurer } = evaluateFrameTree(options);
  const canvas = { width, height, ...(measurer ? { measurer } : {}) };
  const config = options.template.config;
  const seconds = ctx.timeline.seconds;
  const reasons = checkNativePortability(output, {
    ...(config?.inlineCss ? { inlineCss: config.inlineCss } : {}),
    ...(config?.stylesheets ? { stylesheets: config.stylesheets } : {}),
    ...(config?.tailwind ? { tailwind: config.tailwind } : {}),
    ...(typeof config?.background === "string" ? { background: config.background } : {}),
  }).reasons;
  const blockers = reasons.filter(r => blocksNativePaint(r, !!host.htmlSurface));
  if (blockers.length) unsupported([...new Set(blockers.map(r => r.reason))].join(", "));
  const tree = host.htmlSurface && reasons.some(r => r.reason === "Html")
    ? await prepareBoxes(output, host.htmlSurface, canvas, seconds, opts.signal) : output;

  const displayList = lowerDisplayList(tree, {
    ...canvas,
    strict: true,
    ...(typeof config?.background === "string" ? { background: config.background } : {}),
  });
  const nodes: Array<Record<string, unknown>> = displayList.ops.map((op) => {
    if (op.kind === "text") {
      const text = op.lines.map((line) => line.text).join(" ");
      return {
        id: op.id ?? null,
        occurrence: null,
        tag: "span",
        bounds: op.bounds,
        textBounds: op.bounds,
        text,
        textLineCount: op.lines.length,
        typography: {
          color: toRgbCss(op.color),
          "font-size": `${op.fontSize}px`,
          "font-weight": String(op.fontWeight),
          "font-family": op.fontFamily,
        },
        svg: null,
      };
    }
    return {
      id: op.id ?? null,
      occurrence: null,
      tag: op.kind === "rect" ? "div" : "svg",
      bounds: op.bounds,
      text: null,
      typography: null,
      svg: null,
    };
  });

  let paintPair: { visible: Uint8Array; background: Uint8Array } | undefined;
  if (opts.captureTextPair) {
    const dpr = opts.dpr && Number.isFinite(opts.dpr) && opts.dpr > 0 ? opts.dpr : 1;
    const pixels = { width: Math.round(width * dpr), height: Math.round(height * dpr) };
    const visible = await paintNativeFrame(host, options, resources, pixels, opts.signal);
    const hiddenTemplate = {
      ...options.template,
      render: (renderCtx: Parameters<typeof options.template.render>[0]) => {
        const rendered = options.template.render(renderCtx);
        return isMediaElement(rendered) ? hideTextNodes(rendered) : rendered;
      },
    };
    const background = await paintNativeFrame(
      host,
      { ...options, template: hiddenTemplate },
      resources,
      pixels,
      opts.signal,
    );
    paintPair = { visible, background };
  }

  return {
    coordinateSpace: "document-viewport",
    nodes,
    coverage: {
      sampledNodes: nodes.length,
      truncated: false,
      maxNodes: 5000,
      maxTextLength: 4000,
      opaque: [],
    },
    diagnostics: { mode: "native" },
    ...(paintPair ? { paintPair } : {}),
  };
}
