//! Code viewport camera. A transform maps content to viewport space as
//! `screen = (x, y) + zoom * content`.

import type { CodeCameraTransform } from "../types.js";

export interface CameraRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface CameraSize {
  readonly width: number;
  readonly height: number;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * Zoom is logarithmic, `z0 * (z1/z0)^p`, so it feels uniform. Translation follows
 * the zoom rather than `p`, which makes every content point travel a straight
 * screen line: no curved drift while panning and zooming together.
 */
export function interpolateLogZoomCamera(
  from: CodeCameraTransform,
  to: CodeCameraTransform,
  progress: number,
): CodeCameraTransform {
  const p = clamp(progress, 0, 1);
  if (p === 0) return { ...from };
  if (p === 1) return { ...to };
  const z0 = Math.max(1e-6, from.zoom);
  const z1 = Math.max(1e-6, to.zoom);
  const zoom = z0 * (z1 / z0) ** p;
  const weight = Math.abs(z1 - z0) < 1e-9 ? p : (zoom - z0) / (z1 - z0);
  return { x: from.x + (to.x - from.x) * weight, y: from.y + (to.y - from.y) * weight, zoom };
}

export interface FrameCameraOptions {
  readonly viewport: CameraSize;
  readonly content: CameraSize;
  readonly padding: number;
  readonly zoom?: number;
  readonly maxZoom?: number;
}

/** Centers `target` in the viewport without exposing space beyond the content. */
export function frameCamera(target: CameraRect | undefined, opts: FrameCameraOptions): CodeCameraTransform {
  const { viewport, content, padding } = opts;
  if (!target && opts.zoom === undefined) return { x: 0, y: 0, zoom: 1 };
  const rect = target ?? { x: 0, y: 0, width: content.width, height: content.height };
  const fit = Math.min(
    viewport.width / Math.max(1, rect.width + padding * 2),
    viewport.height / Math.max(1, rect.height + padding * 2),
  );
  const zoom = opts.zoom !== undefined ? Math.max(0.05, opts.zoom) : clamp(fit, 1, Math.max(1, opts.maxZoom ?? 1.8));
  const axis = (size: number, extent: number, center: number) => {
    const slack = size - zoom * extent;
    return clamp(size / 2 - zoom * center, Math.min(0, slack), Math.max(0, slack));
  };
  return {
    x: axis(viewport.width, content.width, rect.x + rect.width / 2),
    y: axis(viewport.height, content.height, rect.y + rect.height / 2),
    zoom,
  };
}
