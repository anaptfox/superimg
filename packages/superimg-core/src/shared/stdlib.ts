//! Shared stdlib construction - used by create-render-context and other runtime code

import type { Stdlib } from "@superimg/types";
import type * as math from "@superimg/stdlib/math";
import type * as color from "@superimg/stdlib/color";
import type * as text from "@superimg/stdlib/text";
import type * as date from "@superimg/stdlib/date";
import type * as responsive from "@superimg/stdlib/responsive";
import type * as subtitle from "@superimg/stdlib/subtitle";
import type * as code from "@superimg/stdlib/code";
import type { createDirector, mergeMotion } from "@superimg/stdlib/director";
import type { layoutTimeline } from "@superimg/stdlib/layout-timeline";
import type { oscillate, loop, pingpong, wiggle } from "@superimg/stdlib/oscillate";
import type { onN, exposure } from "@superimg/stdlib/exposure";
import type { noise, boil } from "@superimg/stdlib/noise";
import type { spring } from "@superimg/stdlib/spring";
import {
  clamp01,
  EASING_NAMES,
  type EasingFn,
} from "@superimg/stdlib/easing";
import * as easingFunctions from "@superimg/stdlib/easing";
import type { stagger } from "@superimg/stdlib/stagger";
import type { interpolate as interpolateNumber } from "@superimg/stdlib/interpolate-number";
import type { interpolateColor } from "@superimg/stdlib/interpolate";
import type { timing } from "@superimg/stdlib/timing";
import type { phases } from "@superimg/stdlib/phase-recipes";
import type { motion } from "@superimg/stdlib/motion-presets";
import type { getSafeArea, getSafeBox } from "@superimg/stdlib/safe-area";
import type { path, createMotionPath } from "@superimg/stdlib/path";
import type * as svgBase from "@superimg/stdlib/svg/base";
import type * as svgRough from "@superimg/stdlib/svg/rough";
import type * as layout from "@superimg/stdlib/layout";
import type * as viz from "@superimg/stdlib/viz";
import type { ready } from "@superimg/stdlib/ready";
import type { video as mediaVideo, youtube as mediaYoutube } from "@superimg/stdlib/media";
import type { sync as videoSync } from "@superimg/stdlib/video";
import type { createTrack } from "@superimg/stdlib/track";

export type StaticStdlib = Omit<Stdlib, "video" | "media" | "px" | "scale">;

export interface MediaCapabilityPack {
  readonly video: typeof mediaVideo;
  readonly youtube: typeof mediaYoutube;
}

const MEDIA_PACK_SYMBOL = Symbol.for("superimg.stdlib.mediaPack");
const VIDEO_SYNC_SYMBOL = Symbol.for("superimg.stdlib.videoSync");
const DIRECTOR_FACTORY_SYMBOL = Symbol.for("superimg.stdlib.directorFactory");
const TRACK_FACTORY_SYMBOL = Symbol.for("superimg.stdlib.trackFactory");

function defineSlot(target: StaticStdlib, key: symbol, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: false,
    configurable: true,
    writable: true,
  });
}

export function setMediaPack(target: StaticStdlib, pack: MediaCapabilityPack): void {
  defineSlot(target, MEDIA_PACK_SYMBOL, pack);
}

export function getMediaPack(target: StaticStdlib): MediaCapabilityPack | undefined {
  return (target as unknown as Record<symbol, MediaCapabilityPack | undefined>)[MEDIA_PACK_SYMBOL];
}

export function setVideoSync(target: StaticStdlib, syncFn: typeof videoSync): void {
  defineSlot(target, VIDEO_SYNC_SYMBOL, syncFn);
}

export function getVideoSync(target: StaticStdlib): typeof videoSync | undefined {
  return (target as unknown as Record<symbol, typeof videoSync | undefined>)[VIDEO_SYNC_SYMBOL];
}

