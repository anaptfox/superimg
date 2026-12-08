//! Domain-agnostic structural outline and capability manifest types.

import type { MediaBlendMode } from "./media-node.js";
import type { MediaOriginRef } from "./scene.js";

/**
 * Domain-agnostic named time-range part of a media piece or composition.
 * Hosts (editors, previewers, inspector rails, CLI outlines) render an outline
 * from `OutlinePart[]` without knowing anything about the authoring domain.
 */
export interface OutlinePart {
  readonly id: string;
  readonly label: string;
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly origin?: MediaOriginRef;
  readonly notes?: string;
}

export interface OutlineExtractionOptions {
  readonly fps?: number;
  readonly width?: number;
  readonly height?: number;
  readonly data?: Record<string, unknown>;
  /** Explicit choice routes when extracting from a `choose()` Program. */
  readonly routes?: Readonly<Record<string, string>>;
}

/**
 * Runtime & player capability manifest so downstream hosts can feature-detect
 * exact SuperImg capabilities without version-sniffing.
 */
export interface SuperImgCapabilities {
  readonly version: string;
  readonly inspectionVersion: number;
  readonly blendModes: readonly MediaBlendMode[];
  readonly svgLane: boolean;
  readonly audioPreview: boolean;
  readonly browserAudioExport: boolean;
  readonly webCodecs: boolean;
  readonly nativeDisplayList: boolean;
  readonly nativeSurfaces: boolean;
  readonly hitTest: boolean;
  readonly reducedMotion: boolean;
  readonly codecs: readonly string[];
  readonly runtimeProfile: "node" | "browser" | "edge";
}
