//! Framework-neutral, synchronous HTML contact-sheet builder.

import type { AnyTemplateModule, MediaEdition } from "@superimg/types";
import { renderTemplateFrame } from "../rendering/render-frame.js";
import { resolveRuntimeTemplateInfo } from "../rendering/runtime-info.js";
import type { PreparedStdlib } from "../shared/stdlib-capabilities.js";
import { getEdgeStdlib } from "../shared/stdlib-edge.js";
import { buildFontLinks, buildInlineStyles, buildStylesheetLinks, buildTailwindScript } from "./css.js";
import { escapeHtmlAttr } from "./sanitize.js";

export interface ContactSheetOptions {
  /** Explicit timestamps in seconds. Takes precedence over `frames` and `count`. */
  times?: readonly number[];
  /** Explicit frame indices. Ignored when `times` is provided. */
  frames?: readonly number[];
  /** Number of evenly-spaced samples when neither `times` nor `frames` is provided (default: 6 for animated, 1 for static). */
  count?: number;
  /** Optional edition id (use `"default"` or omit for the root canvas). */
  edition?: string;
  /** Optional canvas override (takes precedence over edition/template size). */
  width?: number;
  height?: number;
  fps?: number;
  durationSeconds?: number;
  /** Runtime data merged over `template.sample`. */
  data?: Record<string, unknown>;
  /** Number of CSS grid columns (default: min(3, sampleCount)). */
  columns?: number;
  /** Target display width in CSS pixels for each tile (default: 360). */
  tileWidth?: number;
  /** Snap `times` to integer encoded frames (default: false so exact timestamps stay distinct). */
  snapToFrame?: boolean;
  /** Wrap in a standalone `<!DOCTYPE html>` document with fonts/styles (default: true). */
  document?: boolean;
  /** Optional page/grid heading. */
  title?: string;
  /** Optional edge stdlib override. Defaults to the shared pure edge stdlib. */
  stdlib?: PreparedStdlib;
  /** Optional asset resolver. */
  assetResolver?: (filename: string) => string;
}

function escapeText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function resolveEdition(
  template: AnyTemplateModule,
  editionId: string | undefined,
  baseWidth: number,
  baseHeight: number,
): { media: AnyTemplateModule; edition: string; width: number; height: number } {
  if (!editionId || editionId === "default") {
    return { media: template, edition: "default", width: baseWidth, height: baseHeight };
  }
  const editions = (template as { editions?: Readonly<Record<string, MediaEdition<unknown, unknown>>> }).editions;
  const entry = editions?.[editionId];
  if (!entry) {
    const available = Object.keys(editions ?? {});
    throw new RangeError(
      `Unknown edition "${editionId}". Available editions: ${available.length > 0 ? available.join(", ") : "(none)"}`,
    );
  }
  return {
    media: {
      ...template,
      render: (entry.render as AnyTemplateModule["render"] | undefined) ?? template.render,
      config: {
        ...(template.config ?? {}),
        width: entry.size.width,
        height: entry.size.height,
      },
    } as AnyTemplateModule,
    edition: editionId,
    width: entry.size.width,
    height: entry.size.height,
  };
}

function resolveSamplePoints(
  options: ContactSheetOptions,
  isAnimated: boolean,
  durationSeconds: number,
  fps: number,
  totalFrames: number,
): Array<{ seconds?: number; frame?: number; label: string }> {
  if (options.times && options.times.length > 0) {
    return options.times.map((seconds) => ({
      seconds,
      label: `${seconds.toFixed(2)}s`,
    }));
  }
  if (options.frames && options.frames.length > 0) {
    return options.frames.map((frame) => ({
      frame,
      label: `f:${frame} · ${(frame / fps).toFixed(2)}s`,
    }));
  }
  if (!isAnimated) {
    return [{ frame: 0, label: "still" }];
  }
  const count = Math.max(1, Math.floor(options.count ?? 6));
  if (count === 1) {
    return [{ seconds: 0, label: "0.00s" }];
  }
  const lastSeconds = Math.max(0, (totalFrames - 1) / fps);
  const span = lastSeconds > 0 ? lastSeconds : durationSeconds;
  return Array.from({ length: count }, (_, index) => {
    const seconds = (span * index) / (count - 1);
    return { seconds, label: `${seconds.toFixed(2)}s` };
  });
}

/**
 * Render a deterministic HTML contact sheet grid for an already-realized media
 * template. Runs synchronously in Node, browsers, and Cloudflare Workers.
 */
