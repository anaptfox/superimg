//! Motion result CSS assembly + mergeMotion.

import type { MotionResult, MotionValue } from "./types.js";

function approxZero(v: number): boolean {
  return Math.abs(v) < 1e-4;
}

export interface TransformExtra {
  scaleX?: number | undefined;
  scaleY?: number | undefined;
  skewX?: number | undefined;
  skewY?: number | undefined;
  rotateX?: number | undefined;
  rotateY?: number | undefined;
  perspective?: number | undefined;
}

export interface StyleExtra {
  origin?: string | undefined;
  clipPath?: string | undefined;
}

export interface ResultExtra extends TransformExtra, StyleExtra {
  timing?: MotionResult["timing"] | undefined;
}

const DEFAULT_TIMING: MotionResult["timing"] = {
  enterStart: 0,
  enterEnd: 0,
  enterStartSeconds: 0,
  enterEndSeconds: 0,
};

export function buildTransform(
  x: number,
  y: number,
  scale: number,
  rotate: number,
  extra?: TransformExtra,
): string {
  const parts: string[] = [];
  if (extra?.perspective !== undefined && extra.perspective > 0) {
    parts.push(`perspective(${extra.perspective}px)`);
  }
  if (!approxZero(x)) parts.push(`translateX(${x}px)`);
  if (!approxZero(y)) parts.push(`translateY(${y}px)`);
  if (!approxZero(scale - 1)) parts.push(`scale(${scale})`);
  if (extra?.scaleX !== undefined && !approxZero(extra.scaleX - 1)) {
    parts.push(`scaleX(${extra.scaleX})`);
  }
  if (extra?.scaleY !== undefined && !approxZero(extra.scaleY - 1)) {
    parts.push(`scaleY(${extra.scaleY})`);
  }
  if (!approxZero(rotate)) parts.push(`rotate(${rotate}deg)`);
  if (extra?.rotateX !== undefined && !approxZero(extra.rotateX)) {
    parts.push(`rotateX(${extra.rotateX}deg)`);
  }
  if (extra?.rotateY !== undefined && !approxZero(extra.rotateY)) {
    parts.push(`rotateY(${extra.rotateY}deg)`);
  }
  if (extra?.skewX !== undefined && !approxZero(extra.skewX)) {
    parts.push(`skewX(${extra.skewX}deg)`);
  }
  if (extra?.skewY !== undefined && !approxZero(extra.skewY)) {
    parts.push(`skewY(${extra.skewY}deg)`);
  }
  return parts.join(" ");
}

export function buildFilter(blur: number): string {
  return !approxZero(blur) ? `blur(${blur}px)` : "";
}

export function buildStyle(
  opacity: number,
  transform: string,
  filter: string,
  extra?: StyleExtra,
): string {
  const parts = [`opacity:${opacity}`];
  if (transform) parts.push(`transform:${transform}`);
  if (filter) parts.push(`filter:${filter}`);
  if (extra?.origin) parts.push(`transform-origin:${extra.origin}`);
  if (extra?.clipPath) parts.push(`clip-path:${extra.clipPath}`);
  return parts.join(";");
}

