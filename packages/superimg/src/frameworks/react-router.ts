//! React Router v7 framework integration (`@foxworth/superimg/react-router`).
import type { Plugin } from "vite";
import type { JsonObject, MediaIR } from "@superimg/types";
import {
  payloadFromMediaIR,
  renderPosterMarkup,
  type MediaPoster,
  type SerializableMediaPayload,
} from "@superimg/adapters";
import {
  superimg,
  superimgViteConfig,
  type SuperimgViteOptions,
} from "@superimg/adapters/vite";
import {
  PassivePlayer as Player,
  type PassivePlayerProps as PlayerProps,
  type PlayerRef,
} from "../react/components/PassivePlayer.js";
import type { LoadResult, PlayerInput } from "@superimg/player";

export {
  Player,
  payloadFromMediaIR,
  renderPosterMarkup,
  superimgViteConfig,
  type PlayerProps,
  type PlayerRef,
  type PlayerInput,
  type LoadResult,
  type MediaPoster,
  type SerializableMediaPayload,
  type SuperimgViteOptions,
};

export type LoaderPayloadOptions = {
  data?: JsonObject;
  posterHtml?: string;
  imageUrl?: string;
  alt?: string;
  includeMedia?: boolean;
};

export function loaderPayload(
  ir: MediaIR,
  options?: LoaderPayloadOptions,
): SerializableMediaPayload {
  return payloadFromMediaIR(ir, options);
}

export function posterFromLoader(payload: SerializableMediaPayload): string {
  return renderPosterMarkup(payload.poster);
}

export function superimgReactRouter(options: SuperimgViteOptions = {}): Plugin {
  return superimg({
    strictServerImports: options.strictServerImports ?? true,
    ...options,
  });
}
