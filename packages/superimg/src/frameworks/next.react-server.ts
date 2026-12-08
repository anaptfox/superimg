//! Next.js App Router integration (`@foxworth/superimg/next`, react-server condition).
import type { JsonObject, MediaIR } from "@superimg/types";
import {
  assertSerializablePayload,
  createMediaPoster,
  payloadFromMediaIR,
  renderPosterMarkup,
  type MediaPoster,
  type SerializableMediaPayload,
} from "@superimg/adapters";
import type { MediaPlayerIslandProps, PlayerInput, PlayerProps, PlayerRef, LoadResult } from "./next.js";

export {
  payloadFromMediaIR,
  createMediaPoster,
  renderPosterMarkup,
  assertSerializablePayload,
  type MediaPoster,
  type SerializableMediaPayload,
  type MediaPlayerIslandProps,
  type PlayerInput,
  type PlayerProps,
  type PlayerRef,
  type LoadResult,
};

export const NEXT_CLIENT_FORBIDDEN = [
  "@foxworth/superimg-cli",
  "@superimg/playwright",
  "playwright",
  "sharp",
  "@mediabunny/server",
  "node:fs",
  "node:child_process",
] as const;

export const RSC_SAFE_PROP_KEYS = [
  "schemaVersion",
  "sourceId",
  "media",
  "poster",
  "data",
] as const;

export type CreateServerPayloadOptions = {
  data?: JsonObject;
  posterHtml?: string;
  imageUrl?: string;
  alt?: string;
  includeMedia?: boolean;
};

export function createServerPayload(
  ir: MediaIR,
  options?: CreateServerPayloadOptions,
): SerializableMediaPayload {
  return payloadFromMediaIR(ir, options);
}

export function posterHtml(payload: SerializableMediaPayload): string {
  return renderPosterMarkup(payload.poster);
}

export function posterHtmlFromPayload(
  payload: Pick<SerializableMediaPayload, "poster">,
): string {
  return renderPosterMarkup(payload.poster);
}

export function toClientProps(
  payload: SerializableMediaPayload,
): Pick<SerializableMediaPayload, "schemaVersion" | "sourceId" | "poster" | "media" | "data"> {
  return {
    schemaVersion: payload.schemaVersion,
    sourceId: payload.sourceId,
    poster: payload.poster,
    ...(payload.media !== undefined ? { media: payload.media } : {}),
    ...(payload.data !== undefined ? { data: payload.data } : {}),
  };
}

const MSG =
  'Import client components from a "use client" module when using @foxworth/superimg/next.';

export const Player = () => {
  throw new Error(`Player: ${MSG}`);
};

export const MediaPlayerIsland = () => {
  throw new Error(`MediaPlayerIsland: ${MSG}`);
};
