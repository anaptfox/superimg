//! Canonical deterministic media definitions and authoring helpers.
//!
//! `video()`, `image()`, `svg()`, and `ogImage()` are the concise authoring
//! surface. They all lower to the same `MediaDefinition` returned by `define()`.
//! Delivery destinations and file paths are deliberately absent from this layer.

import { createStateBinder } from "./frame-state.js";
import {
  normalizeInputSchema,
  resolveInputDefaults,
  validateInputValues,
  type InferInputs,
  type MediaInputSchema,
  type MediaInputsSpec,
} from "./inputs.js";
import type { FontInput } from "./fonts.js";
import type { JsonObject } from "./json.js";
import type { RenderOutput } from "./media-node.js";
import type {
  Medium,
  Duration,
  RenderContext,
  FrameState,
  MediaFacts,
  ReportFact,
  AssetMeta,
  AssetDeclaration,
  TemplateConfig,
  TailwindConfig,
  TemplateModule,
  TemporalMode,
  FrameReadinessPolicy,
  BackgroundValue,
  WatermarkValue,
} from "./types.js";
import type { AudioValue } from "./audio.js";
import type { ImageStdlib, SvgStdlib, SvgAnimatedStdlib } from "./stdlib.js";
import type { ResolveFn } from "./resolve.js";
import type { RetainedComposition } from "./composition.js";

/** Pixel dimensions owned by the authored media, independent of delivery. */
export interface CanvasSize {
  width: number;
  height: number;
}

export type DeterministicMediaKind = "video" | "image" | "svg";

export type DefaultMediaFormat<TKind extends DeterministicMediaKind> =
  TKind extends "video" ? "mp4"
  : TKind extends "svg" ? "svg"
  : "png";

/** Render context for a static HTML definition. */
export interface ImageRenderContext<TData = JsonObject> {
  report: ReportFact;
  std: ImageStdlib;
  measureText?: import("./types.js").ContextTextMeasurer;
  width: number;
  height: number;
  aspectRatio: number;
  isPortrait: boolean;
  isLandscape: boolean;
  isSquare: boolean;
  data: TData;
  assets: Record<string, AssetMeta>;
  asset: (filename: string) => string;
  /** Whether the host or viewer prefers reduced motion. */
  readonly reducedMotion?: boolean;
}

/** Render context for a static SVG definition. */
export interface SvgRenderContext<TData = JsonObject> {
  report: ReportFact;
  std: SvgStdlib;
  measureText?: import("./types.js").ContextTextMeasurer;
  width: number;
  height: number;
  aspectRatio: number;
  isPortrait: boolean;
  isLandscape: boolean;
  isSquare: boolean;
  duration?: number;
  data: TData;
  assets: Record<string, AssetMeta>;
  asset: (filename: string) => string;
  /** Whether the host or viewer prefers reduced motion. */
  readonly reducedMotion?: boolean;
}

/** Animated SVG remains available through the lower-level `define()` API. */
export type SvgAnimatedRenderContext<TData = JsonObject, S = undefined> = Omit<
  RenderContext<TData, S>,
  "std"
> & { std: SvgAnimatedStdlib };

/** A responsive art-direction override for one exact canvas. */
export interface MediaEdition<TData, TContext> {
  size: CanvasSize;
  render?: (ctx: TContext) => RenderOutput;
}

type ReservedVariantField =
  | "width"
  | "height"
  | "size"
  | "fps"
  | "duration"
  | "temporal"
  | "loop"
  | "format"
  | "codec"
  | "path"
  | "filename";

/** A root-level shallow patch to data. Arrays and nested values replace. */
export type MediaVariantPatch<TData> = Partial<TData> & {
  readonly [K in ReservedVariantField]?: never;
};

export type MediaEditions<TData, TContext> = Readonly<
  Record<string, MediaEdition<TData, TContext>>
>;

export type MediaVariants<TData> = Readonly<
  Record<string, MediaVariantPatch<TData>>
>;

interface DefinitionExtras<TData, TContext> {
  /** Explicit stdlib capabilities required by this media. Useful when source analysis cannot see aliases or minified code. */
  requires?: Readonly<{ stdlib?: readonly import("./render-capabilities.js").StdlibCapabilityName[] }>;
  facts?: () => MediaFacts;
  /** Optional typed ViewModel inputs contract for live player/Studio binding and TS/Swift/Kotlin codegen. */
  inputs?: MediaInputsSpec;
  /** Optional deterministic interactive state machine (`defineStateMachine(...)`) evaluated by live web & native players. */
  stateMachine?: unknown;
  editions?: MediaEditions<TData, TContext>;
  variants?: MediaVariants<TData>;
}

