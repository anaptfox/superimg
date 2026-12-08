import type { TextMeasurer } from "../svg/measure.js";
import { projectPanelVector } from "./panel-vector.js";
import type { VisualAnchor, VisualFrame } from "../scene-types.js";
import type { MediaElement } from "../tree/node-types.js";
import type { AnchorRect, PanelAnchors } from "./types.js";

/** Move positioned panel content and its named geometry into the same local space. */
export function panelVisualFrame(
  artwork: MediaElement,
  width: number,
  height: number,
  anchors: PanelAnchors = {},
  origin: Pick<AnchorRect, "x" | "y">,
  measurer?: TextMeasurer,
): VisualFrame {
  const bounds = { x: 0, y: 0, width, height };
  const localAnchors: Record<string, VisualAnchor> = Object.create(null);
  for (const [name, rect] of Object.entries(anchors)) {
    if (!rect || rect.folded) continue;
    const local = {
      x: rect.x - origin.x,
      y: rect.y - origin.y,
      width: rect.width,
      height: rect.height,
    };
    localAnchors[name] = {
      x: local.x + local.width / 2,
      y: local.y + local.height / 2,
      bounds: local,
      ...(rect.baselineY === undefined ? {} : { baselineY: rect.baselineY - origin.y }),
    };
  }
  return {
    bounds,
    anchors: localAnchors,
    parts: [{
      id: "panel",
      bounds,
      content: projectPanelVector(artwork, width, height, measurer),
    }],
  };
}
