import type { BrowserReason } from "@superimg/stdlib/tree";

export const TRANSFORM_GUIDANCE =
  "Use Vector with vector.group({ transform: { rotate, originX, originY } }, vector.image(...)) for a rotating image.";

// A surface provider paints explicit Html leaves only. The containing scene
// still goes through native paint, including every style on typed primitives.
export function blocksNativePaint(entry: BrowserReason, hasHtmlSurface: boolean): boolean {
  return entry.reason !== "Html" || !hasHtmlSurface;
}
