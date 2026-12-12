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

export function posterHtml(payload: SerializableMediaPayload): string {
  return renderPosterMarkup(payload.poster);
}
