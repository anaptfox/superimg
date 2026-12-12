//! Loader / action helpers — serializable data only.

import {
  payloadFromMediaIR,
  renderPosterMarkup,
  type MediaPoster,
  type SerializableMediaPayload,
} from "@superimg/adapters";

export type { MediaPoster, SerializableMediaPayload };
export {
  payloadFromMediaIR,
  renderPosterMarkup,
};

export type LoaderPayloadOptions = NonNullable<Parameters<typeof payloadFromMediaIR>[1]>;
export { payloadFromMediaIR as loaderPayload };

/** SSR poster HTML from loader data. */
export function posterFromLoader(payload: SerializableMediaPayload): string {
  return renderPosterMarkup(payload.poster);
}