export function buildContactSheetHtml(
  template: AnyTemplateModule,
  options: ContactSheetOptions = {},
): string {
  if (typeof template !== "object" || template === null || typeof template.render !== "function") {
    throw new TypeError("buildContactSheetHtml requires an already-realized media module.");
  }

  const runtime = resolveRuntimeTemplateInfo(template, {
    ...(options.width !== undefined ? { width: options.width } : {}),
    ...(options.height !== undefined ? { height: options.height } : {}),
    ...(options.fps !== undefined ? { fps: options.fps } : {}),
    ...(options.durationSeconds !== undefined ? { duration: options.durationSeconds } : {}),
    ...(options.data !== undefined ? { data: options.data } : {}),
  });

  const projected = resolveEdition(template, options.edition, runtime.width, runtime.height);
  const width = options.width ?? projected.width;
  const height = options.height ?? projected.height;
  const stdlib = options.stdlib ?? getEdgeStdlib();
  const snapToFrame = options.snapToFrame ?? false;
  const points = resolveSamplePoints(
    options,
    runtime.isAnimated,
    runtime.duration,
    runtime.fps,
    runtime.totalFrames,
  );

  const tileWidth = Math.max(120, Math.round(options.tileWidth ?? 360));
  const scale = width > 0 ? tileWidth / width : 1;
  const tileHeight = Math.max(1, Math.round(height * scale));
  const columns = Math.max(1, Math.min(options.columns ?? 3, points.length));

  const tiles = points.map((point, index) => {
    const rendered = renderTemplateFrame({
      template: projected.media,
      width,
      height,
      fps: runtime.fps,
      durationSeconds: runtime.duration,
      totalFrames: runtime.totalFrames,
      composite: true,
      preparedStdlib: stdlib,
      snapToFrame: point.frame !== undefined ? true : snapToFrame,
      ...(point.seconds !== undefined ? { seconds: point.seconds } : {}),
      ...(point.frame !== undefined ? { frame: point.frame } : {}),
      ...(options.data !== undefined ? { data: options.data } : {}),
      ...(options.assetResolver !== undefined ? { assetResolver: options.assetResolver } : {}),
    });
    const frameLabel = Number.isInteger(rendered.frame)
      ? `f:${rendered.frame}`
      : `f:${rendered.frame.toFixed(1)}`;
    const secLabel = `${rendered.ctx.timeline.seconds.toFixed(2)}s`;
    const badge = runtime.isAnimated ? `${secLabel} · ${frameLabel}` : point.label;
    return [
      `<figure class="si-sheet-tile" data-sample-index="${index}" data-seconds="${escapeHtmlAttr(String(rendered.ctx.timeline.seconds))}" data-frame="${escapeHtmlAttr(String(rendered.frame))}">`,
      `<div class="si-sheet-viewport" style="width:${tileWidth}px;height:${tileHeight}px;">`,
      `<div class="si-sheet-frame" style="width:${width}px;height:${height}px;transform:scale(${scale});transform-origin:top left;">`,
      rendered.compositeHtml,
      `</div>`,
      `</div>`,
      `<figcaption class="si-sheet-caption"><span>${escapeText(badge)}</span><span>${width}×${height}</span></figcaption>`,
      `</figure>`,
    ].join("");
  });

  const heading = options.title ?? `Contact Sheet · ${projected.edition} (${width}×${height})`;
  const metaSummary = runtime.isAnimated
    ? `${runtime.duration.toFixed(2)}s · ${runtime.fps}fps · ${points.length} frames`
    : `still · ${width}×${height}`;

  const sheetStyle = [
    ".si-sheet-root{box-sizing:border-box;background:#0b0d12;color:#e5e7eb;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;padding:20px;min-height:100%;}",
    ".si-sheet-header{display:flex;align-items:baseline;justify-content:space-between;gap:16px;margin-bottom:16px;border-bottom:1px solid #1f2430;padding-bottom:10px;}",
    ".si-sheet-title{font-size:15px;font-weight:600;margin:0;color:#f3f4f6;}",
    ".si-sheet-meta{font-size:12px;color:#9ca3af;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;}",
    `.si-sheet-grid{display:grid;grid-template-columns:repeat(${columns},${tileWidth}px);gap:16px;align-items:start;}`,
    ".si-sheet-tile{margin:0;background:#131722;border:1px solid #232938;border-radius:8px;overflow:hidden;}",
    ".si-sheet-viewport{position:relative;overflow:hidden;background:#090b10;}",
    ".si-sheet-frame{position:relative;overflow:hidden;pointer-events:none;}",
    ".si-sheet-caption{display:flex;justify-content:space-between;gap:8px;padding:8px 10px;font-size:12px;color:#cbd5e1;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;border-top:1px solid #1f2430;}",
  ].join("");

  const body = [
    `<style>${sheetStyle}</style>`,
    `<section class="si-sheet-root" data-edition="${escapeHtmlAttr(projected.edition)}">`,
    `<header class="si-sheet-header"><h1 class="si-sheet-title">${escapeText(heading)}</h1><span class="si-sheet-meta">${escapeText(metaSummary)}</span></header>`,
    `<div class="si-sheet-grid">${tiles.join("")}</div>`,
    `</section>`,
  ].join("");

  if (options.document === false) {
    return body;
  }

  const fontCssTag =
    runtime.fontCss.length > 0 ? `<style>${runtime.fontCss.join("\n")}</style>` : "";
  const head = [
    `<meta charset="UTF-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1.0">`,
    `<title>${escapeText(heading)}</title>`,
    buildTailwindScript(runtime.tailwind),
    buildFontLinks(template.config?.fonts ?? []),
    fontCssTag,
    buildStylesheetLinks(runtime.stylesheets),
    runtime.inlineCss.length > 0 ? buildInlineStyles(runtime.inlineCss) : "",
    `<style>html,body{margin:0;padding:0;background:#0b0d12;}</style>`,
  ].join("");

  return `<!DOCTYPE html><html><head>${head}</head><body>${body}</body></html>`;
}
