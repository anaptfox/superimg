//! Layout primitives — return MediaElements; layout runs in lower().

import type { MediaChild, MediaElement, MediaProps } from "./node-types.js";
import { h, isMediaElement } from "./h.js";
import type { SafeAreaPreset } from "../safe-area.js";

export type PadValue =
  | number
  | {
      x?: number;
      y?: number;
      top?: number;
      right?: number;
      bottom?: number;
      left?: number;
    };

export type TextVariant = "display" | "title" | "body" | "caption" | "label";

export interface BoxShadow {
  color: string;
  offsetX?: number;
  offsetY?: number;
  blur: number;
  inset?: boolean;
}

export interface BoxMask {
  kind?: "path" | "alpha";
  d: string;
  fillRule?: "nonzero" | "evenodd";
}

export interface BoxProps extends MediaProps {
  width?: number | "fill";
  height?: number | "fill";
  x?: number;
  y?: number;
  pad?: PadValue;
  fill?: string;
  /** Ergonomic alias for `fill` when `fill` is omitted. */
  background?: string;
  radius?: number | string;
  overflow?: "hidden" | "visible";
  /** CSS transform-origin value (e.g., "bottom left", "top center"). */
  origin?: string;
  /** Derive missing width or height from `width / height` ratio (e.g., `16 / 9`). */
  aspectRatio?: number;
  /** Cross-OS drop shadow lowered to CSS box-shadow and DisplayList v1.1 shadow. */
  shadow?: BoxShadow;
  /** Cross-OS path or alpha mask lowered to CSS clip-path and DisplayList v1.1 mask. */
  mask?: string | BoxMask;
  /**
   * Mark a named container (`Frame`, `Stack`, `Safe`, `Vector`) as an optional/conditional
   * overlay slot so frames with 0 active children do not fail `EMPTY_CONTAINER`.
   */
  optional?: boolean;
}

function normalizeBoxFill<P extends { fill?: string; background?: string }>(props: P): P {
  if (props.fill !== undefined || props.background === undefined) return props;
  const { background, ...rest } = props;
  return { ...rest, fill: background } as unknown as P;
}

function parseHexOrRgb(color: string): [number, number, number] | null {
  const raw = color.trim();
  const short = /^#([0-9a-fA-F]{3})$/.exec(raw);
  if (short?.[1]) {
    const [r, g, b] = short[1].split("");
    return [parseInt(r! + r, 16), parseInt(g! + g, 16), parseInt(b! + b, 16)];
  }
  const long = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(raw);
  if (long?.[1]) {
    return [
      parseInt(long[1].slice(0, 2), 16),
      parseInt(long[1].slice(2, 4), 16),
      parseInt(long[1].slice(4, 6), 16),
    ];
  }
  const rgb = /^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})/.exec(raw);
  if (rgb) {
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  }
  return null;
}

