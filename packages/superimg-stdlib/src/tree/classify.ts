//! Which trees (and delivery config) cannot be painted by `lowerSvg`.

import { vectorGradientIds } from "./display-list.js";
import { isMediaElement } from "./h.js";
import type { MediaChild, MediaElement, MediaNode } from "./node-types.js";
import {
  hasPresentFilter,
  isPlainColor,
  motionHasBlur,
  resolvePaint,
} from "./svg-paint.js";

export interface BrowserReason {
  nodeId?: string;
  reason: string;
}

export interface NeedsBrowserConfig {
  tailwind?: boolean | object | null;
  stylesheets?: readonly unknown[] | null;
  inlineCss?: readonly unknown[] | null;
  /** Same string `lowerSvg` would paint as the root rect. Non-colors need the browser. */
  background?: string;
}

export interface NeedsBrowserResult {
  browser: boolean;
  reasons: BrowserReason[];
}

function nodeId(el: MediaElement): string | undefined {
  return typeof el.props.id === "string" && el.props.id.length > 0 ? el.props.id : undefined;
}

function reason(el: MediaElement, code: string): BrowserReason {
  const id = nodeId(el);
  return id ? { nodeId: id, reason: code } : { reason: code };
}

function isBlurFilter(filter: string): boolean {
  return /^blur\([^)]*\)$/i.test(filter.trim());
}

function nonBlank(values: readonly unknown[] | null | undefined): boolean {
  return !!values?.some((value) => typeof value === "string" && value.trim().length > 0);
}

function walk(el: MediaElement, reasons: BrowserReason[], allowNativeVideo: boolean, gradients?: () => ReadonlySet<string>): void {
  if (el.type === "foreignObject") reasons.push(reason(el, "foreignObject"));
  if (el.type === "Html" || el.type === "Plate") {
    reasons.push(reason(el, el.type));
  } else if (el.type === "Video") {
    const hasRawHtml = typeof el.props.html === "string" && el.props.html.length > 0;
    const hasSrc = typeof el.props.src === "string" && el.props.src.length > 0;
    if (!allowNativeVideo || hasRawHtml || !hasSrc) {
      reasons.push(reason(el, "Video"));
    }
  }
  const className = [el.props.class, el.props.className].filter(
    (value): value is string => typeof value === "string" && value.length > 0,
  );
  if (className.length) reasons.push(reason(el, "className"));

  const paint = resolvePaint(el);
  if (paint.rawStyle) reasons.push(reason(el, "style"));
  for (const key of paint.unsupportedStyle) reasons.push(reason(el, `style:${key}`));
  if (paint.blendModeInvalid) reasons.push(reason(el, "blendMode"));
  if (paint.opacityInvalid) reasons.push(reason(el, "style:opacity"));
  if (paint.gradientInvalid) {
    const fill = typeof el.props.fill === "string" ? el.props.fill.trim() : "";
    const ref = /^url\(\s*#([^)]+)\s*\)$/i.exec(fill)?.[1]?.trim();
    const localPaint = gradients && el.props.gradient === undefined &&
      (fill.toLowerCase() === "none" || (ref && gradients().has(ref)));
    if (!localPaint) reasons.push(reason(el, "gradient"));
  }
  if (paint.borderInvalid) reasons.push(reason(el, "border"));
  if (paint.radiusInvalid) reasons.push(reason(el, "radius"));
  if (el.props.kenBurns != null && el.props.kenBurns !== false) reasons.push(reason(el, "kenBurns"));
  if (motionHasBlur(paint.motion)) reasons.push(reason(el, "blur"));
  if (paint.motion && hasPresentFilter(paint.motion.filter) && !isBlurFilter(paint.motion.filter)) {
    reasons.push(reason(el, "filter"));
  }

  if (el.type === "Vector") {
    let ids: ReadonlySet<string> | undefined;
    gradients = () => ids ??= vectorGradientIds(el);
  }
  for (const child of el.children) visit(child, reasons, allowNativeVideo, gradients);
}

function visit(child: MediaChild, reasons: BrowserReason[], allowNativeVideo: boolean, gradients?: () => ReadonlySet<string>): void {
  if (Array.isArray(child)) {
    child.forEach((entry) => visit(entry, reasons, allowNativeVideo, gradients));
    return;
  }
  if (isMediaElement(child)) walk(child, reasons, allowNativeVideo, gradients);
}

function collectBrowserReasons(tree: MediaNode, config: NeedsBrowserConfig | undefined, allowNativeVideo: boolean): BrowserReason[] {
  const reasons: BrowserReason[] = [];
  if (config?.tailwind) reasons.push({ reason: "tailwind" });
  if (nonBlank(config?.stylesheets)) reasons.push({ reason: "stylesheets" });
  if (nonBlank(config?.inlineCss)) reasons.push({ reason: "inlineCss" });
  if (typeof config?.background === "string" && config.background.trim() && !isPlainColor(config.background)) {
    reasons.push({ reason: "background" });
  }
  walk(tree, reasons, allowNativeVideo);
  return reasons;
}

export function needsBrowser(tree: MediaNode, config?: NeedsBrowserConfig): NeedsBrowserResult {
  const reasons = collectBrowserReasons(tree, config, false);
  return { browser: reasons.length > 0, reasons };
}

const NATIVE_BLEND_MODES = new Set(["normal", "multiply", "screen", "overlay"]);

function walkNative(el: MediaElement, reasons: BrowserReason[]): void {
  const paint = resolvePaint(el);
  if (!paint.blendModeInvalid && paint.blendMode !== undefined && !NATIVE_BLEND_MODES.has(paint.blendMode)) {
    reasons.push(reason(el, "blendMode"));
  }
  for (const child of el.children) {
    if (Array.isArray(child)) {
      for (const entry of child) {
        if (isMediaElement(entry)) walkNative(entry, reasons);
      }
    } else if (isMediaElement(child)) {
      walkNative(child, reasons);
    }
  }
}

export interface NativePortabilityResult { portable: boolean; reasons: BrowserReason[] }

export function checkNativePortability(tree: MediaNode, config?: NeedsBrowserConfig): NativePortabilityResult {
  const reasons = collectBrowserReasons(tree, config, true);
  walkNative(tree, reasons);
  return { portable: reasons.length === 0, reasons };
}
