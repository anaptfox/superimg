//! Optional framework-neutral browser inspection and pure loop-seam/contact-sheet utilities.
export * from "@superimg/player/inspection";
export {
  checkMediaLoopSeam as checkLoopSeam,
  checkLoopSeamSamples,
  checkLoopSeamVisual,
  renderLoopBoundary,
  htmlStructuralFingerprint,
  scrapeHtmlSemantics,
  DEFAULT_SEAM_VISUAL_MAE,
  buildContactSheetHtml,
  buildFontLinks,
  type CheckMediaLoopSeamOptions as CheckLoopSeamOptions,
  type LoopSeamReport,
  type LoopSeamEditionResult,
  type LoopSeamFrameSnapshot,
  type LoopSeamIssue,
  type SeamSample,
  type HtmlSemantics,
  type ContactSheetOptions,
} from "@superimg/core/edge";
import { fontStylesheetUrls } from "@superimg/core/edge";
import type { FontInput, MediaValue } from "@superimg/types";
import type { MediaDescription } from "./runtime.describe.js";
export { describeMedia, type MediaDescription } from "./runtime.describe.js";
export { fontStylesheetUrls };

/** Return deduplicated Google Fonts CSS2 stylesheet URLs for a media value, description, or fonts list. */
export function fontStylesheetLinks(
  input: MediaValue | MediaDescription | readonly (string | FontInput)[],
): readonly string[] {
  if (Array.isArray(input)) return fontStylesheetUrls(input);
  if (typeof input !== "object" || input === null) return [];
  if ("fonts" in input && Array.isArray(input.fonts)) return fontStylesheetUrls(input.fonts);
  if ("kind" in input) {
    if (input.kind === "collection") return fontStylesheetUrls(input.media.config?.fonts ?? []);
    if (input.kind === "media") return fontStylesheetUrls(input.config?.fonts ?? []);
  }
  return [];
}