export function setDirectorFactory(target: StaticStdlib, factory: typeof createDirector): void {
  defineSlot(target, DIRECTOR_FACTORY_SYMBOL, factory);
}

export function getDirectorFactory(target: StaticStdlib): typeof createDirector | undefined {
  return (target as unknown as Record<symbol, typeof createDirector | undefined>)[DIRECTOR_FACTORY_SYMBOL];
}

export function setTrackFactory(target: StaticStdlib, factory: typeof createTrack): void {
  defineSlot(target, TRACK_FACTORY_SYMBOL, factory);
}

export function getTrackFactory(target: StaticStdlib): typeof createTrack | undefined {
  return (target as unknown as Record<symbol, typeof createTrack | undefined>)[TRACK_FACTORY_SYMBOL];
}

function missingCapability(name: string): never {
  const binding = name === "mermaid" || name === "lottie" ? name + "Pack" : name;
  const optional = ["rough", "code", "date", "viz", "katex", "mermaid", "lottie"].includes(name);
  const remediation = optional
    ? `Import { ${binding} } from "@foxworth/superimg/stdlib/${name}" and use prepareEdgeStdlib({ packs: [${binding}] }).`
    : name === "three"
      ? "Use Player/createRenderPlan with the required capability."
      : `Include "${name}" in prepareEdgeStdlib() or use the default stdlib.`;
  throw Object.assign(new Error(`SuperImg stdlib capability "${name}" was not prepared. ${remediation}`),
    { code: "SUPERIMG_STDLIB_MISSING", capability: name, remediation });
}

function missingNamespace(name: string): unknown {
  const callable = () => missingCapability(name);
  return new Proxy(callable, {
    get: () => missingNamespace(name),
    apply: () => missingCapability(name),
  });
}

// Keep direct compiled-template evaluation compatible without pulling the
// optional interpolate entry (and its split-chunk runtime) into every Player.
const baseInterpolate: typeof interpolateNumber = (
  progress,
  inputRange,
  outputRange,
  easing,
) => {
  if (inputRange.length < 2) throw new Error("interpolate: inputRange must have at least 2 values");
  if (inputRange.length !== outputRange.length) {
    throw new Error("interpolate: inputRange and outputRange must have the same length");
  }
  const last = inputRange.length - 1;
  if (progress <= inputRange[0]!) return outputRange[0]!;
  if (progress >= inputRange[last]!) return outputRange[last]!;
  let index = 1;
  while (index < last && progress > inputRange[index]!) index += 1;
  const start = inputRange[index - 1]!;
  const end = inputRange[index]!;
  const span = end - start;
  const segment = clamp01(span === 0 ? 0 : (progress - start) / span);
  const easingFn = typeof easing === "function"
    ? easing
    : easing === undefined
      ? undefined
      : (easingFunctions as unknown as Record<string, EasingFn>)[easing];
  if (easing !== undefined && !easingFn) {
    throw new Error(`Unknown easing "${easing}". Valid names: ${EASING_NAMES.join(", ")}`);
  }
  const amount = easingFn ? easingFn(segment) : segment;
  const from = outputRange[index - 1]!;
  return from + (outputRange[index]! - from) * amount;
};

const missingCode = {
  highlight: () => missingCapability("code"),
  tokenize: () => missingCapability("code"),
  getThemes: () => missingCapability("code"),
  getLangs: () => missingCapability("code"),
} as unknown as typeof code;

const missing = (name: string) => missingNamespace(name) as never;
/**
 * Produce a pristine stdlib for one authority boundary. Optional capability
 * loaders mutate only the returned object; sessions never share capability packs.
 */