/**
 * The one canonical deterministic authoring value understood by compilers,
 * players, collections, and adapters.
 */
export type MediaDefinition<
  TData = JsonObject,
  TKind extends DeterministicMediaKind = DeterministicMediaKind,
  TContext = RenderContext<TData>,
> = Omit<TemplateModule<TData>, "render"> &
  DefinitionExtras<TData, TContext> & {
    readonly kind: "media";
    readonly media: TKind;
    /** Format used only when no destination or custom rendition is requested. */
    readonly fallbackFormat: DefaultMediaFormat<TKind>;
    /** Authored frame time used only when an export explicitly requests a poster. */
    readonly poster?: Duration;
    /** Retained authored structure for a projected composition. */
    readonly composition?: RetainedComposition;
    render: (ctx: TContext) => RenderOutput;
  };

/** Data visible to render, including controls and extra sample fields. */
export type DataOf<T> = T extends { render: (ctx: infer Context) => unknown }
  ? Context extends { data: infer Data } ? Data : never
  : never;

export type VideoDefinition<TData = JsonObject> = MediaDefinition<
  TData,
  "video",
  RenderContext<TData>
> & { readonly animated: true; readonly medium: "html" };

export type ImageDefinition<TData = JsonObject> = MediaDefinition<
  TData,
  "image",
  ImageRenderContext<TData>
> & { readonly animated: false; readonly medium: "html" };

export type SvgDefinition<TData = JsonObject> = MediaDefinition<
  TData,
  "svg",
  SvgRenderContext<TData>
> & { readonly animated: false; readonly medium: "svg" };

export type DeterministicMediaDefinition<TData = unknown> =
  | MediaDefinition<TData, "video", RenderContext<TData>>
  | MediaDefinition<TData, "image", ImageRenderContext<TData>>
  | MediaDefinition<TData, "svg", SvgRenderContext<TData>>
  | MediaDefinition<TData, "svg", SvgAnimatedRenderContext<TData>>;

/** A config that makes a definition animated. */
export type AnimatedConfig = TemplateConfig & { fps: number; duration: Duration };

/** Animated when duration is supplied by `resolve()`. */
export type ResolveAnimatedConfig = TemplateConfig & {
  fps: number;
  duration?: Duration;
};

export type StaticConfig = TemplateConfig;

export type AnimatedTemplateModule<
  TData = JsonObject,
  M extends Medium = Medium,
> = MediaDefinition<
  TData,
  M extends "svg" ? "svg" : "video",
  M extends "svg" ? SvgAnimatedRenderContext<TData> : RenderContext<TData>
> & {
  readonly medium: M;
  readonly animated: true;
};

export type StaticTemplateModule<
  TData = JsonObject,
  M extends Medium = Medium,
> = MediaDefinition<
  TData,
  M extends "svg" ? "svg" : "image",
  M extends "svg" ? SvgRenderContext<TData> : ImageRenderContext<TData>
> & {
  readonly medium: M;
  readonly animated: false;
};

interface DefineShared<TData, TContext> extends DefinitionExtras<TData, TContext> {
  sample?: TData;
  resolve?: ResolveFn<TData>;
  render: (ctx: TContext) => RenderOutput;
}

export interface DefineSvgAnimatedInput<TData = JsonObject>
  extends DefineShared<TData, SvgAnimatedRenderContext<TData>> {
  medium: "svg";
  config: AnimatedConfig | ResolveAnimatedConfig;
  poster?: Duration;
  loop?: boolean;
}

export interface DefineSvgStaticInput<TData = JsonObject>
  extends DefineShared<TData, SvgRenderContext<TData>> {
  medium: "svg";
  config?: StaticConfig;
  poster?: never;
}

export interface DefineHtmlAnimatedInput<TData = JsonObject>
  extends DefineShared<TData, RenderContext<TData>> {
  medium?: "html";
  config: AnimatedConfig | ResolveAnimatedConfig;
  poster?: Duration;
  loop?: boolean;
}

export interface DefineHtmlStaticInput<TData = JsonObject>
  extends DefineShared<TData, ImageRenderContext<TData>> {
  medium?: "html";
  config?: StaticConfig;
  poster?: never;
}

