import type { CompositionContent, MediaValue, Program, TemporalMode } from "@superimg/types";
import {
  getEdgeStdlib, declaredStdlibCapabilities, detectStdlibCapabilities,
  type PreparedStdlib,
  probeDirectorPhases,
  resolveRuntimeTemplateInfo,
} from "@superimg/core/edge-html";

export interface DescribeMediaOptions {
  probePhases?: boolean;
  stdlib?: PreparedStdlib;
  assets?: Record<string, import("@superimg/types").AssetMeta>;
  assetResolver?: (filename: string) => string;
  reducedMotion?: boolean;
}

export interface MediaRequirements {
  readonly stdlib: readonly string[];
  /** Declared asset keys and font families/specs. Dynamic lookups require host resolution. */
  readonly assets: readonly string[];
  readonly fonts: readonly string[];
  /** Only a complete compiler manifest can establish absence of a requirement. */
  readonly complete: boolean;
}

export function describeMediaRequirements(value: MediaValue | Program): MediaRequirements {
  const names = new Set<string>();
  const assets = new Set<string>();
  const fonts = new Set<string>();
  const visited = new Set<object>();
  let complete = true;
  function visit(item: MediaValue | CompositionContent) {
    if (visited.has(item)) return;
    visited.add(item);
    if ("op" in item) {
      const children = item.op === "choose"
        ? Object.values(item.paths) : item.parts.map(part => part.content);
      for (const child of children) visit(child);
      return;
    }
    if (item.kind === "interactive") {
      // Inspection must not instantiate interactive sessions or invoke providers.
      complete = false;
      return;
    }
    const media = item.kind === "collection" ? item.media : item;
    for (const key of Object.keys(media.config?.assets ?? {})) assets.add(key);
    for (const font of media.config?.fonts ?? []) fonts.add("spec" in font ? font.spec : font.family);
    const manifest = declaredStdlibCapabilities(media);
    if (!manifest) complete = false;
    for (const name of manifest ?? detectStdlibCapabilities(media)) names.add(name);
    for (const name of media.requires?.stdlib ?? []) names.add(name);
    if (media.composition) visit(media.composition.program);
  }
  visit(value);
  return { stdlib: [...names], assets: [...assets], fonts: [...fonts], complete };
}

export function checkStdlibRequirements(value: MediaValue | Program, available: readonly string[]) {
  const requirements = describeMediaRequirements(value);
  const missing = requirements.stdlib.filter(name => !available.includes(name));
  return { ...requirements, missing, ok: missing.length === 0 };
}

export type PhaseProbe =
  | { status: "ok" }
  | { status: "partial" | "unavailable"; message: string; capability?: string };

export type MediaDescription =
  | { readonly kind: "program"; readonly operation: Program["op"] }
  | { readonly kind: "interactive"; readonly size: Readonly<{ width: number; height: number }> | undefined }
  | {
    readonly kind: "media" | "collection";
    readonly media: string;
    readonly canvas: Readonly<{ width: number; height: number }>;
    readonly clock: Readonly<{ fps: number; durationSeconds: number; totalFrames: number }>;
    readonly temporal?: TemporalMode;
    readonly fonts: readonly string[];
    readonly fontCss: readonly string[];
    readonly sample: Readonly<Record<string, unknown>>;
    readonly phaseProbe?: PhaseProbe;
    readonly phases?: readonly Readonly<{ name: string; startSeconds: number; endSeconds: number }>[];
    readonly variants: readonly string[];
    readonly editions: readonly Readonly<{ id: string; width: number; height: number }>[];
    readonly retainedProgram: Program | undefined;
  };

/** Describe an authored value. Opt-in phase probing calls render once with sample data. */
export function describeMedia(value: MediaValue | Program, options: DescribeMediaOptions = {}): MediaDescription {
  if ("op" in value) return { kind: "program", operation: value.op };
  if (value.kind === "interactive") return { kind: "interactive", size: value.size };
  const media = value.kind === "collection" ? value.media : value;
  const runtime = resolveRuntimeTemplateInfo(media);
  const temporal: TemporalMode | undefined =
    media.config?.temporal ?? (runtime.isAnimated ? "once" : undefined);
  let failure: { message: string; capability?: string } | undefined;
  const phases = options.probePhases && runtime.isAnimated && !media.composition
    ? (
        probeDirectorPhases(media, {
          ...runtime,
          durationSeconds: runtime.duration,
          ...options,
          preparedStdlib: options.stdlib ?? getEdgeStdlib(),
          onError(error) {
            const capability = (error as { capability?: unknown } | null)?.capability;
            failure = {
              message: error instanceof Error ? error.message : String(error),
              ...(typeof capability === "string" ? { capability } : {}),
            };
          },
        }) ?? []
      ).map(phase => ({
        name: phase.name,
        startSeconds: phase.start * runtime.duration,
        endSeconds: phase.end * runtime.duration,
      }))
    : undefined;
  const phaseProbe: PhaseProbe | undefined = !options.probePhases ? undefined
    : !phases ? { status: "unavailable", message: "Phase probing requires a single animated template." }
    : failure ? { status: phases.length ? "partial" : "unavailable", ...failure }
    : { status: "ok" };
  return {
    ...(phaseProbe ? { phaseProbe } : {}),
    kind: value.kind,
    media: media.media,
    canvas: { width: runtime.width, height: runtime.height },
    clock: { fps: runtime.fps, durationSeconds: runtime.duration, totalFrames: runtime.totalFrames },
    ...(temporal === undefined ? {} : { temporal }),
    fonts: runtime.fonts,
    fontCss: runtime.fontCss,
    sample: { ...(media.sample ?? {}) },
    ...(phases === undefined ? {} : { phases }),
    variants: Object.keys(media.variants ?? {}),
    editions: Object.entries(media.editions ?? {}).map(([id, edition]) => ({ id, ...edition.size })),
    retainedProgram: media.composition?.program,
  };
}
