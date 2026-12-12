//! React Router v7 framework integration (`@foxworth/superimg/react-router`).
import type { Plugin } from "vite";
import {
  payloadFromMediaIR,
  renderPosterMarkup,
  type MediaPoster,
  type SerializableMediaPayload,
} from "@superimg/adapters/poster";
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

export type LoaderPayloadOptions = NonNullable<Parameters<typeof payloadFromMediaIR>[1]>;
export { payloadFromMediaIR as loaderPayload };

export function posterFromLoader(payload: SerializableMediaPayload): string {
  return renderPosterMarkup(payload.poster);
}

export function superimgReactRouter(options: SuperimgViteOptions = {}): Plugin {
  return superimg({
    strictServerImports: options.strictServerImports ?? true,
    ...options,
  });
}