export type DefineInput<TData = JsonObject> =
  | DefineSvgAnimatedInput<TData>
  | DefineSvgStaticInput<TData>
  | DefineHtmlAnimatedInput<TData>
  | DefineHtmlStaticInput<TData>;

interface StatefulInput<S> {
  state: FrameState<S>;
  checkpointEvery?: number;
}

type StatefulDefineInput<TData, S, M extends Medium> = (
  M extends "svg" ? { medium: "svg" } : { medium?: "html" }
) & DefineShared<TData, M extends "svg"
  ? SvgAnimatedRenderContext<TData, NoInfer<S>>
  : RenderContext<TData, NoInfer<S>>
> & StatefulInput<S> & {
  config: AnimatedConfig | ResolveAnimatedConfig;
  poster?: Duration;
  loop?: boolean;
};

type AnyDefineInput<TData, S> = DefineInput<TData> | StatefulDefineInput<TData, S, Medium>;

export type { TailwindConfig, AssetDeclaration };

// Infer controls only from the schema. A sample may omit any control with a
// default and add application data, but cannot change the control's value type.
type RecipeData<Sample, Fields extends MediaInputSchema> =
  string extends keyof Fields ? Sample
  : InferInputs<Fields> & {
    [K in keyof Sample as string extends K ? never : K extends keyof Fields ? never : K]: Sample[K]
  };

type WithInputs<Recipe, Sample, Fields extends MediaInputSchema> =
  Recipe extends unknown ? Omit<Recipe, "inputs" | "sample"> & {
    inputs?: MediaInputsSpec<Fields>;
    sample?: Sample & (string extends keyof Fields ? unknown : Partial<InferInputs<NoInfer<Fields>>>);
  } : never;

function checkedPatch<T extends object>(schema: MediaInputSchema, patch: T, label: string): T {
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) {
    throw new TypeError(`${label} must be an object when inputs are declared.`);
  }
  const result = validateInputValues(schema, patch as Record<string, unknown>);
  if (!result.ok) {
    throw new TypeError(`${label}: ${result.issues.map(issue => issue.message).join(" ")}`);
  }
  // Undefined controls mean "no override". Keep application data (for
  // example a transient event list) outside the serializable input schema.
  const out = { ...patch };
  for (const key of Object.keys(schema)) {
    if (out[key as keyof T] === undefined) delete out[key as keyof T];
  }
  return out;
}

export function define<TData = JsonObject, S = unknown, const Fields extends MediaInputSchema = MediaInputSchema>(
  input: WithInputs<StatefulDefineInput<RecipeData<TData, Fields>, S, "svg">, TData, Fields>,
): AnimatedTemplateModule<RecipeData<TData, Fields>, "svg">;
export function define<TData = JsonObject, S = unknown, const Fields extends MediaInputSchema = MediaInputSchema>(
  input: WithInputs<StatefulDefineInput<RecipeData<TData, Fields>, S, "html">, TData, Fields>,
): AnimatedTemplateModule<RecipeData<TData, Fields>, "html">;
export function define<TData = JsonObject, const Fields extends MediaInputSchema = MediaInputSchema>(
  input: WithInputs<DefineSvgAnimatedInput<RecipeData<TData, Fields>>, TData, Fields>,
): AnimatedTemplateModule<RecipeData<TData, Fields>, "svg">;
export function define<TData = JsonObject, const Fields extends MediaInputSchema = MediaInputSchema>(
  input: WithInputs<DefineSvgStaticInput<RecipeData<TData, Fields>>, TData, Fields>,
): StaticTemplateModule<RecipeData<TData, Fields>, "svg">;
export function define<TData = JsonObject, const Fields extends MediaInputSchema = MediaInputSchema>(
  input: WithInputs<DefineHtmlAnimatedInput<RecipeData<TData, Fields>>, TData, Fields>,
): AnimatedTemplateModule<RecipeData<TData, Fields>, "html">;
export function define<TData = JsonObject, const Fields extends MediaInputSchema = MediaInputSchema>(
  input: WithInputs<DefineHtmlStaticInput<RecipeData<TData, Fields>>, TData, Fields>,
): StaticTemplateModule<RecipeData<TData, Fields>, "html">;
export function define<TData, S, const Fields extends MediaInputSchema = MediaInputSchema>(
  input: WithInputs<AnyDefineInput<RecipeData<TData, Fields>, S>, TData, Fields>,
): MediaDefinition<RecipeData<TData, Fields>>;

