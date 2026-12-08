//! Lightweight stage geometry queries (`hitTest`, `getEntityBounds`) and
//! truthful browser capability reporting for `DomPlayer` and `Player`.

import type { MediaBlendMode, MediaOriginRef, SuperImgCapabilities } from "@superimg/types";
import type { PlayerEntityBound, PlayerHitMatch } from "./player-types.js";

const PLAYER_BLEND_MODES: readonly MediaBlendMode[] = Object.freeze([
  "normal",
  "multiply",
  "screen",
  "overlay",
  "darken",
  "lighten",
  "color-dodge",
  "color-burn",
  "hard-light",
  "soft-light",
  "difference",
  "exclusion",
]);

const ENTITY_SELECTOR = "[data-si-entity], [data-si-source-ref], [data-si-origin], [data-si-node]";

function parseOrigin(raw: string | null): MediaOriginRef | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      typeof (parsed as MediaOriginRef).file === "string"
    ) {
      return parsed as MediaOriginRef;
    }
  } catch {
    // Ignore malformed origin attribute.
  }
  return undefined;
}

/**
 * Query normalized `[0..1]` bounds for every annotated entity / sourceRef /
 * origin / scene node mounted inside a player stage element.
 */
export function queryStageEntityBounds(stage: HTMLElement | null): readonly PlayerEntityBound[] {
  if (!stage || typeof stage.querySelectorAll !== "function") return [];
  let queryRoot: ParentNode = stage;
  let stageRect = stage.getBoundingClientRect();
  let elements = queryRoot.querySelectorAll(ENTITY_SELECTOR);
  if (elements.length === 0) {
    const iframe = stage.querySelector("iframe") as HTMLIFrameElement | null;
    const iframeDoc = iframe?.contentDocument;
    const rootEl = iframeDoc?.getElementById("scale-wrapper") ?? iframeDoc?.getElementById("root") ?? iframeDoc?.body;
    if (rootEl) {
      queryRoot = rootEl;
      stageRect = rootEl.getBoundingClientRect();
      elements = queryRoot.querySelectorAll(ENTITY_SELECTOR);
    }
  }
  if (!stageRect || stageRect.width <= 0 || stageRect.height <= 0) return [];

  const results: PlayerEntityBound[] = [];

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i]!;
    const rect = el.getBoundingClientRect();
    if (!rect || (rect.width <= 0 && rect.height <= 0)) continue;

    const entity = el.getAttribute("data-si-entity") ?? undefined;
    const sourceRef = el.getAttribute("data-si-source-ref") ?? undefined;
    const nodeId = el.getAttribute("data-si-node") ?? undefined;
    const origin = parseOrigin(el.getAttribute("data-si-origin"));

    results.push(
      Object.freeze({
        ...(entity ? { entity } : {}),
        ...(sourceRef ? { sourceRef } : {}),
        ...(nodeId ? { nodeId } : {}),
        ...(origin ? { origin } : {}),
        tag: el.getAttribute("data-si-primitive") ?? el.tagName.toLowerCase(),
        bounds: Object.freeze({
          x: (rect.left - stageRect.left) / stageRect.width,
          y: (rect.top - stageRect.top) / stageRect.height,
          width: rect.width / stageRect.width,
          height: rect.height / stageRect.height,
        }),
      }),
    );
  }
  return results;
}

/**
 * Return all annotated elements containing normalized stage point `(normX, normY)`
 * (`[0..1]`), ordered innermost/topmost first (reverse DOM paint order).
 */
export function hitTestStage(
  stage: HTMLElement | null,
  normX: number,
  normY: number,
): readonly PlayerHitMatch[] {
  if (!Number.isFinite(normX) || !Number.isFinite(normY)) return [];
  const all = queryStageEntityBounds(stage);
  const matches: PlayerHitMatch[] = [];
  for (let i = all.length - 1; i >= 0; i--) {
    const item = all[i]!;
    const { x, y, width, height } = item.bounds;
    if (normX >= x && normX <= x + width && normY >= y && normY <= y + height) {
      matches.push(item);
    }
  }
  return matches;
}

/** Build a truthful browser-player `SuperImgCapabilities` snapshot. */
export function browserPlayerCapabilities(audioEnabled: boolean): SuperImgCapabilities {
  const g = globalThis as Record<string, unknown>;
  const hasWebAudio =
    audioEnabled &&
    (typeof g.AudioContext === "function" || typeof g.webkitAudioContext === "function");
  const hasWebCodecs =
    typeof g.VideoEncoder === "function" && typeof g.AudioEncoder === "function";

  return Object.freeze({
    version: "0.2.0",
    inspectionVersion: 2,
    blendModes: PLAYER_BLEND_MODES,
    svgLane: true,
    audioPreview: hasWebAudio,
    browserAudioExport: hasWebCodecs,
    webCodecs: hasWebCodecs,
    nativeDisplayList: true,
    nativeSurfaces: false,
    hitTest: true,
    reducedMotion: true,
    codecs: hasWebCodecs
      ? Object.freeze(["h264", "vp9", "gif", "png", "jpeg", "webp", "svg"])
      : Object.freeze(["png", "jpeg", "webp", "svg"]),
    runtimeProfile: "browser" as const,
  });
}
