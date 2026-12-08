//! Pure zero-dependency runtime capability descriptors shared across
//! `@foxworth/superimg/protocol` and `@superimg/core/runtime`.

import type { MediaBlendMode, SuperImgCapabilities } from "@superimg/types";

export const SUPPORTED_BLEND_MODES: readonly MediaBlendMode[] = Object.freeze([
  "normal",
  "multiply",
  "screen",
  "overlay",
  "darken",
  "lighten",
  "color-dodge",
  "color-burn",
  "hard-light",
  "soft-light",
  "difference",
  "exclusion",
]);

export const SUPERIMG_CAPABILITIES_VERSION = "0.2.0";
export const SUPERIMG_INSPECTION_VERSION = 2;

function detectRuntimeProfile(): "node" | "browser" | "edge" {
  const g = globalThis as Record<string, unknown>;
  if (typeof g.window !== "undefined" && typeof g.document !== "undefined") {
    return "browser";
  }
  const proc = g.process as { versions?: { node?: string } } | undefined;
  if (proc?.versions?.node) {
    return "node";
  }
  return "edge";
}

/**
 * Describe the truthful runtime capabilities available in the current host
 * environment (or merged with explicit host/player overrides).
 */
export function describeCapabilities(
  overrides: Partial<SuperImgCapabilities> = {},
): SuperImgCapabilities {
  const profile = overrides.runtimeProfile ?? detectRuntimeProfile();
  const g = globalThis as Record<string, unknown>;
  const hasWebAudio =
    profile === "browser" &&
    (typeof g.AudioContext === "function" || typeof g.webkitAudioContext === "function");
  const hasWebCodecs =
    profile === "browser" &&
    typeof g.VideoEncoder === "function" &&
    typeof g.AudioEncoder === "function";

  const base: SuperImgCapabilities = {
    version: SUPERIMG_CAPABILITIES_VERSION,
    inspectionVersion: SUPERIMG_INSPECTION_VERSION,
    blendModes: SUPPORTED_BLEND_MODES,
    svgLane: true,
    audioPreview: hasWebAudio,
    browserAudioExport: hasWebCodecs || profile === "browser",
    webCodecs: hasWebCodecs,
    nativeDisplayList: true,
    nativeSurfaces: profile === "node",
    hitTest: true,
    reducedMotion: true,
    codecs:
      profile === "node"
        ? ["h264", "vp9", "av1", "prores", "gif", "png", "jpeg", "webp", "svg"]
        : profile === "browser"
          ? hasWebCodecs
            ? ["h264", "vp9", "gif", "png", "jpeg", "webp", "svg"]
            : ["png", "jpeg", "webp", "svg"]
          : ["png", "svg"],
    runtimeProfile: profile,
  };

  return Object.freeze({
    ...base,
    ...overrides,
  });
}
