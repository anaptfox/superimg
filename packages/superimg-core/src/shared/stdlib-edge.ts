//! Pure, synchronous, edge-safe stdlib builder for request-time HTML rendering.
//!
//! The default graph has no Node, DOM, fetch, WASM, D3 or date-fns dependencies.
//! Hosts supply individual optional packs explicitly before the namespaces freeze.

import * as math from "@superimg/stdlib/math";
import * as color from "@superimg/stdlib/color";
import { interpolateColor } from "@superimg/stdlib/interpolate";
import * as text from "@superimg/stdlib/text";
import * as layout from "@superimg/stdlib/layout";
import * as svgBase from "@superimg/stdlib/svg/base";
import * as subtitle from "@superimg/stdlib/subtitle";
import { path as pathFn, createMotionPath } from "@superimg/stdlib/path";
import * as responsive from "@superimg/stdlib/responsive";
import { spring } from "@superimg/stdlib/spring";
import { stagger } from "@superimg/stdlib/stagger";
import { timing } from "@superimg/stdlib/timing";
import { phases } from "@superimg/stdlib/phase-recipes";
import { motion } from "@superimg/stdlib/motion-presets";
import { getSafeArea, getSafeBox } from "@superimg/stdlib/safe-area";
import { oscillate, loop, pingpong, wiggle } from "@superimg/stdlib/oscillate";
import { onN, exposure } from "@superimg/stdlib/exposure";
import { noise, boil } from "@superimg/stdlib/noise";
import { ready } from "@superimg/stdlib/ready";
import { layoutTimeline } from "@superimg/stdlib/layout-timeline";
import { video as mediaVideo, youtube as mediaYoutube } from "@superimg/stdlib/media";
import { sync as videoSync } from "@superimg/stdlib/video";
import { createDirector, mergeMotion } from "@superimg/stdlib/director";
import { createTrack } from "@superimg/stdlib/track";
import { createStaticStdlib, setDirectorFactory, setMediaPack, setTrackFactory, setVideoSync, type StaticStdlib } from "./stdlib.js";
import type { PreparedStdlib } from "./stdlib-capabilities.js";

export type EdgeStdlibCapability = typeof EDGE_STDLIB_CAPABILITIES[number];

import { installPack, type EdgeStdlibPack } from "./stdlib-packs.js";
export type { EdgeStdlibPack };

export interface EdgeStdlibOptions {
  readonly capabilities?: readonly EdgeStdlibCapability[];
  readonly packs?: readonly EdgeStdlibPack[];
}

const installed = new WeakMap<PreparedStdlib, readonly string[]>();

export const EDGE_STDLIB_CAPABILITIES = Object.freeze([
  "math",
  "color",
  "text",
  "layout",
  "svg",
  "subtitle",
  "path",
  "responsive",
  "spring",
  "stagger",
  "timing",
  "phases",
  "motion",
  "safe-area",
  "oscillate",
  "exposure",
  "noise",
  "ready",
  "layout-timeline",
] as const);

const mathWithoutLerp = Object.freeze(
  Object.fromEntries(Object.entries(math).filter(([key]) => key !== "lerp")),
) as StaticStdlib["math"];

const boundPath = Object.assign(pathFn.bind(undefined), {
  parse: createMotionPath,
}) as StaticStdlib["path"];

function installEdgeCapability(target: StaticStdlib, capability: EdgeStdlibCapability): void {
  switch (capability) {
    case "math":
      target.math = mathWithoutLerp;
      break;
    case "color":
      target.color = color;
      target.interpolateColor = interpolateColor;
      break;
    case "text":
      target.text = text;
      break;
    case "layout":
      target.layout = layout;
      break;
    case "svg":
      Object.assign(target.svg, svgBase);
      break;
    case "subtitle":
      target.subtitle = subtitle;
      break;
    case "path":
      target.path = boundPath;
      break;
    case "responsive":
      target.responsive = responsive;
      target.createResponsive = responsive.createResponsive;
      break;
    case "spring":
      target.spring = spring;
      break;
    case "stagger":
      target.stagger = stagger;
      break;
    case "timing":
      target.timing = timing;
      break;
    case "phases":
      target.phases = phases;
      break;
    case "motion":
      target.motion = motion;
      break;
    case "safe-area":
      target.safeArea = getSafeArea;
      target.safeBox = getSafeBox;
      break;
    case "oscillate":
      target.oscillate = oscillate;
      target.loop = loop;
      target.pingpong = pingpong;
      target.wiggle = wiggle;
      break;
    case "exposure":
      target.onN = onN;
      target.exposure = exposure;
      break;
    case "noise":
      target.noise = noise;
      target.boil = boil;
      break;
    case "ready":
      target.ready = ready;
      break;
    case "layout-timeline":
      target.layoutTimeline = layoutTimeline;
      break;
  }
}

/**
 * Synchronously build a frozen, edge-safe stdlib pack for worker/SSR rendering.
 * Pass an explicit capability list to narrow the pack, or omit to enable all
 * pure synchronous edge-safe helpers.
 */
export function prepareEdgeStdlib(
  options: readonly EdgeStdlibCapability[] | EdgeStdlibOptions = EDGE_STDLIB_CAPABILITIES,
): PreparedStdlib {
  const config: EdgeStdlibOptions = Array.isArray(options) ? { capabilities: options } : options as EdgeStdlibOptions;
  const { capabilities = EDGE_STDLIB_CAPABILITIES, packs = [] } = config;
  const prepared = createStaticStdlib();
  for (const capability of capabilities) {
    if (!EDGE_STDLIB_CAPABILITIES.includes(capability)) {
      throw new TypeError(`Unknown edge capability "${capability}". Supply optional helpers via packs.`);
    }
    installEdgeCapability(prepared, capability);
  }
  for (const pack of packs) installPack(prepared, pack);
  installed.set(prepared, Object.freeze([...new Set([
    ...capabilities, "media", "video", "director", "track", "interpolate",
    ...packs.map(pack => pack.capability),
  ])]));
  setMediaPack(prepared, { video: mediaVideo, youtube: mediaYoutube });
  setVideoSync(prepared, videoSync);
  setDirectorFactory(prepared, createDirector);
  prepared.mergeMotion = mergeMotion;
  setTrackFactory(prepared, createTrack);
  Object.freeze(prepared.svg);
  Object.freeze(prepared.viz);
  return Object.freeze(prepared);
}

/** Report prepared capabilities and packs without exposing mutable internals. */
export function describeEdgeStdlib(stdlib: PreparedStdlib): readonly string[] {
  const names = installed.get(stdlib);
  if (!names) throw new TypeError("Expected a stdlib created by prepareEdgeStdlib()");
  return names;
}

let cachedDefaultEdgeStdlib: PreparedStdlib | undefined;

/** Return a memoized frozen default edge stdlib for synchronous HTML renders. */
export function getEdgeStdlib(): PreparedStdlib {
  if (cachedDefaultEdgeStdlib === undefined) {
    cachedDefaultEdgeStdlib = prepareEdgeStdlib();
  }
  return cachedDefaultEdgeStdlib;
}
