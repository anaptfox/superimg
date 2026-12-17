import sharp from "sharp";
import {
  openMovie,
  type MovieReceipt,
  type OpenedMovie,
  type RawMovie,
} from "./open-movie.js";

export type OpenMovieInput = MovieReceipt | RawMovie;
export type VisibilityProbeRole = "target" | "control";
export type VisibilityProbeChannel = "r" | "g" | "b" | "luma";

export interface VisibilityProbe {
  readonly id: string;
  /** Center X coordinate in decoded movie pixels. */
  readonly x: number;
  /** Center Y coordinate in decoded movie pixels. */
  readonly y: number;
  /** Square patch side length in pixels centered on `{ x, y }`. Defaults to `5`. */
  readonly size?: number;
  readonly role: VisibilityProbeRole;
  /** Channel metric to compare. Defaults to `"luma"`. */
  readonly channel?: VisibilityProbeChannel;
}

export interface DeliveredVisibilityOptions {
  /** Half-open frame interval `[from, until)` on the movie clock. */
  readonly frames: { readonly from: number; readonly until: number };
  readonly probes: readonly VisibilityProbe[];
  /** Minimum absolute delta required for `"target"` probes. Defaults to `25`. */
  readonly minTargetDelta?: number;
  /** Maximum absolute delta allowed for `"control"` probes. Defaults to `25`. */
  readonly maxControlDelta?: number;
  readonly signal?: AbortSignal;
}

