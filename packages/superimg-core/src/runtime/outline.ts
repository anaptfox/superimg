//! Extract domain-agnostic `OutlinePart[]` from any `MediaDefinition` or `Program`,
//! and report truthful `SuperImgCapabilities` for feature detection.

import type {
  AnyTemplateModule,
  DeterministicMediaValue,
  MediaBlendMode,
  OutlineExtractionOptions,
  OutlinePart,
  Program,
  RetainedComposition,
  SuperImgCapabilities,
} from "@superimg/types";
import { planComposition } from "../composition/plan.js";
import { probeDirectorPhases } from "../rendering/probe-phases.js";
import { parseDuration } from "../shared/utils.js";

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

function isProgram(value: unknown): value is Program {
  return (
    typeof value === "object" &&
    value !== null &&
    "op" in value &&
    ((value as Program).op === "sequence" ||
      (value as Program).op === "together" ||
      (value as Program).op === "choose")
  );
}

function humanizePartId(id: string): string {
  const leaf = id.includes("/") ? id.slice(id.lastIndexOf("/") + 1) : id;
  if (!leaf) return id;
  return leaf
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function readDurationSeconds(
  media: AnyTemplateModule | DeterministicMediaValue,
  fps: number,
): number {
  const raw = media.config?.duration;
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.max(0, raw);
  if (typeof raw === "string") return Math.max(0, parseDuration(raw, "duration", fps));
  return 0;
}

/**
 * Extract an ordered list of domain-agnostic `OutlinePart` entries from a
 * `Program` or `MediaDefinition`:
 * 1. For a `Program` (or a timed `MediaDefinition` produced by `time()`), uses
 *    the deterministic composition leaf schedule.
 * 2. For an animated `MediaDefinition` using `ctx.director(...)`, probes the
 *    director's phases/acts.
 * 3. Otherwise emits a single whole-work part (`id: "main"`).
 */
export function extractOutlineParts(
  input: AnyTemplateModule | DeterministicMediaValue | Program,
  options: OutlineExtractionOptions = {},
): readonly OutlinePart[] {
  if (isProgram(input)) {
    const fps = options.fps ?? 30;
    const plan = planComposition(input, {
      fps,
      size: {
        width: options.width ?? 1920,
        height: options.height ?? 1080,
      },
      ...(options.routes ? { routes: options.routes } : {}),
    });
    return plan.leaves.map((leaf) => ({
      id: leaf.path,
      label: humanizePartId(leaf.path),
      startSeconds: Number((leaf.startFrame / plan.fps).toFixed(4)),
      endSeconds: Number((leaf.endFrame / plan.fps).toFixed(4)),
    }));
  }

  const mod = input as AnyTemplateModule & { readonly composition?: RetainedComposition };
  if (mod.composition?.schedule?.leaves?.length) {
    const fps = mod.composition.schedule.fps || mod.config?.fps || options.fps || 30;
    return mod.composition.schedule.leaves.map((leaf) => ({
      id: leaf.path,
      label: humanizePartId(leaf.path),
      startSeconds: Number((leaf.startFrame / fps).toFixed(4)),
      endSeconds: Number((leaf.endFrame / fps).toFixed(4)),
    }));
  }

  const fps = options.fps ?? mod.config?.fps ?? 30;
  const durationSeconds = readDurationSeconds(mod, fps);
  if (durationSeconds > 0) {
    const phases = probeDirectorPhases(mod, {
      fps,
      durationSeconds,
      ...(options.width !== undefined ? { width: options.width } : {}),
      ...(options.height !== undefined ? { height: options.height } : {}),
      ...(options.data ? { data: options.data } : {}),
    });
    if (phases && phases.length > 0) {
      return phases.map((phase) => ({
        id: phase.name,
        label: humanizePartId(phase.name),
        startSeconds: Number((phase.start * durationSeconds).toFixed(4)),
        endSeconds: Number((phase.end * durationSeconds).toFixed(4)),
      }));
    }
  }

  return [
    {
      id: "main",
      label: "Main",
      startSeconds: 0,
      endSeconds: Number(durationSeconds.toFixed(4)),
    },
  ];
}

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