export function define(input: AnyDefineInput<JsonObject, unknown>): MediaDefinition {
  const medium: Medium = input.medium ?? "html";
  const config = "loop" in input && input.loop !== undefined
    ? { ...input.config, temporal: input.loop ? "loop" as const : "once" as const }
    : input.config;
  const hasResolve = typeof input.resolve === "function";
  const animated =
    !!config &&
    typeof config.fps === "number" &&
    (config.duration != null || hasResolve);
  let render = input.render as MediaDefinition["render"];
  let editions = input.editions as MediaDefinition["editions"];
  if ("state" in input) {
    if (!animated) throw new TypeError("Frame state requires animated media");
    const bind = createStateBinder(input.state, input.checkpointEvery);
    type StatefulRender = (ctx: RenderContext<JsonObject, unknown>) => RenderOutput;
    render = bind(input.render as StatefulRender);
    if (input.editions) {
      editions = Object.fromEntries(Object.entries(input.editions).map(([id, edition]) => [
        id,
        edition.render ? { ...edition, render: bind(edition.render as StatefulRender) } : edition,
      ])) as MediaDefinition["editions"];
    }
  }
  const normalizedInputs: MediaInputSchema | undefined =
    input.inputs !== undefined ? normalizeInputSchema(input.inputs) : undefined;
  let resolvedSample = input.sample;
  let variants = input.variants;
  if (normalizedInputs) {
    resolvedSample = {
      ...resolveInputDefaults(normalizedInputs),
      ...(input.sample === undefined ? {} : checkedPatch(normalizedInputs, input.sample, "sample")),
    };
    if (variants) {
      variants = Object.fromEntries(Object.entries(variants).map(([id, patch]) => [
        id, checkedPatch(normalizedInputs, patch, `variant "${id}"`),
      ]));
    }
  }
  return {
    kind: "media",
    media: medium === "svg" ? "svg" : animated ? "video" : "image",
    fallbackFormat: medium === "svg" ? "svg" : animated ? "mp4" : "png",
    medium,
    animated,
    render,
    ...(input.requires !== undefined ? { requires: input.requires } : {}),
    ...(input.facts !== undefined ? { facts: input.facts } : {}),
    ...(normalizedInputs !== undefined ? { inputs: normalizedInputs } : {}),
    ...(input.stateMachine !== undefined ? { stateMachine: input.stateMachine } : {}),
    ...(config !== undefined ? { config } : {}),
    ...(resolvedSample !== undefined ? { sample: resolvedSample } : {}),
    ...(input.resolve !== undefined ? { resolve: input.resolve } : {}),
    ...(editions !== undefined ? { editions } : {}),
    ...(variants !== undefined ? { variants } : {}),
    ...("poster" in input && input.poster !== undefined ? { poster: input.poster } : {}),
  };
}

interface SharedRecipe<TData, TContext> extends DefinitionExtras<TData, TContext> {
  nativeModuleSets?: TemplateConfig["nativeModuleSets"];
  size?: CanvasSize;
  sample?: TData;
  resolve?: ResolveFn<TData>;
  render: (ctx: TContext) => RenderOutput;
  fonts?: readonly FontInput[];
  inlineCss?: string[];
  stylesheets?: string[];
  tailwind?: boolean | TailwindConfig;
  readiness?: FrameReadinessPolicy;
  assets?: Record<string, AssetDeclaration>;
  background?: BackgroundValue;
  watermark?: WatermarkValue;
  audio?: AudioValue;
}

interface VideoInputBase<TData = JsonObject>
  extends SharedRecipe<TData, RenderContext<TData>> {
  fps?: number;
  temporal?: TemporalMode;
  poster?: Duration;
  loop?: boolean;
}

type VideoTiming<TData> = { duration: Duration } | { resolve: ResolveFn<TData>; duration?: Duration };

export type VideoInput<TData = JsonObject> = VideoInputBase<TData> & VideoTiming<TData>;

type StatefulVideoInput<TData, S> = Omit<VideoInputBase<TData>, "render" | "editions">
  & SharedRecipe<TData, RenderContext<TData, NoInfer<S>>> & VideoTiming<TData> & StatefulInput<S>;

export interface ImageInput<TData = JsonObject>
  extends SharedRecipe<TData, ImageRenderContext<TData>> {}

export interface SvgInput<TData = JsonObject>
  extends SharedRecipe<TData, SvgRenderContext<TData>> {}

