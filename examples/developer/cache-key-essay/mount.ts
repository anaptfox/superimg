import { createInteractivePlayer } from "@foxworth/superimg/interactive";
import essay, { initialData, type EssayData } from "./cache-key-live.media.js";

export async function mountCacheKeyEssay(container: HTMLElement, onError: (error: unknown) => void) {
  const controller = createInteractivePlayer<EssayData>({ container });
  controller.on("action", ({ nodeId, trigger, progress }) => {
    if (nodeId !== "lifetime" || trigger !== "scrub" || progress === undefined) return;
    const ttl = Math.round(30 + progress * 270);
    void controller.update({ data: { ttl } }).catch((error: unknown) => {
      if (error instanceof Error && "code" in error &&
        error.code === "MEDIA_SESSION_UPDATE_SUPERSEDED") return;
      onError(error);
    });
  });
  const result = await controller.load(essay, { data: initialData });
  if (result.status !== "success") {
    controller.dispose();
    throw new Error(result.message);
  }
  return controller;
}
