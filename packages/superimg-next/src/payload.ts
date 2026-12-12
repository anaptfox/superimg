//! RSC-safe payload builders — wrap adapters core; no Player / Playwright.

import {
  payloadFromMediaIR,
  renderPosterMarkup,
  type MediaPoster,
  type SerializableMediaPayload,
} from "@superimg/adapters";

export type { MediaPoster, SerializableMediaPayload };
export {
  payloadFromMediaIR,
  createMediaPoster,
  renderPosterMarkup,
  assertSerializablePayload,
} from "@superimg/adapters";

export type CreateServerPayloadOptions = NonNullable<Parameters<typeof payloadFromMediaIR>[1]>;
export { payloadFromMediaIR as createServerPayload };

/** SSR poster HTML string for Server Components without a client boundary. */
export function posterHtml(payload: SerializableMediaPayload): string {
  return renderPosterMarkup(payload.poster);
}

/** Pick only RSC-safe fields for Client Component props. */
export function toClientProps(
  payload: SerializableMediaPayload,
): Pick<
  SerializableMediaPayload,
  "schemaVersion" | "sourceId" | "poster" | "media" | "data"
> {
  return {
    schemaVersion: payload.schemaVersion,
    sourceId: payload.sourceId,
    poster: payload.poster,
    ...(payload.media !== undefined ? { media: payload.media } : {}),
    ...(payload.data !== undefined ? { data: payload.data } : {}),
  };
}