function recipeConfig(
  input: SharedRecipe<unknown, unknown>,
  defaults: CanvasSize,
): TemplateConfig {
  const size = input.size ?? defaults;
  return {
    width: size.width,
    height: size.height,
    ...(input.fonts !== undefined ? { fonts: input.fonts } : {}),
    ...(input.inlineCss !== undefined ? { inlineCss: input.inlineCss } : {}),
    ...(input.stylesheets !== undefined ? { stylesheets: input.stylesheets } : {}),
    ...(input.tailwind !== undefined ? { tailwind: input.tailwind } : {}),
    ...(input.readiness !== undefined ? { readiness: input.readiness } : {}),
    ...(input.assets !== undefined ? { assets: input.assets } : {}),
    ...(input.nativeModuleSets !== undefined ? { nativeModuleSets: input.nativeModuleSets } : {}),
    ...(input.background !== undefined ? { background: input.background } : {}),
    ...(input.watermark !== undefined ? { watermark: input.watermark } : {}),
    ...(input.audio !== undefined ? { audio: input.audio } : {}),
  };
}

/** Concise animated-media recipe. Defaults to 1920x1080 at 30 fps. */
export function video<TData = JsonObject, S = unknown, const Fields extends MediaInputSchema = MediaInputSchema>(
  input: WithInputs<StatefulVideoInput<RecipeData<TData, Fields>, S>, TData, Fields>,
): VideoDefinition<RecipeData<TData, Fields>>;
export function video<TData = JsonObject, const Fields extends MediaInputSchema = MediaInputSchema>(
  input: WithInputs<VideoInput<RecipeData<TData, Fields>>, TData, Fields>,
): VideoDefinition<RecipeData<TData, Fields>>;
export function video<TData>(input: VideoInput<TData> | StatefulVideoInput<TData, unknown>): VideoDefinition<TData> {
  const config: AnimatedConfig | ResolveAnimatedConfig = {
    ...recipeConfig(input as SharedRecipe<unknown, unknown>, { width: 1920, height: 1080 }),
    fps: input.fps ?? 30,
    ...(input.duration !== undefined ? { duration: input.duration } : {}),
    temporal: input.temporal ?? "once",
  };
  return define({ ...input, medium: "html", config }) as VideoDefinition<TData>;
}

/** Concise raster still recipe. Defaults to 1920x1080. */
export function image<TData = JsonObject, const Fields extends MediaInputSchema = MediaInputSchema>(
  input: WithInputs<ImageInput<RecipeData<TData, Fields>>, TData, Fields>,
): ImageDefinition<RecipeData<TData, Fields>>;
export function image<TData = JsonObject>(input: ImageInput<TData>): ImageDefinition<TData> {
  const config = recipeConfig(
    input as SharedRecipe<unknown, unknown>,
    { width: 1920, height: 1080 },
  );
  return define({ ...input, medium: "html", config }) as ImageDefinition<TData>;
}

/** Concise vector still recipe. Defaults to 1920x1080. */
export function svg<TData = JsonObject, const Fields extends MediaInputSchema = MediaInputSchema>(
  input: WithInputs<SvgInput<RecipeData<TData, Fields>>, TData, Fields>,
): SvgDefinition<RecipeData<TData, Fields>>;
export function svg<TData = JsonObject>(input: SvgInput<TData>): SvgDefinition<TData> {
  const config = recipeConfig(
    input as SharedRecipe<unknown, unknown>,
    { width: 1920, height: 1080 },
  );
  return define({ ...input, medium: "svg", config }) as SvgDefinition<TData>;
}

/** Open Graph still recipe. Defaults to 1200x630. */
export function ogImage<TData = JsonObject, const Fields extends MediaInputSchema = MediaInputSchema>(
  input: WithInputs<ImageInput<RecipeData<TData, Fields>>, TData, Fields>,
): ImageDefinition<RecipeData<TData, Fields>>;
export function ogImage<TData = JsonObject>(input: ImageInput<TData>): ImageDefinition<TData> {
  const config = recipeConfig(
    input as SharedRecipe<unknown, unknown>,
    { width: 1200, height: 630 },
  );
  return define({ ...input, medium: "html", config }) as ImageDefinition<TData>;
}

export function isAnimatedTemplate<TData>(
  media: MediaDefinition<TData>,
): media is AnimatedTemplateModule<TData> {
  return media.animated === true;
}

export function isStaticTemplate<TData>(
  media: MediaDefinition<TData>,
): media is StaticTemplateModule<TData> {
  return media.animated === false;
}
