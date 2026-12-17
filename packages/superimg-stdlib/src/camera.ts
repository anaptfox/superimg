import { clamp01, type EasingFn } from "./easing.js";

/** World-space axis-aligned bounding box. */
export interface CameraBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Semantic camera pose in world coordinates. */
export interface CameraPose {
  /** World X coordinate centered in the viewport. */
  readonly x: number;
  /** World Y coordinate centered in the viewport. */
  readonly y: number;
  /** Zoom factor (> 0). `1` is 1:1 world-to-viewport scale; `2` zooms in 2x. */
  readonly zoom: number;
  /** Clockwise camera roll in degrees. */
  readonly rotation: number;
}

/** 2D affine transformation matrix `[a c e; b d f; 0 0 1]`. */
export interface CameraMatrix {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
}

/** Concrete viewport transform derived from a `CameraPose`. */
export interface CameraTransform {
  /** Viewport X translation of the world origin (`matrix.e`). */
  readonly x: number;
  /** Viewport Y translation of the world origin (`matrix.f`). */
  readonly y: number;
  /** Uniform world-to-viewport scale (`pose.zoom`). */
  readonly scale: number;
  /** Scene rotation in degrees (`-pose.rotation`). */
  readonly rotate: number;
  /** Exact 2D affine world-to-viewport matrix. */
  readonly matrix: CameraMatrix;
  /** SVG `matrix(a b c d e f)` transform string. */
  readonly svgTransform: string;
}

/** A single timed camera move on the frame clock. */
export interface CameraSegment {
  readonly fromFrame: number;
  readonly untilFrame: number;
  readonly from: CameraPose;
  readonly to: CameraPose;
  readonly easing?: EasingFn;
}

export interface CameraViewport {
  readonly width: number;
  readonly height: number;
}

export interface CameraFrameOptions {
  /** Fractional viewport margin on each side (e.g. `0.12` leaves 12% margin per side). */
  readonly padding?: number;
}

export interface Camera {
  /** Compute a centered pose that fits `box` inside the viewport with optional fractional padding. */
  frame(box: CameraBox, opts?: CameraFrameOptions): CameraPose;
  /** Construct a pose focused on a world-space point at the given zoom and optional rotation (degrees). */
  focus(point: { readonly x: number; readonly y: number }, zoom: number, rotation?: number): CameraPose;
  /**
   * Interpolate between two poses with logarithmic zoom (`from.zoom * (to.zoom / from.zoom) ** eased`)
   * so continuous push-ins and pull-backs feel perceptually uniform.
   */
  interpolate(from: CameraPose, to: CameraPose, progress: number, easing?: EasingFn): CameraPose;
  /** Compute the exact world-to-viewport 2D affine matrix and SVG transform string for `pose`. */
  toTransform(pose: CameraPose): CameraTransform;
  /** Evaluate multi-beat camera choreography at `frame`. */
  track(segments: readonly CameraSegment[], frame: number): CameraTransform;
}

function cleanZero(n: number): number {
  return Object.is(n, -0) || Math.abs(n) < 1e-12 ? 0 : n;
}

function formatMatrixNumber(n: number): string {
  const cleaned = cleanZero(n);
  if (Number.isInteger(cleaned)) return String(cleaned);
  return Number(cleaned.toFixed(6)).toString();
}

function safeZoom(zoom: number): number {
  return Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
}

/**
 * Create a semantic 2D camera bound to a viewport size.
 *
 * Maps world-space coordinates to viewport coordinates via exact 2D affine matrices,
 * supporting box framing, logarithmic zoom interpolation, and multi-segment frame tracks.
 */
export function createCamera(viewport: CameraViewport): Camera {
  const vw = viewport.width;
  const vh = viewport.height;

  function frame(box: CameraBox, opts?: CameraFrameOptions): CameraPose {
    const rawPadding = opts?.padding ?? 0;
    const padding = Number.isFinite(rawPadding) ? Math.max(0, Math.min(0.499, rawPadding)) : 0;
    const usable = 1 - 2 * padding;
    const availW = vw * usable;
    const availH = vh * usable;

    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    let zoom = 1;
    if (box.width > 0 && box.height > 0 && availW > 0 && availH > 0) {
      zoom = Math.min(availW / box.width, availH / box.height);
    } else if (box.width > 0 && availW > 0) {
      zoom = availW / box.width;
    } else if (box.height > 0 && availH > 0) {
      zoom = availH / box.height;
    }

    return { x: cx, y: cy, zoom: safeZoom(zoom), rotation: 0 };
  }

  function focus(
    point: { readonly x: number; readonly y: number },
    zoom: number,
    rotation = 0,
  ): CameraPose {
    return {
      x: point.x,
      y: point.y,
      zoom: safeZoom(zoom),
      rotation: Number.isFinite(rotation) ? rotation : 0,
    };
  }

  function interpolate(
    from: CameraPose,
    to: CameraPose,
    progress: number,
    easing?: EasingFn,
  ): CameraPose {
    const t = clamp01(progress);
    const eased = easing ? easing(t) : t;
    const fromZoom = safeZoom(from.zoom);
    const toZoom = safeZoom(to.zoom);

    const zoom = fromZoom * Math.pow(toZoom / fromZoom, eased);
    return {
      x: from.x + (to.x - from.x) * eased,
      y: from.y + (to.y - from.y) * eased,
      zoom: safeZoom(zoom),
      rotation: from.rotation + (to.rotation - from.rotation) * eased,
    };
  }

  function toTransform(pose: CameraPose): CameraTransform {
    const z = safeZoom(pose.zoom);
    const rotDeg = cleanZero(-pose.rotation);
    const rad = (rotDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    const a = cleanZero(z * cos);
    const b = cleanZero(z * sin);
    const c = cleanZero(-z * sin);
    const d = cleanZero(z * cos);
    const e = cleanZero(vw / 2 - (a * pose.x + c * pose.y));
    const f = cleanZero(vh / 2 - (b * pose.x + d * pose.y));

    const matrix: CameraMatrix = { a, b, c, d, e, f };
    const svgTransform = `matrix(${formatMatrixNumber(a)} ${formatMatrixNumber(b)} ${formatMatrixNumber(c)} ${formatMatrixNumber(d)} ${formatMatrixNumber(e)} ${formatMatrixNumber(f)})`;

    return {
      x: e,
      y: f,
      scale: z,
      rotate: rotDeg,
      matrix,
      svgTransform,
    };
  }

  function track(segments: readonly CameraSegment[], frameIndex: number): CameraTransform {
    if (segments.length === 0) {
      return toTransform({ x: vw / 2, y: vh / 2, zoom: 1, rotation: 0 });
    }

    const ordered = [...segments].sort((a, b) => a.fromFrame - b.fromFrame);

    if (frameIndex <= ordered[0]!.fromFrame) {
      return toTransform(ordered[0]!.from);
    }

    for (let i = 0; i < ordered.length; i++) {
      const seg = ordered[i]!;
      if (frameIndex >= seg.fromFrame && frameIndex < seg.untilFrame) {
        const span = seg.untilFrame - seg.fromFrame;
        const progress = span > 0 ? (frameIndex - seg.fromFrame) / span : 1;
        return toTransform(interpolate(seg.from, seg.to, progress, seg.easing));
      }
      const next = ordered[i + 1];
      if (next && frameIndex >= seg.untilFrame && frameIndex < next.fromFrame) {
        return toTransform(seg.to);
      }
    }

    return toTransform(ordered[ordered.length - 1]!.to);
  }

  return { frame, focus, interpolate, toTransform, track };
}