export function makeResult(
  x: number,
  y: number,
  scale: number,
  rotate: number,
  blur: number,
  opacity: number,
  enter: number,
  exitEased: number,
  extra?: ResultExtra,
): MotionResult {
  let phase: MotionResult["phase"];
  if (enter <= 0) phase = "before";
  else if (exitEased >= 1) phase = "after";
  else if (exitEased > 0) phase = "exiting";
  else if (enter < 1) phase = "entering";
  else phase = "steady";
  const transform = buildTransform(x, y, scale, rotate, extra);
  const filter = buildFilter(blur);
  return {
    x,
    y,
    scale,
    ...(extra?.scaleX !== undefined ? { scaleX: extra.scaleX } : {}),
    ...(extra?.scaleY !== undefined ? { scaleY: extra.scaleY } : {}),
    rotate,
    ...(extra?.rotateX !== undefined ? { rotateX: extra.rotateX } : {}),
    ...(extra?.rotateY !== undefined ? { rotateY: extra.rotateY } : {}),
    ...(extra?.skewX !== undefined ? { skewX: extra.skewX } : {}),
    ...(extra?.skewY !== undefined ? { skewY: extra.skewY } : {}),
    ...(extra?.perspective !== undefined ? { perspective: extra.perspective } : {}),
    blur,
    opacity,
    ...(extra?.origin !== undefined ? { origin: extra.origin } : {}),
    ...(extra?.clipPath !== undefined ? { clipPath: extra.clipPath } : {}),
    enter,
    exit: exitEased,
    visible: enter > 0 && exitEased < 1,
    phase,
    timing: extra?.timing ?? DEFAULT_TIMING,
    transform,
    filter,
    style: buildStyle(opacity, transform, filter, extra),
  };
}

/**
 * Merge multiple motion values into a single MotionResult.
 * Last-wins per property; transforms combine into one CSS string.
 *
 * @example
 * const card = t.motion({ y: 20 });
 * const idle = { scale: std.oscillate(time, { period: "1s", from: 0.98, to: 1.02 }) };
 * return `<div style="${std.css(std.mergeMotion(card, idle))}">`;
 */
export function mergeMotion(...motions: Array<MotionValue | MotionResult>): MotionResult {
  let x = 0,
    y = 0,
    scale = 1,
    rotate = 0,
    blur = 0,
    opacity = 1;
  let scaleX: number | undefined;
  let scaleY: number | undefined;
  let rotateX: number | undefined;
  let rotateY: number | undefined;
  let skewX: number | undefined;
  let skewY: number | undefined;
  let perspective: number | undefined;
  let origin: string | undefined;
  let clipPath: string | undefined;
  let enter = 1,
    exitVal = 0;
  let visible = true;
  let phase: MotionResult["phase"] = "steady";
  let timing: MotionResult["timing"] = DEFAULT_TIMING;

  for (const m of motions) {
    if (m.x !== undefined) x = m.x;
    if (m.y !== undefined) y = m.y;
    if (m.scale !== undefined) scale = m.scale;
    if (m.scaleX !== undefined) scaleX = m.scaleX;
    if (m.scaleY !== undefined) scaleY = m.scaleY;
    if (m.rotate !== undefined) rotate = m.rotate;
    if (m.rotateX !== undefined) rotateX = m.rotateX;
    if (m.rotateY !== undefined) rotateY = m.rotateY;
    if (m.skewX !== undefined) skewX = m.skewX;
    if (m.skewY !== undefined) skewY = m.skewY;
    if (m.perspective !== undefined) perspective = m.perspective;
    if (m.blur !== undefined) blur = m.blur;
    if (m.opacity !== undefined) opacity = m.opacity;
    if (m.origin !== undefined) origin = m.origin;
    if (m.clipPath !== undefined) clipPath = m.clipPath;
    const r = m as MotionResult;
    if (r.enter !== undefined) enter = r.enter;
    if (r.exit !== undefined) exitVal = r.exit;
    if (r.visible !== undefined) visible = r.visible;
    if (r.phase !== undefined) phase = r.phase;
    if (r.timing !== undefined) timing = r.timing;
  }

  const extra: ResultExtra = {
    scaleX,
    scaleY,
    rotateX,
    rotateY,
    skewX,
    skewY,
    perspective,
    origin,
    clipPath,
    timing,
  };
  const transform = buildTransform(x, y, scale, rotate, extra);
  const filter = buildFilter(blur);
  return {
    x,
    y,
    scale,
    ...(scaleX !== undefined ? { scaleX } : {}),
    ...(scaleY !== undefined ? { scaleY } : {}),
    rotate,
    ...(rotateX !== undefined ? { rotateX } : {}),
    ...(rotateY !== undefined ? { rotateY } : {}),
    ...(skewX !== undefined ? { skewX } : {}),
    ...(skewY !== undefined ? { skewY } : {}),
    ...(perspective !== undefined ? { perspective } : {}),
    blur,
    opacity,
    ...(origin !== undefined ? { origin } : {}),
    ...(clipPath !== undefined ? { clipPath } : {}),
    enter,
    exit: exitVal,
    visible,
    phase,
    timing,
    transform,
    filter,
    style: buildStyle(opacity, transform, filter, extra),
  };
}

