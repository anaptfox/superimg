//! Pure type contract for structured `MediaElement<"Code">` lowering.
//!
//! Zero runtime code: imported by `layout.ts`, `lower.ts`, `lower-svg.ts`, and
//! `display-list.ts` without pulling any tokenizer or code engine into Player.

import type { BoxProps } from "./primitives.js";

export interface CodeRun {
  readonly text: string;
  readonly color?: string;
  readonly background?: string;
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly underline?: boolean;
  readonly strikethrough?: boolean;
  readonly opacity?: number;
  readonly semanticId?: string;
  readonly actions?: readonly string[];
}

export interface CodeLineRender {
  /** Prefixed stable key segment (lowered as `si-code-<scope>-<id>`). */
  readonly id?: string;
  readonly lineNumber?: number;
  readonly y: number;
  readonly opacity?: number;
  readonly runs: readonly CodeRun[];
}

export interface CodeTokenRender {
  /** Prefixed stable key segment (lowered as `si-code-<scope>-<id>`). */
  readonly id: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  /** Fractional Magic Move translation delta (px). */
  readonly tx?: number;
  readonly ty?: number;
  readonly scale?: number;
  readonly opacity?: number;
  readonly color?: string;
  readonly background?: string;
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly underline?: boolean;
  readonly strikethrough?: boolean;
  readonly semanticId?: string;
  readonly actions?: readonly string[];
}

export interface CodeGutterCell {
  readonly line: number;
  readonly y: number;
  readonly text: string;
  readonly color?: string;
  readonly opacity?: number;
}

export interface CodeGutter {
  readonly width: number;
  readonly color: string;
  readonly opacity?: number;
  readonly cells: readonly CodeGutterCell[];
}

export interface CodeRectOverlay {
  readonly id?: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly fill?: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
  readonly opacity?: number;
  readonly radius?: number;
  readonly borderLeft?: { readonly width: number; readonly color: string };
  /** `"under"` draws behind text (highlights/selections); `"over"` draws above (caret/cursor). */
  readonly layer?: "under" | "over";
}

export interface CodePathOverlay {
  readonly d: string;
  readonly fill?: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
  readonly opacity?: number;
  readonly layer?: "under" | "over";
}

export interface CodeCameraTransform {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export interface CodeHitRegion {
  readonly nodeId: string;
  readonly actions: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Canonical structured render model for `MediaElement<"Code">`.
 *
 * Replaces raw `props.html` so HTML (`lower.ts`), SVG (`lower-svg.ts`), and
 * DisplayList (`display-list.ts`) render identically with zero DOMPurify
 * overhead and zero tokenizer imports in the base Player bundle.
 */
export interface StructuredCodeProps extends BoxProps {
  /** Scope prefix for stable DOM ids (`si-code-<scope>-...`). */
  readonly codeScope?: string;
  readonly fontFamily: string;
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly fontWeight?: number;
  /** Monospace advance width per column cell in px. */
  readonly cellWidth: number;
  readonly ligatures?: boolean;
  readonly tabSize?: number;
  readonly background: string;
  readonly foreground: string;
  /** Total logical content size before camera/viewport clipping. */
  readonly contentWidth?: number;
  readonly contentHeight?: number;
  readonly camera?: CodeCameraTransform;
  readonly gutter?: CodeGutter;
  readonly rects?: readonly CodeRectOverlay[];
  readonly paths?: readonly CodePathOverlay[];
  /** Static / line-oriented runs (compact inline spans, preserves ligatures). */
  readonly lines?: readonly CodeLineRender[];
  /** Positioned / Magic Move tokens (absolute cell coords + FLIP deltas). */
  readonly tokens?: readonly CodeTokenRender[];
  /** Interactive semantic hit targets bound to tokens, lines, or params. */
  readonly hitRegions?: readonly CodeHitRegion[];
  /** Optional raw plain text metadata for inspection/testing (never parsed by lowerers). */
  readonly code?: string;
  readonly lang?: string;
  readonly theme?: string;
}

export function isStructuredCodeProps(props: Record<string, unknown>): props is StructuredCodeProps & Record<string, unknown> {
  return (
    typeof props.fontFamily === "string" &&
    typeof props.fontSize === "number" &&
    typeof props.lineHeight === "number" &&
    typeof props.cellWidth === "number" &&
    typeof props.background === "string" &&
    typeof props.foreground === "string"
  );
}
