//! Astro integration (`@foxworth/superimg/astro`).
import type { Plugin } from "vite";
import type { JsonObject, MediaIR } from "@superimg/types";
import {
  createSkeletonMarkup,
  mediaAspectRatio,
  mediaStageStyle,
  mediaStageStyleAttr,
  payloadFromMediaIR,
  renderPosterMarkup,
  renderPosterStage,
  renderSkeletonStage,
  type MediaPoster,
  type SerializableMediaPayload,
} from "@superimg/adapters";
import {
  superimg,
  superimgViteConfig,
  type SuperimgViteOptions,
} from "@superimg/adapters/vite";

export {
  payloadFromMediaIR,
  renderPosterMarkup,
  renderPosterStage,
  renderSkeletonStage,
  createSkeletonMarkup,
  mediaAspectRatio,
  mediaStageStyle,
  mediaStageStyleAttr,
  superimg as superimgAstroPlugin,
  superimgViteConfig,
  type MediaPoster,
  type SerializableMediaPayload,
  type SuperimgViteOptions,
};

export type ShellPayloadOptions = {
  data?: JsonObject;
  posterHtml?: string;
  imageUrl?: string;
  alt?: string;
  includeMedia?: boolean;
};

export function buildShellPayload(
  ir: MediaIR,
  options?: ShellPayloadOptions,
): SerializableMediaPayload {
  return payloadFromMediaIR(ir, options);
}

export function posterFragment(
  payload: SerializableMediaPayload,
  options?: { skeleton?: boolean; className?: string },
): string {
  return renderPosterStage(payload.poster, {
    sourceId: payload.sourceId,
    ...(options?.className !== undefined ? { className: options.className } : {}),
    ...(options?.skeleton !== undefined ? { skeleton: options.skeleton } : {}),
  });
}

export function skeletonFragment(
  payload: Pick<SerializableMediaPayload, "poster" | "sourceId">,
  options?: { className?: string; alt?: string },
): string {
  return renderSkeletonStage({
    width: payload.poster.width,
    height: payload.poster.height,
    sourceId: payload.sourceId,
    ...(options?.className !== undefined ? { className: options.className } : {}),
    alt: options?.alt ?? payload.poster.alt ?? payload.sourceId,
  });
}

export function islandProps(payload: SerializableMediaPayload) {
  return {
    schemaVersion: payload.schemaVersion,
    sourceId: payload.sourceId,
    poster: payload.poster,
    media: payload.media,
    data: payload.data,
  };
}

export function superimgAstro(options: SuperimgViteOptions = {}): Plugin {
  return superimg({
    strictServerImports: options.strictServerImports ?? true,
    ...options,
  });
}
