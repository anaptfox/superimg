//! Transition rendering - wrap scene HTML with CSS transitions

import type {
  Duration,
  EasingName,
  ResolvedTransition,
  Transition,
} from "@superimg/types";

type WipeDirection = NonNullable<Transition["from"]>;
import {
  linear,
  easeInQuad,
  easeOutQuad,
  easeInOutQuad,
  easeInSine,
  easeOutSine,
  easeInOutSine,
  easeInCubic,
  easeOutCubic,
  easeInOutCubic,
  easeInQuart,
  easeOutQuart,
  easeInOutQuart,
  easeInQuint,
  easeOutQuint,
  easeInOutQuint,
  easeInExpo,
  easeOutExpo,
  easeInOutExpo,
  easeInCirc,
  easeOutCirc,
  easeInOutCirc,
  easeInBack,
  easeOutBack,
  easeInOutBack,
  easeInElastic,
  easeOutElastic,
  easeInOutElastic,
  easeInBounce,
  easeOutBounce,
  easeInOutBounce,
  easeOutUi,
  easeInOutUi,
  easeDrawer,
  easeMaterial,
} from "@superimg/stdlib/easing";

/** Lookup map for easing functions by name */
const EASING_MAP = {
  linear,
  easeInQuad,
  easeOutQuad,
  easeInOutQuad,
  easeInSine,
  easeOutSine,
  easeInOutSine,
  easeInCubic,
  easeOutCubic,
  easeInOutCubic,
  easeInQuart,
  easeOutQuart,
  easeInOutQuart,
  easeInQuint,
  easeOutQuint,
  easeInOutQuint,
  easeInExpo,
  easeOutExpo,
  easeInOutExpo,
  easeInCirc,
  easeOutCirc,
  easeInOutCirc,
  easeInBack,
  easeOutBack,
  easeInOutBack,
  easeInElastic,
  easeOutElastic,
  easeInOutElastic,
  easeInBounce,
  easeOutBounce,
  easeInOutBounce,
  easeOutUi,
  easeInOutUi,
  easeDrawer,
  easeMaterial,
} satisfies Record<EasingName, (t: number) => number>;

/**
 * Apply an easing function to a linear progress value.
 * Falls back to linear if easing name is not recognized.
 */
export function applyEasing(t: number, easingName?: string): number {
  if (!easingName) return t;
  if (!(easingName in EASING_MAP)) return t;
  return EASING_MAP[easingName as EasingName](t);
}

function makeTransition(
  type: Transition["type"],
  duration: Duration,
  easing?: EasingName,
): Transition {
  return {
    type,
    duration,
    ...(easing !== undefined ? { easing } : {}),
  };
}

export interface BlurCrossfadeOpts {
  /** Peak blur radius in px when invisible. Default: 4 */
  blur?: number;
  /** Scale at invisible end (`scale .. 1`). Default: 0.98 */
  scale?: number;
  easing?: EasingName;
}

export interface WipeOpts {
  /** Origin edge or iris center for clip-path reveal. Default: "left" */
  from?: WipeDirection;
  easing?: EasingName;
}

export interface DirectionalOpts {
  /** Travel direction: 1 = forward (enter from right, exit left), -1 = backward. Default: 1 */
  direction?: 1 | -1;
  /** Travel distance in px (number) or CSS length/percentage (string). Default: "100%" */
  distance?: number | string;
  /** Optional subtle blur in px during travel. Default: 0 */
  blur?: number;
  easing?: EasingName;
}

export interface MaterializeOpts {
  /** Peak blur radius in px at invisible end. Default: 8 */
  blur?: number;
  /** Scale at invisible end (`scale .. 1`). Default: 0.94 */
  scale?: number;
  easing?: EasingName;
}

/** Transition presets for common enter/exit effects */
export const transitions = {
  fade: (duration: Duration, easing?: EasingName): Transition =>
    makeTransition("fade", duration, easing),
  slideLeft: (duration: Duration, easing?: EasingName): Transition =>
    makeTransition("slide-left", duration, easing),
  slideRight: (duration: Duration, easing?: EasingName): Transition =>
    makeTransition("slide-right", duration, easing),
  slideUp: (duration: Duration, easing?: EasingName): Transition =>
    makeTransition("slide-up", duration, easing),
  slideDown: (duration: Duration, easing?: EasingName): Transition =>
    makeTransition("slide-down", duration, easing),
  none: (): Transition => ({ type: "none", duration: 0 }),
  blurCrossfade: (duration: Duration, opts?: BlurCrossfadeOpts): Transition => ({
    type: "blur-crossfade",
    duration,
    blur: opts?.blur ?? 4,
    scale: opts?.scale ?? 0.98,
    ...(opts?.easing !== undefined ? { easing: opts.easing } : {}),
  }),
  wipe: (duration: Duration, opts?: WipeOpts): Transition => ({
    type: "wipe",
    duration,
    from: opts?.from ?? "left",
    ...(opts?.easing !== undefined ? { easing: opts.easing } : {}),
  }),
  directional: (duration: Duration, opts?: DirectionalOpts): Transition => ({
    type: "directional",
    duration,
    direction: opts?.direction ?? 1,
    distance: opts?.distance ?? "100%",
    ...(opts?.blur !== undefined ? { blur: opts.blur } : {}),
    ...(opts?.easing !== undefined ? { easing: opts.easing } : {}),
  }),
  materialize: (duration: Duration, opts?: MaterializeOpts): Transition => ({
    type: "materialize",
    duration,
    blur: opts?.blur ?? 8,
    scale: opts?.scale ?? 0.94,
    ...(opts?.easing !== undefined ? { easing: opts.easing } : {}),
  }),
};

