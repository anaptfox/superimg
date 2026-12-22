//! Defensive SVG sanitization and panic diagnostics for `@resvg/resvg-wasm`.
//! Prevents common Rust/tiny-skia traps caused by oversized filter/blur bounds,
//! extreme off-canvas coordinates, and duplicate `<defs>` IDs.

import { SuperImgError } from "@superimg/types";

const MAX_BLUR_STD_DEVIATION = 128;
const MAX_SAFE_COORD = 32_768;

function clampCoord(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value > MAX_SAFE_COORD) return MAX_SAFE_COORD;
  if (value < -MAX_SAFE_COORD) return -MAX_SAFE_COORD;
  return value;
}

function clampFilterTag(tag: string, canvasW: number, canvasH: number): string {
  // Only clamp explicit numeric userSpaceOnUse bounds; percentage objectBoundingBox bounds
  // are relative to the target element, though extreme percentages are also clamped.
  const isUserSpace = /\bfilterUnits\s*=\s*["']userSpaceOnUse["']/.test(tag);
  const maxW = Math.min(4096, Math.max(canvasW * 2, 1024));
  const maxH = Math.min(4096, Math.max(canvasH * 2, 1024));
  const minX = -Math.round(canvasW * 0.5);
  const minY = -Math.round(canvasH * 0.5);

  if (isUserSpace) {
    return tag.replace(
      /\b(x|y|width|height)\s*=\s*(["'])([^"']+)\2/g,
      (full, attr: string, quote: string, raw: string) => {
        if (raw.includes("%")) return full;
        const num = Number(raw);
        if (!Number.isFinite(num)) return full;
        let clamped = num;
        if (attr === "x") clamped = Math.max(minX, Math.min(canvasW * 1.5, num));
        else if (attr === "y") clamped = Math.max(minY, Math.min(canvasH * 1.5, num));
        else if (attr === "width") clamped = Math.max(1, Math.min(maxW, num));
        else if (attr === "height") clamped = Math.max(1, Math.min(maxH, num));
        return `${attr}=${quote}${clamped}${quote}`;
      },
    );
  }

  // For objectBoundingBox filters, cap extreme percentage expansions (e.g., x="-500%" width="1100%").
  return tag.replace(
    /\b(x|y|width|height)\s*=\s*(["'])(-?\d+(?:\.\d+)?)%\2/g,
    (_full, attr: string, quote: string, rawNum: string) => {
      const num = Number(rawNum);
      if (!Number.isFinite(num)) return `${attr}=${quote}0%${quote}`;
      let clamped = num;
      if (attr === "x" || attr === "y") clamped = Math.max(-200, Math.min(200, num));
      else clamped = Math.max(100, Math.min(500, num));
      return `${attr}=${quote}${clamped}%${quote}`;
    },
  );
}

function clampBlurTag(tag: string): string {
  return tag.replace(
    /\bstdDeviation\s*=\s*(["'])([^"']+)\1/g,
    (_full, quote: string, raw: string) => {
      const parts = raw
        .trim()
        .split(/[\s,]+/)
        .map((part) => {
          const n = Number(part);
          if (!Number.isFinite(n) || n < 0) return "0";
          return String(Math.min(MAX_BLUR_STD_DEVIATION, n));
        });
      return `stdDeviation=${quote}${parts.join(" ")}${quote}`;
    },
  );
}

function clampExtremePathNumbers(d: string): string {
  // Fast path: skip regex replacement unless a 6+ digit number or scientific notation is present.
  if (!/(?:-?\d{5,}(?:\.\d+)?|-?\d+(?:\.\d+)?[eE][+-]?\d+|NaN|Infinity)/.test(d)) {
    return d;
  }
  return d.replace(
    /NaN|-?Infinity|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
    (token) => {
      const n = Number(token);
      if (!Number.isFinite(n)) return "0";
      if (Math.abs(n) <= MAX_SAFE_COORD) return token;
      return String(clampCoord(n));
    },
  );
}

function clampLineCoords(tag: string): string {
  if (!/(?:-?\d{5,}|NaN|Infinity)/.test(tag)) return tag;
  return tag.replace(
    /\b(x1|y1|x2|y2)\s*=\s*(["'])([^"']+)\2/g,
    (full, attr: string, quote: string, raw: string) => {
      const n = Number(raw);
      if (!Number.isFinite(n)) return `${attr}=${quote}0${quote}`;
      if (Math.abs(n) <= MAX_SAFE_COORD) return full;
      return `${attr}=${quote}${clampCoord(n)}${quote}`;
    },
  );
}

/**
 * Sanitize SVG markup before passing it to `@resvg/resvg-wasm` so oversized
 * glows/filters or extreme off-screen coordinates do not trigger Rust panics.
 */
export function sanitizeSvgForResvg(
  svg: string,
  targetWidth: number,
  targetHeight?: number,
): string {
  let out = svg;
  const canvasW = Number.isFinite(targetWidth) && targetWidth > 0 ? targetWidth : 1920;
  const canvasH = Number.isFinite(targetHeight) && targetHeight! > 0 ? targetHeight! : canvasW;

  if (out.includes("<filter")) {
    out = out.replace(/<filter\b[^>]*>/g, (tag) => clampFilterTag(tag, canvasW, canvasH));
  }
  if (out.includes("feGaussianBlur")) {
    out = out.replace(/<feGaussianBlur\b[^>]*>/g, clampBlurTag);
  }
  if (out.includes("<path")) {
    out = out.replace(/\bd=(["'])([^"']+)\1/g, (_full, quote: string, d: string) => {
      const safe = clampExtremePathNumbers(d);
      return safe === d ? _full : `d=${quote}${safe}${quote}`;
    });
  }
  if (out.includes("<line")) {
    out = out.replace(/<line\b[^>]*>/g, clampLineCoords);
  }
  return out;
}

export function diagnoseResvgFailure(
  svg: string,
  opts: { readonly width: number; readonly height?: number },
  cause: unknown,
): SuperImgError {
  const filterCount = (svg.match(/<filter\b/g) ?? []).length;
  const idCounts = new Map<string, number>();
  for (const match of svg.matchAll(/\bid="([^"]+)"/g)) {
    const id = match[1]!;
    idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
  }
  const duplicateIds = [...idCounts.entries()]
    .filter(([, count]) => count > 1)
    .map(([id]) => id)
    .slice(0, 8);
  const entities = [...new Set([...svg.matchAll(/\bdata-si-entity="([^"]+)"/g)].map((m) => m[1]!))].slice(0, 8);
  const causeMessage = cause instanceof Error ? cause.message : String(cause);
  const hints: string[] = [];
  if (duplicateIds.length > 0) hints.push(`duplicate SVG IDs (${duplicateIds.join(", ")})`);
  if (filterCount > 0) hints.push(`${filterCount} SVG filter(s) — check large feGaussianBlur or off-canvas glows`);
  const summary = hints.length > 0 ? ` Likely factors: ${hints.join("; ")}.` : "";

  const err = new SuperImgError(
    `Native SVG rasterization failed (${causeMessage}).${summary}`,
    "RESVG_RASTERIZE_FAILED",
    {
      width: opts.width,
      ...(opts.height !== undefined ? { height: opts.height } : {}),
      filterCount,
      duplicateIds,
      entities,
      cause: causeMessage,
    },
    "Clamp large off-canvas blurs/paths, ensure unique <defs> IDs, or render with the browser engine.",
  );
  (err as Error & { cause?: unknown }).cause = cause;
  return err;
}
