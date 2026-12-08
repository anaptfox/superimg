//! Extract domain-agnostic `OutlinePart[]` from any `MediaDefinition` or `Program`,
//! and report truthful `SuperImgCapabilities` for feature detection.

import type {
  AnyTemplateModule,
  DeterministicMediaValue,
  OutlineExtractionOptions,
  OutlinePart,
  Program,
  RetainedComposition,
} from "@superimg/types";
import { planComposition } from "../composition/plan.js";
import { probeDirectorPhases } from "../rendering/probe-phases.js";
import { parseDuration } from "../shared/utils.js";

export {
  describeCapabilities,
  SUPPORTED_BLEND_MODES,
  SUPERIMG_CAPABILITIES_VERSION,
  SUPERIMG_INSPECTION_VERSION,
} from "./capabilities.js";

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