export interface VisibilityRgba {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

export interface VisibilityProbeObservation {
  readonly frame: number;
  readonly probeId: string;
  readonly role: VisibilityProbeRole;
  readonly channel: VisibilityProbeChannel;
  readonly beforeRgba: VisibilityRgba;
  readonly afterRgba: VisibilityRgba;
  readonly beforeValue: number;
  readonly afterValue: number;
  readonly delta: number;
  readonly absDelta: number;
}

export interface DeliveredVisibilityFailure {
  readonly frame: number;
  readonly probeId: string;
  readonly role: VisibilityProbeRole;
  readonly channel: VisibilityProbeChannel;
  readonly beforeValue: number;
  readonly afterValue: number;
  readonly delta: number;
  readonly threshold: number;
  readonly reason: string;
}

export interface DeliveredVisibilityReport {
  readonly status: "pass" | "fail" | "incomplete";
  readonly reason?: string;
  readonly framesChecked: number;
  readonly beforeSha256?: string;
  readonly afterSha256?: string;
  readonly observations: readonly VisibilityProbeObservation[];
  readonly firstFailure?: DeliveredVisibilityFailure;
}

const DEFAULT_PATCH_SIZE = 5;
const DEFAULT_MIN_TARGET_DELTA = 25;
const DEFAULT_MAX_CONTROL_DELTA = 25;

async function openAnyMovie(
  input: OpenMovieInput,
  signal?: AbortSignal,
): Promise<OpenedMovie> {
  const opts = signal ? { signal } : {};
  if ("kind" in input) {
    return openMovie(input, opts);
  }
  return openMovie(input, opts);
}

function channelValue(rgba: VisibilityRgba, channel: VisibilityProbeChannel): number {
  switch (channel) {
    case "r":
      return rgba.r;
    case "g":
      return rgba.g;
    case "b":
      return rgba.b;
    case "luma":
      return 0.2126 * rgba.r + 0.7152 * rgba.g + 0.0722 * rgba.b;
  }
}

async function readPatchRgba(
  png: Uint8Array,
  x: number,
  y: number,
  size: number,
): Promise<VisibilityRgba> {
  const half = Math.floor(size / 2);
  const left = Math.round(x) - half;
  const top = Math.round(y) - half;
  const buf = await sharp(png)
    .extract({ left, top, width: size, height: size })
    .ensureAlpha()
    .raw()
    .toBuffer();

  const pixelCount = size * size;
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;
  for (let i = 0; i < pixelCount; i++) {
    const offset = i * 4;
    r += buf[offset]!;
    g += buf[offset + 1]!;
    b += buf[offset + 2]!;
    a += buf[offset + 3]!;
  }
  return {
    r: r / pixelCount,
    g: g / pixelCount,
    b: b / pixelCount,
    a: a / pixelCount,
  };
}

function incompleteReport(
  reason: string,
  meta: { beforeSha256?: string; afterSha256?: string; framesChecked?: number } = {},
): DeliveredVisibilityReport {
  return {
    status: "incomplete",
    reason,
    framesChecked: meta.framesChecked ?? 0,
    ...(meta.beforeSha256 ? { beforeSha256: meta.beforeSha256 } : {}),
    ...(meta.afterSha256 ? { afterSha256: meta.afterSha256 } : {}),
    observations: [],
  };
}

/**
 * Decode paired frames from two delivered movies and verify that target probe patches
 * visibly changed while control probe patches remained stable.
 */
export async function checkDeliveredVisibility(
  before: OpenMovieInput,
  after: OpenMovieInput,
  options: DeliveredVisibilityOptions,
): Promise<DeliveredVisibilityReport> {
  const {
    frames,
    probes,
    minTargetDelta = DEFAULT_MIN_TARGET_DELTA,
    maxControlDelta = DEFAULT_MAX_CONTROL_DELTA,
    signal,
  } = options;

  signal?.throwIfAborted();

  if (
    !frames ||
    !Number.isSafeInteger(frames.from) ||
    !Number.isSafeInteger(frames.until) ||
    frames.from < 0 ||
    frames.from >= frames.until
  ) {
    return incompleteReport(
      "Frame range must be a non-empty half-open interval of nonnegative safe integers",
    );
  }
  if (!Array.isArray(probes) || probes.length === 0) {
    return incompleteReport("At least one visibility probe is required");
  }
  if (!Number.isFinite(minTargetDelta) || minTargetDelta < 0) {
    return incompleteReport("minTargetDelta must be a finite nonnegative number");
  }
  if (!Number.isFinite(maxControlDelta) || maxControlDelta < 0) {
    return incompleteReport("maxControlDelta must be a finite nonnegative number");
  }

  for (const probe of probes) {
    const size = probe.size ?? DEFAULT_PATCH_SIZE;
    const channel = probe.channel ?? "luma";
    if (!probe.id || typeof probe.id !== "string" || !probe.id.trim()) {
      return incompleteReport("Each probe must have a non-empty id");
    }
    if (!Number.isFinite(probe.x) || !Number.isFinite(probe.y)) {
      return incompleteReport(`Probe "${probe.id}" must have finite coordinates`);
    }
    if (!Number.isSafeInteger(size) || size < 1) {
      return incompleteReport(`Probe "${probe.id}" size must be a positive integer`);
    }
    if (probe.role !== "target" && probe.role !== "control") {
      return incompleteReport(`Probe "${probe.id}" has invalid role`);
    }
    if (!["r", "g", "b", "luma"].includes(channel)) {
      return incompleteReport(`Probe "${probe.id}" has invalid channel`);
    }
  }

  let beforeMovie: OpenedMovie | undefined;
  let afterMovie: OpenedMovie | undefined;

  try {
    [beforeMovie, afterMovie] = await Promise.all([
      openAnyMovie(before, signal),
      openAnyMovie(after, signal),
    ]);

    const { width, height } = beforeMovie.clock;
    if (width !== afterMovie.clock.width || height !== afterMovie.clock.height) {
      return incompleteReport(
        `Before (${width}x${height}) and after (${afterMovie.clock.width}x${afterMovie.clock.height}) movie dimensions differ`,
        { beforeSha256: beforeMovie.sha256, afterSha256: afterMovie.sha256 },
      );
    }

    for (const probe of probes) {
      const size = probe.size ?? DEFAULT_PATCH_SIZE;
      const half = Math.floor(size / 2);
      const left = Math.round(probe.x) - half;
      const top = Math.round(probe.y) - half;
      if (left < 0 || top < 0 || left + size > width || top + size > height) {
        return incompleteReport(
          `Probe "${probe.id}" patch (${left},${top} ${size}x${size}) exceeds movie bounds (${width}x${height})`,
          { beforeSha256: beforeMovie.sha256, afterSha256: afterMovie.sha256 },
        );
      }
    }

    const windowRange = {
      from: frames.from,
      until: frames.until,
      ...(signal ? { signal } : {}),
    };
    const [beforeWindow, afterWindow] = await Promise.all([
      beforeMovie.window(windowRange),
      afterMovie.window(windowRange),
    ]);

    const expectedCount = frames.until - frames.from;
    if (
      beforeWindow.frames.length !== expectedCount ||
      afterWindow.frames.length !== expectedCount ||
      beforeWindow.frames.some(
        (frame, index) =>
          frame.frame !== frames.from + index ||
          afterWindow.frames[index]?.frame !== frames.from + index,
      )
    ) {
      return incompleteReport("Decoded movie frames are unpaired or incomplete", {
        beforeSha256: beforeMovie.sha256,
        afterSha256: afterMovie.sha256,
      });
    }

    const observations: VisibilityProbeObservation[] = [];
    let firstFailure: DeliveredVisibilityFailure | undefined;

    for (let i = 0; i < expectedCount; i++) {
      signal?.throwIfAborted();
      const beforeFrame = beforeWindow.frames[i]!;
      const afterFrame = afterWindow.frames[i]!;

      for (const probe of probes) {
        const size = probe.size ?? DEFAULT_PATCH_SIZE;
        const channel = probe.channel ?? "luma";
        const [beforeRgba, afterRgba] = await Promise.all([
          readPatchRgba(beforeFrame.png, probe.x, probe.y, size),
          readPatchRgba(afterFrame.png, probe.x, probe.y, size),
        ]);

        const beforeValue = channelValue(beforeRgba, channel);
        const afterValue = channelValue(afterRgba, channel);
        const delta = afterValue - beforeValue;
        const absDelta = Math.abs(delta);

        observations.push({
          frame: beforeFrame.frame,
          probeId: probe.id,
          role: probe.role,
          channel,
          beforeRgba,
          afterRgba,
          beforeValue,
          afterValue,
          delta,
          absDelta,
        });

        if (!firstFailure) {
          if (probe.role === "target" && absDelta < minTargetDelta) {
            firstFailure = {
              frame: beforeFrame.frame,
              probeId: probe.id,
              role: "target",
              channel,
              beforeValue,
              afterValue,
              delta,
              threshold: minTargetDelta,
              reason: `Target probe "${probe.id}" changed by ${absDelta.toFixed(2)} (< ${minTargetDelta})`,
            };
          } else if (probe.role === "control" && absDelta > maxControlDelta) {
            firstFailure = {
              frame: beforeFrame.frame,
              probeId: probe.id,
              role: "control",
              channel,
              beforeValue,
              afterValue,
              delta,
              threshold: maxControlDelta,
              reason: `Control probe "${probe.id}" changed by ${absDelta.toFixed(2)} (> ${maxControlDelta})`,
            };
          }
        }
      }
    }

    return {
      status: firstFailure ? "fail" : "pass",
      framesChecked: expectedCount,
      beforeSha256: beforeMovie.sha256,
      afterSha256: afterMovie.sha256,
      observations,
      ...(firstFailure ? { firstFailure } : {}),
    };
  } catch (error) {
    if (signal?.aborted) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    return incompleteReport(reason, {
      ...(beforeMovie ? { beforeSha256: beforeMovie.sha256 } : {}),
      ...(afterMovie ? { afterSha256: afterMovie.sha256 } : {}),
    });
  } finally {
    await Promise.allSettled([
      beforeMovie?.dispose(),
      afterMovie?.dispose(),
    ]);
  }
}
