//! Pure, synchronous, edge-safe stdlib builder for request-time HTML rendering.
//!
//! Wires all synchronous pure-JS stdlib capabilities with zero Node, DOM, fetch,
//! WASM, Shiki, D3, or date-fns dependencies. Heavy/async capabilities (`code`,
//! `viz`, `date`, `svg.rough`, `three`, `lottie`, `mermaid`, `katex`) remain
//! unprepared proxies so edge bundles stay small and deterministic.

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

export type EdgeStdlibCapability =
  | "math"
  | "color"
  | "text"
  | "layout"
  | "svg"
  | "subtitle"
  | "path"
  | "responsive"
  | "spring"
  | "stagger"
  | "timing"
  | "phases"
  | "motion"
  | "safe-area"
  | "oscillate"
  | "exposure"
  | "noise"
  | "ready"
  | "layout-timeline";

export const EDGE_STDLIB_CAPABILITIES: readonly EdgeStdlibCapability[] = Object.freeze([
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
]);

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
  capabilities: readonly EdgeStdlibCapability[] = EDGE_STDLIB_CAPABILITIES,
): PreparedStdlib {
  const prepared = createStaticStdlib();
  for (const capability of capabilities) {
    installEdgeCapability(prepared, capability);
  }
  setMediaPack(prepared, { video: mediaVideo, youtube: mediaYoutube });
  setVideoSync(prepared, videoSync);
  setDirectorFactory(prepared, createDirector);
  prepared.mergeMotion = mergeMotion;
  setTrackFactory(prepared, createTrack);
  Object.freeze(prepared.svg);
  Object.freeze(prepared.viz);
  return Object.freeze(prepared);
}

let cachedDefaultEdgeStdlib: PreparedStdlib | undefined;

/** Return a memoized frozen default edge stdlib for synchronous HTML renders. */
export function getEdgeStdlib(): PreparedStdlib {
  if (cachedDefaultEdgeStdlib === undefined) {
    cachedDefaultEdgeStdlib = prepareEdgeStdlib();
  }
  return cachedDefaultEdgeStdlib;
}
