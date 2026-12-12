import {
  payloadFromMediaIR,
  renderPosterMarkup,
  type SerializableMediaPayload,
} from "@superimg/adapters";

export type { SerializableMediaPayload };

/** Build RSC/SSR-safe serializable payload for a framework shell. */
export function buildDemoPayload(
  sourceId: string,
  options?: { width?: number; height?: number; title?: string; alt?: string },
): SerializableMediaPayload {
  return payloadFromMediaIR({
    sourceId,
    width: options?.width ?? 960,
    height: options?.height ?? 540,
  }, {
    data: { title: options?.title ?? sourceId },
    alt: options?.alt ?? sourceId,
  });
}

export function posterHtmlFromPayload(payload: SerializableMediaPayload): string {
  return renderPosterMarkup(payload.poster);
}