function relativeLuminance(rgb: [number, number, number]): number {
  const lin = (channel: number) => {
    const c = Math.max(0, Math.min(255, channel)) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
}

/**
 * Pick a WCAG-contrasting foreground ink color for a given background color.
 * Pure & zero-dependency so templates can avoid hardcoded color boilerplate
 * and LOW_CONTRAST_TEXT errors.
 */
export function inkFor(
  background: string,
  options: { readonly light?: string; readonly dark?: string } = {},
): string {
  const light = options.light ?? "#f8fafc";
  const dark = options.dark ?? "#0f172a";
  const bgRgb = parseHexOrRgb(background);
  if (!bgRgb) return dark;
  const bgL = relativeLuminance(bgRgb);
  const lightL = relativeLuminance(parseHexOrRgb(light) ?? [248, 250, 252]);
  const darkL = relativeLuminance(parseHexOrRgb(dark) ?? [15, 23, 42]);
  const lightContrast = (Math.max(bgL, lightL) + 0.05) / (Math.min(bgL, lightL) + 0.05);
  const darkContrast = (Math.max(bgL, darkL) + 0.05) / (Math.min(bgL, darkL) + 0.05);
  return lightContrast >= darkContrast ? light : dark;
}

function isPropsBag(value: unknown): value is MediaProps {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return false;
  if (isMediaElement(value)) return false;
  return true;
}

function split<P extends MediaProps>(
  propsOrChild: P | MediaChild | undefined,
  rest: MediaChild[],
): { props: P; children: MediaChild[] } {
  if (propsOrChild === undefined) return { props: {} as P, children: rest };
  if (isPropsBag(propsOrChild)) return { props: propsOrChild as P, children: rest };
  return { props: {} as P, children: [propsOrChild, ...rest] };
}

export interface FrameProps extends BoxProps {}

export function Frame(
  propsOrChild?: FrameProps | MediaChild,
  ...rest: MediaChild[]
): MediaElement<"Frame", FrameProps> {
  const { props, children } = split<FrameProps>(propsOrChild, rest);
  return h("Frame", normalizeBoxFill(props), ...children);
}

export interface StackProps extends Omit<BoxProps, "x" | "y"> {
  direction?: "row" | "column";
  /** Equal-width grid columns (`columns >= 2` lays children in a uniform grid with `gap`). */
  columns?: number;
  gap?: number;
  align?: "start" | "center" | "end" | "stretch";
  justify?: "start" | "center" | "end" | "space-between";
}

/** Centering/distribution needs a definite box; otherwise the stack shrinks and the alignment is a no-op. */
function impliedStackFill(props: StackProps): { width?: "fill"; height?: "fill" } {
  const direction = props.direction === "row" ? "row" : "column";
  const justify = props.justify;
  const align = props.align;
  const needsMain =
    justify === "center" || justify === "end" || justify === "space-between";
  const needsCross = align === "center" || align === "end";
  const fill: { width?: "fill"; height?: "fill" } = {};
  if (props.width === undefined && (direction === "row" ? needsMain : needsCross)) {
    fill.width = "fill";
  }
  if (props.height === undefined && (direction === "row" ? needsCross : needsMain)) {
    fill.height = "fill";
  }
  return fill;
}

export function Stack(
  propsOrChild?: StackProps | MediaChild,
  ...rest: MediaChild[]
): MediaElement<"Stack", StackProps> {
  const { props, children } = split<StackProps>(propsOrChild, rest);
  const positioned = props as StackProps & { x?: unknown; y?: unknown };
  if (positioned.x !== undefined || positioned.y !== undefined) {
    throw new Error("Stack cannot take x/y — wrap in a Frame to position or slide");
  }
  const normalized = normalizeBoxFill(props);
  return h("Stack", { direction: "column", ...impliedStackFill(normalized), ...normalized }, ...children);
}

export interface TextRun {
  text: string;
  color?: string;
  weight?: number;
  italic?: boolean;
  size?: number;
  fontFamily?: string;
  baseline?: "normal" | "sub" | "super";
  opacity?: number;
}

export interface TextProps extends MediaProps {
  /** Character reveal progress (0..1) for typewriter / progressive reveal. */
  reveal?: number;
  /** Mixed-style inline rich-text runs (alternative to plain string children). */
  runs?: readonly (string | TextRun)[];
  variant?: TextVariant;
  size?: number;
  color?: string;
  weight?: number;
  align?: "left" | "center" | "right";
  maxWidth?: number;
  fontFamily?: string;
  lineHeight?: number;
  letterSpacing?: number;
  /** Emit `font-variant-numeric: tabular-nums` for aligned numeric counters. */
  tabularNums?: boolean;
}

/** Default ink so uncolored Text is not browser-black on a dark composite floor. */
export const DEFAULT_TEXT_COLOR = "#111827";

export function Text(
  propsOrChild?: TextProps | MediaChild,
  ...rest: MediaChild[]
): MediaElement<"Text", TextProps> {
  const { props, children } = split<TextProps>(propsOrChild, rest);
  const checked = props as TextProps & { x?: unknown; y?: unknown; fontSize?: unknown };
  if (checked.x !== undefined || checked.y !== undefined) {
    throw new TypeError(
      "Text cannot take x/y — wrap in Frame({ x, y }, Text(...)) to position",
    );
  }
  if (checked.fontSize !== undefined) {
    throw new TypeError(
      "Text uses `size`, not `fontSize` — pass Text({ size: ... })",
    );
  }
  return h("Text", { variant: "body", color: DEFAULT_TEXT_COLOR, ...props }, ...children);
}

export interface SafeProps extends BoxProps {
  preset?: SafeAreaPreset;
}

export function Safe(
  propsOrChild?: SafeProps | MediaChild,
  ...rest: MediaChild[]
): MediaElement<"Safe", SafeProps> {
  const { props, children } = split<SafeProps>(propsOrChild, rest);
  return h("Safe", { preset: "broadcast", ...props }, ...children);
}

export interface SpacerProps extends MediaProps {
  width?: number | "fill";
  height?: number | "fill";
}

export function Spacer(props: SpacerProps = {}): MediaElement<"Spacer", SpacerProps> {
  return h("Spacer", props);
}

export type FillGradient = {
  kind: "linear" | "radial";
  at?: string;
  /** Ellipse size for radial fills, e.g. `"52% 44%"`. */
  size?: string;
  angle?: number | string;
  stops: string[];
};

export interface FillProps extends BoxProps {
  color?: string;
  gradient?: FillGradient;
}

export function Fill(props: FillProps = {}): MediaElement<"Fill", FillProps> {
  return h("Fill", { width: "fill", height: "fill", ...props });
}

export interface ImageProps extends BoxProps {
  /** Sample the source image with nearest-neighbor scaling. */
  pixelArt?: boolean;
  src: string;
  /** Accessible alternative text; defaults to `""` (decorative) when omitted. */
  alt?: string;
  fit?: "cover" | "contain" | "fill";
  kenBurns?:
    | number
    | {
        progress: number;
        zoomFrom?: number;
        zoomTo?: number;
        overlay?: string;
        position?: string;
        overflow?: number;
      };
  overlay?: string;
}

// Templates can run without type checking. Keep the runtime keys exhaustive as
// ImageProps (including its inherited box and media fields) evolves.
const IMAGE_PROPS = {
  semantic: true, id: true, entity: true, sourceRef: true, key: true,
  class: true, className: true, style: true, motion: true, opacity: true, blendMode: true,
  width: true, height: true, x: true, y: true, pad: true, fill: true, background: true,
  radius: true, overflow: true, origin: true, aspectRatio: true, shadow: true, mask: true, optional: true,
  pixelArt: true, src: true, alt: true, fit: true, kenBurns: true, overlay: true,
  // RasterSurface supplies the source canvas dimensions.
  rasterWidth: true, rasterHeight: true,
} satisfies Record<keyof ImageProps | "rasterWidth" | "rasterHeight", true>;

export function Image(props: ImageProps): MediaElement<"Image", ImageProps> {
  for (const key in props) {
    if (Object.hasOwn(IMAGE_PROPS, key) || !Object.hasOwn(props, key)) continue;
    // These attributes pass through to the web wrapper.
    if (/^(?:title|role|tab[Ii]ndex|(?:data|aria)-[a-zA-Z0-9_-]+)$/.test(key)) continue;
    const hint = /^(?:rotate|scale|translate|skew|transform|origin)/i.test(key)
      ? " For transforms, use Vector with vector.group({ transform: { rotate, originX, originY } }, vector.image(...))."
      : "";
    throw new TypeError(`Image${props.id ? ` #${props.id}` : ""} does not support prop ${JSON.stringify(key)}.${hint}`);
  }
  return h("Image", { width: "fill", height: "fill", fit: "cover", ...props });
}

export interface VideoProps extends BoxProps {
  src: string;
  /** Frame-synchronized video markup supplied by `std.video.sync()`. */
  html?: string;
  at?: number;
  start?: number;
  playbackRate?: number;
  fit?: "cover" | "contain" | "fill";
  muted?: boolean;
  loop?: boolean;
  poster?: string;
  fps?: number;
}

export function Video(props: VideoProps): MediaElement<"Video", VideoProps> {
  return h("Video", { width: "fill", height: "fill", fit: "cover", muted: true, ...props });
}

export interface PlateProps extends BoxProps {
  /** Source clip filename. Compile with `superimg plate <file>`. */
  src: string;
  fit?: "cover" | "contain" | "fill";
}

export function Plate(props: PlateProps): MediaElement<"Plate", PlateProps> {
  return h("Plate", { width: "fill", height: "fill", fit: "cover", ...props });
}

export interface HtmlProps extends BoxProps {
  /** Acknowledge that check cannot inspect the markup. */
  opaque?: true;
  html: string;
}

export function Html(props: HtmlProps): MediaElement<"Html", HtmlProps> {
  if (typeof props.html !== "string") {
    throw new Error("Html() requires an html string");
  }
  return h("Html", { width: "fill", height: "fill", ...props });
}