export function createStaticStdlib(): StaticStdlib {
  const lazyViz = {
    coords: missing("viz"),
    plot: missing("viz"),
    tracker: missing("viz"),
    canvas: missing("viz"),
    reveal: missing("viz"),
    camera: missing("viz"),
    indicate: missing("viz"),
    scale: missing("viz"),
    charts: missing("viz"),
    project3d: missing("viz"),
    three: missing("three"),
    lottie: missing("lottie"),
    lottieApi: missing("lottie"),
    lottieDurationFrames: missing("lottie"),
    lottieDurationSeconds: missing("lottie"),
    get LOTTIE_VERSION(): string { return missingCapability("lottie"); },
    set LOTTIE_VERSION(value: string) { Object.defineProperty(this, "LOTTIE_VERSION", { value, writable: true, enumerable: true, configurable: true }); },
    get LOTTIE_MODULE_LIGHT(): string { return missingCapability("lottie"); },
    set LOTTIE_MODULE_LIGHT(value: string) { Object.defineProperty(this, "LOTTIE_MODULE_LIGHT", { value, writable: true, enumerable: true, configurable: true }); },
    get LOTTIE_MODULE_FULL(): string { return missingCapability("lottie"); },
    set LOTTIE_MODULE_FULL(value: string) { Object.defineProperty(this, "LOTTIE_MODULE_FULL", { value, writable: true, enumerable: true, configurable: true }); },
    mermaid: missing("mermaid"),
    equation: missing("katex"),
    equationSteps: missing("katex"),
    equationMatch: missing("katex"),
    parseEquationSteps: missing("katex"),
    get katexCss(): string { return missingCapability("katex"); },
    set katexCss(value: string) { Object.defineProperty(this, "katexCss", { value, writable: true, enumerable: true, configurable: true }); },
    katex: missing("katex"),
  } as unknown as typeof viz;

  const lazySvg = {
    draw: missing("svg"),
    drawMany: missing("svg"),
    filter: missing("svg"),
    morph: missing("svg"),
    arcPoint: missing("svg"),
    shape: missing("svg"),
    textPath: missing("svg"),
    bezier: missing("svg"),
    gradient: missing("svg"),
    measureText: missing("svg"),
    wrapText: missing("svg"),
    fitText: missing("svg"),
    rough: missing("rough") as typeof svgRough,
  } as unknown as typeof svgBase & { rough: typeof svgRough };

  return {
    math: missing("math") as Omit<typeof math, "lerp">,
    color: missing("color") as typeof color,
    text: missing("text") as typeof text,
    date: missing("date") as typeof date,
    responsive: missing("responsive") as typeof responsive,
    subtitle: missing("subtitle") as typeof subtitle,
    code: missingCode,
    layoutTimeline: missing("layout-timeline") as typeof layoutTimeline,
    createResponsive: missing("responsive") as typeof responsive.createResponsive,
    spring: missing("spring") as typeof spring,
    onN: missing("exposure") as typeof onN,
    exposure: missing("exposure") as typeof exposure,
    noise: missing("noise") as typeof noise,
    boil: missing("noise") as typeof boil,
    clamp01,
    stagger: missing("stagger") as typeof stagger,
    timing: missing("timing") as typeof timing,
    phases: missing("phases") as typeof phases,
    motion: missing("motion") as typeof motion,
    safeArea: missing("safe-area") as typeof getSafeArea,
    safeBox: missing("safe-area") as typeof getSafeBox,
    // Numeric interpolation is a tiny foundational primitive used by direct
    // compiled-template evaluation as well as Player sessions.
    interpolate: baseInterpolate,
    interpolateColor: missing("color") as typeof interpolateColor,
    path: missing("path") as typeof path & { parse: typeof createMotionPath },
    svg: lazySvg,
    layout: missing("layout") as typeof layout,
    mergeMotion: missing("director") as typeof mergeMotion,
    oscillate: missing("oscillate") as typeof oscillate,
    loop: missing("oscillate") as typeof loop,
    pingpong: missing("oscillate") as typeof pingpong,
    wiggle: missing("oscillate") as typeof wiggle,
    viz: lazyViz,
    ready: missing("ready") as typeof ready,
  };
}