/**
 * Additively compose multiple motion values or results into a single MotionResult.
 * Translations/rotations/skews/blur add, scales/opacity multiply, so secondary
 * idle motion never clobbers entrance travel.
 */
export function composeMotion(...motions: Array<MotionValue | MotionResult>): MotionResult {
  let x = 0,
    y = 0,
    scale = 1,
    rotate = 0,
    blur = 0,
    opacity = 1;
  let scaleX: number | undefined;
  let scaleY: number | undefined;
  let rotateX: number | undefined;
  let rotateY: number | undefined;
  let skewX: number | undefined;
  let skewY: number | undefined;
  let perspective: number | undefined;
  let origin: string | undefined;
  let clipPath: string | undefined;
  let enter = 1,
    exitVal = 0;
  let visible = true;
  let phase: MotionResult["phase"] = "steady";
  let timing: MotionResult["timing"] = DEFAULT_TIMING;
  let hasResult = false;

  for (const m of motions) {
    if (m.x !== undefined) x += m.x;
    if (m.y !== undefined) y += m.y;
    if (m.scale !== undefined) scale *= m.scale;
    if (m.scaleX !== undefined) scaleX = (scaleX ?? 1) * m.scaleX;
    if (m.scaleY !== undefined) scaleY = (scaleY ?? 1) * m.scaleY;
    if (m.rotate !== undefined) rotate += m.rotate;
    if (m.rotateX !== undefined) rotateX = (rotateX ?? 0) + m.rotateX;
    if (m.rotateY !== undefined) rotateY = (rotateY ?? 0) + m.rotateY;
    if (m.skewX !== undefined) skewX = (skewX ?? 0) + m.skewX;
    if (m.skewY !== undefined) skewY = (skewY ?? 0) + m.skewY;
    if (m.perspective !== undefined) perspective = m.perspective;
    if (m.blur !== undefined) blur += m.blur;
    if (m.opacity !== undefined) opacity *= m.opacity;
    if (m.origin !== undefined) origin = m.origin;
    if (m.clipPath !== undefined) clipPath = m.clipPath;
    const r = m as MotionResult;
    if (r.enter !== undefined) {
      enter = r.enter;
      if (r.exit !== undefined) exitVal = r.exit;
      if (r.visible !== undefined) visible = hasResult ? visible && r.visible : r.visible;
      if (r.phase !== undefined) phase = r.phase;
      if (r.timing !== undefined) timing = r.timing;
      hasResult = true;
    }
  }

  const extra: ResultExtra = {
    scaleX,
    scaleY,
    rotateX,
    rotateY,
    skewX,
    skewY,
    perspective,
    origin,
    clipPath,
    timing,
  };
  const transform = buildTransform(x, y, scale, rotate, extra);
  const filter = buildFilter(blur);
  return {
    x,
    y,
    scale,
    ...(scaleX !== undefined ? { scaleX } : {}),
    ...(scaleY !== undefined ? { scaleY } : {}),
    rotate,
    ...(rotateX !== undefined ? { rotateX } : {}),
    ...(rotateY !== undefined ? { rotateY } : {}),
    ...(skewX !== undefined ? { skewX } : {}),
    ...(skewY !== undefined ? { skewY } : {}),
    ...(perspective !== undefined ? { perspective } : {}),
    blur,
    opacity,
    ...(origin !== undefined ? { origin } : {}),
    ...(clipPath !== undefined ? { clipPath } : {}),
    enter,
    exit: exitVal,
    visible,
    phase,
    timing,
    transform,
    filter,
    style: buildStyle(opacity, transform, filter, extra),
  };
}