type TransitionPhase = "enter" | "exit";

function cleanNumber(n: number): number {
  const rounded = Math.round(n * 1e6) / 1e6;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function parseDistance(distance: number | string | undefined): {
  value: number;
  unit: string;
} {
  if (distance === undefined) return { value: 100, unit: "%" };
  if (typeof distance === "number") return { value: distance, unit: "px" };
  const match = distance.trim().match(/^(-?\d+(?:\.\d+)?)(.*)$/);
  if (!match) return { value: 100, unit: "%" };
  const value = parseFloat(match[1]!);
  const unit = match[2]?.trim() || "px";
  return { value: Number.isFinite(value) ? value : 100, unit };
}

function buildWipeClipPath(from: WipeDirection, t: number): string {
  const unrevealed = cleanNumber((1 - t) * 100);
  switch (from) {
    case "right":
      return `inset(0 0 0 ${unrevealed}%)`;
    case "top":
      return `inset(0 0 ${unrevealed}% 0)`;
    case "bottom":
      return `inset(${unrevealed}% 0 0 0)`;
    case "iris":
      return `circle(${cleanNumber(t * 75)}% at 50% 50%)`;
    case "left":
    default:
      return `inset(0 ${unrevealed}% 0 0)`;
  }
}

/**
 * Wrap scene HTML with transition effects during enter/exit.
 * Uses CSS opacity, transform, filter, and clip-path for transitions.
 *
 * @param html - Raw scene HTML
 * @param transition - Resolved transition (enter or exit)
 * @param progress - 0 = start of transition, 1 = end
 * @param phase - "enter" = fade in (progress 0 invisible → 1 visible), "exit" = fade out (progress 0 visible → 1 invisible)
 * @returns HTML wrapped with transition styling
 */
export function renderWithTransition(
  html: string,
  transition: ResolvedTransition,
  progress: number,
  phase: TransitionPhase = "enter"
): string {
  if (transition.type === "none") {
    return html;
  }

  const clampedProgress = Math.max(0, Math.min(progress, 1));
  // For exit: progress 0 = visible, 1 = invisible
  // For enter: progress 0 = invisible, 1 = visible
  const linearT = phase === "exit" ? 1 - clampedProgress : clampedProgress;
  const t = applyEasing(linearT, transition.easing);

  let opacity = 1;
  let transform = "none";
  let filter = "";
  let clipPath = "";

  switch (transition.type) {
    case "fade":
      opacity = t;
      break;
    case "slide-left":
      // Slides: just transform, no fade
      transform =
        phase === "enter"
          ? `translateX(${(1 - t) * 100}%)`
          : `translateX(${-t * 100}%)`;
      break;
    case "slide-right":
      transform =
        phase === "enter"
          ? `translateX(${(1 - t) * -100}%)`
          : `translateX(${t * 100}%)`;
      break;
    case "slide-up":
      transform =
        phase === "enter"
          ? `translateY(${(1 - t) * 100}%)`
          : `translateY(${-t * 100}%)`;
      break;
    case "slide-down":
      transform =
        phase === "enter"
          ? `translateY(${(1 - t) * -100}%)`
          : `translateY(${t * 100}%)`;
      break;
    case "blur-crossfade": {
      const maxBlur = transition.blur ?? 4;
      const baseScale = transition.scale ?? 0.98;
      opacity = cleanNumber(t);
      const blurPx = cleanNumber((1 - t) * maxBlur);
      const scale = cleanNumber(baseScale + (1 - baseScale) * t);
      if (Math.abs(scale - 1) > 1e-4) {
        transform = `scale(${scale})`;
      }
      if (blurPx > 1e-4) {
        filter = `blur(${blurPx}px)`;
      }
      break;
    }
    case "wipe": {
      clipPath = buildWipeClipPath(transition.from ?? "left", t);
      break;
    }
    case "directional": {
      const dir = transition.direction ?? 1;
      const { value: distVal, unit: distUnit } = parseDistance(transition.distance);
      const maxBlur = transition.blur ?? 0;
      const sign = phase === "enter" ? dir : -dir;
      const offset = cleanNumber(sign * (1 - t) * distVal);
      opacity = cleanNumber(t);
      transform = `translateX(${offset}${distUnit})`;
      const blurPx = cleanNumber((1 - t) * maxBlur);
      if (blurPx > 1e-4) {
        filter = `blur(${blurPx}px)`;
      }
      break;
    }
    case "materialize": {
      const maxBlur = transition.blur ?? 8;
      const baseScale = transition.scale ?? 0.94;
      opacity = cleanNumber(t);
      const blurPx = cleanNumber((1 - t) * maxBlur);
      const scale = cleanNumber(baseScale + (1 - baseScale) * t);
      if (Math.abs(scale - 1) > 1e-4) {
        transform = `scale(${scale})`;
      }
      if (blurPx > 1e-4) {
        filter = `blur(${blurPx}px)`;
      }
      break;
    }
    default:
      return html;
  }

  const styles = [
    `position:absolute`,
    `inset:0`,
    `width:100%`,
    `height:100%`,
  ];

  if (opacity !== 1) {
    styles.push(`opacity:${opacity}`);
  }
  if (transform !== "none") {
    styles.push(`transform:${transform}`);
  }
  if (filter !== "") {
    styles.push(`filter:${filter}`);
  }
  if (clipPath !== "") {
    styles.push(`clip-path:${clipPath}`);
  }

  return `<div style="${styles.join(";")}">${html}</div>`;
}

/**
 * Apply enter/exit transitions to SVG scene markup (opacity / translate / scale on root).
 * Scenes must return a root `<svg xmlns="...">` element.
 */
export function renderSvgWithTransition(
  svg: string,
  transition: ResolvedTransition,
  progress: number,
  phase: TransitionPhase = "enter",
  width = 1920,
  height = 1080,
): string {
  if (transition.type === "none") return svg;

  const clampedProgress = Math.max(0, Math.min(progress, 1));
  const linearT = phase === "exit" ? 1 - clampedProgress : clampedProgress;
  const t = applyEasing(linearT, transition.easing);

  const openMatch = svg.match(/^<svg([^>]*)>/i);
  if (!openMatch) return svg;

  const attrs = openMatch[1] ?? "";
  const inner = svg
    .replace(/^<svg[^>]*>/i, "")
    .replace(/<\/svg>\s*$/i, "");

  let opacity = 1;
  let tx = 0;
  let ty = 0;
  let scale = 1;

  switch (transition.type) {
    case "fade":
      opacity = t;
      break;
    case "slide-left":
      tx = phase === "enter" ? (1 - t) * width : -t * width;
      break;
    case "slide-right":
      tx = phase === "enter" ? (1 - t) * -width : t * width;
      break;
    case "slide-up":
      ty = phase === "enter" ? (1 - t) * height : -t * height;
      break;
    case "slide-down":
      ty = phase === "enter" ? (1 - t) * -height : t * height;
      break;
    case "blur-crossfade": {
      const baseScale = transition.scale ?? 0.98;
      opacity = t;
      scale = baseScale + (1 - baseScale) * t;
      break;
    }
    case "wipe":
      // Graceful SVG fallback: smooth opacity reveal without clipPath ID collisions
      opacity = t;
      break;
    case "directional": {
      const dir = transition.direction ?? 1;
      const { value: distVal, unit: distUnit } = parseDistance(transition.distance);
      const pxDistance = distUnit === "%" ? (distVal / 100) * width : distVal;
      const sign = phase === "enter" ? dir : -dir;
      opacity = t;
      tx = sign * (1 - t) * pxDistance;
      break;
    }
    case "materialize": {
      const baseScale = transition.scale ?? 0.94;
      opacity = t;
      scale = baseScale + (1 - baseScale) * t;
      break;
    }
    default:
      return svg;
  }

  const opacityAttr = opacity < 0.999 ? ` opacity="${opacity.toFixed(4)}"` : "";
  const hasTranslate = Math.abs(tx) > 1e-4 || Math.abs(ty) > 1e-4;
  const hasScale = Math.abs(scale - 1) > 1e-4;

  let body = inner;
  if (hasScale) {
    const cx = width / 2;
    const cy = height / 2;
    const parts = [
      ...(hasTranslate ? [`translate(${tx.toFixed(2)} ${ty.toFixed(2)})`] : []),
      `translate(${cx.toFixed(2)} ${cy.toFixed(2)})`,
      `scale(${scale.toFixed(4)})`,
      `translate(${(-cx).toFixed(2)} ${(-cy).toFixed(2)})`,
    ];
    body = `<g transform="${parts.join(" ")}">${inner}</g>`;
  } else if (hasTranslate) {
    body = `<g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)})">${inner}</g>`;
  }

  return `<svg${attrs}${opacityAttr}>${body}</svg>`;
}
