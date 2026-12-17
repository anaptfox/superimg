import { isMediaElement, type CanvasSize, type MediaElement, type SceneMatrix } from "@superimg/types";
import { lowerDisplayList, PRIMITIVE_TYPES, type DisplayListFrame, type DisplayOp, type MediaChild } from "@superimg/stdlib/tree";
import { evaluateFrameTree } from "../rendering/render-frame.js";
import { computeTotalFrames } from "../shared/frame-clock.js";
import { getEdgeStdlib } from "../shared/stdlib-edge.js";
import { parseDuration } from "../shared/utils.js";
import type { PlannedOutput } from "./outputs.js";

export type ObservationGap = "render" | "unsupported" | "transition" | "ambiguous-target" | "coverage";

export class EditObservationError extends Error {
  constructor(readonly code: ObservationGap, message: string, readonly occurrence?: string) {
    super(message);
  }
}

export function editClock(target: PlannedOutput) {
  const { media, seconds } = target;
  const schedule = media.composition?.schedule;
  const fps = media.config?.fps ?? schedule?.fps ?? 30;
  const durationSeconds = media.animated ? parseDuration(media.config?.duration, "duration", fps) : 0;
  const totalFrames = schedule?.totalFrames ?? computeTotalFrames(durationSeconds, fps);
  if (!(Number.isFinite(fps) && fps > 0 && Number.isFinite(durationSeconds) && durationSeconds >= 0 &&
    Number.isSafeInteger(totalFrames) && totalFrames >= 1)) {
    throw new TypeError("Invalid authored frame clock");
  }
  if (schedule && (fps !== schedule.fps || Math.abs(durationSeconds * fps - totalFrames) > 1e-7)) {
    throw new TypeError("The planned output clock differs from its retained composition clock");
  }
  const stillFrame = seconds !== undefined ? Math.round(seconds * fps) : undefined;
  if (stillFrame !== undefined && (!Number.isSafeInteger(stillFrame) || stillFrame < 0 || stillFrame >= totalFrames)) {
    throw new RangeError("The selected still is outside the authored frame clock");
  }
  return { fps, durationSeconds, totalFrames, stillFrame };
}

const svgNodes = new Set([
  "svg", "g", "defs", "linearGradient", "radialGradient", "stop", "clipPath",
  "rect", "circle", "ellipse", "line", "polyline", "polygon", "path", "image", "text", "foreignObject",
]);
const unsupportedVector = new Set([
  "VectorMask", "VectorPattern", "VectorFilter", "VectorGaussianBlur", "VectorMerge", "VectorMergeNode",
  "VectorTurbulence", "VectorDisplacementMap", "VectorColorMatrix", "VectorRun",
]);

function inspectTree(output: MediaElement, id: string | undefined, occurrence: string): number {
  let matches = 0;
  function visit(child: MediaChild, inVector: boolean): void {
    if (Array.isArray(child)) {
      for (const item of child) visit(item, inVector);
      return;
    }
    if (!isMediaElement(child) || child.props["data-si-hit"] === "1") return;
    const { props, type } = child;
    const authored = props["data-si-part"] || props.id;
    if (id !== undefined && typeof authored === "string" && authored.trim() === id) matches++;
    if (!(PRIMITIVE_TYPES.has(type) || (inVector && svgNodes.has(type))) ||
      (!inVector && type !== "Vector" && type.startsWith("Vector")) || unsupportedVector.has(type) ||
      (inVector && (props.mask || props.filter || props.class || props.className ||
        (props.style && props.style !== "display:none")))) {
      throw new EditObservationError("unsupported", `${type} has no complete Display List observation`, occurrence);
    }
    if (props.rasterWidth !== undefined || props.rasterHeight !== undefined) {
      throw new EditObservationError("unsupported", "A host-bound raster surface requires its prepared pixels", occurrence);
    }
    // Scene-generated vector foreignObjects can contain a portable Image.
    // Strict lowering verifies that specific shape and refuses other embeds.
    if (type !== "foreignObject") {
      for (const nested of child.children) visit(nested, inVector || type === "Vector");
    }
  }
  visit(output, false);
  return matches;
}

export interface EditLeaf {
  readonly occurrence: string;
  readonly canvas: CanvasSize;
  readonly placement?: SceneMatrix;
  readonly list: DisplayListFrame;
  readonly target?: DisplayOp;
}

export function observeEditFrame(
  target: PlannedOutput,
  clock: ReturnType<typeof editClock>,
  frame: number,
  selector: { readonly id: string; readonly occurrence?: string },
): EditLeaf[] {
  const leaves: EditLeaf[] = [];
  let compositionOutput: MediaElement | undefined;
  function collect(occurrence: string, output: MediaElement, canvas: CanvasSize, placement?: SceneMatrix) {
    const id = selector.occurrence === undefined || selector.occurrence === occurrence ? selector.id : undefined;
    const explicit = inspectTree(output, id, occurrence);
    if (explicit > 1) {
      throw new EditObservationError("ambiguous-target", `Multiple authored nodes use id ${JSON.stringify(id)}`, occurrence);
    }
    let ambiguous = false;
    let list: DisplayListFrame;
    try {
      list = lowerDisplayList(output, {
        ...canvas,
        strict: true,
        ...(id === undefined ? {} : {
          onIdAllocated(preferred, allocated) {
            ambiguous ||= (preferred === id && allocated !== id) || (allocated === id && preferred !== id);
          },
        }),
      });
    } catch (error) {
      throw new EditObservationError("unsupported", String(error), occurrence);
    }
    const op = id === undefined ? undefined : list.ops.find(op => op.id === id);
    if (ambiguous || (op && explicit !== 1)) {
      throw new EditObservationError("ambiguous-target", `The recorded id ${JSON.stringify(id)} is not a unique authored id`, occurrence);
    }
    leaves.push({ occurrence, canvas, list, ...(placement ? { placement } : {}), ...(op ? { target: op } : {}) });
  }

  const { media, size, data } = target;
  const { fps, durationSeconds, totalFrames } = clock;
  const rendered = evaluateFrameTree({
    template: media, ...size, data, frame, fps, durationSeconds, totalFrames,
    preparedStdlib: getEdgeStdlib(),
    observePlacedLeaf(occurrence, output, canvas, placement, transition) {
      if (transition) throw new EditObservationError("transition", "Active composition transition", occurrence);
      collect(occurrence, output, canvas, placement);
    },
    onPlacedFrame(output) {
      compositionOutput = output;
    },
  });
  if (rendered.frame !== frame) throw new EditObservationError("coverage", "Unexpected frame on the render clock");
  const schedule = media.composition?.schedule;
  if (schedule) {
    if (compositionOutput !== rendered.authoredOutput) {
      throw new EditObservationError("coverage", "The retained composition did not produce the final authored tree");
    }
    const active = schedule.leaves.filter(leaf => frame >= leaf.startFrame && frame < leaf.endFrame);
    if (active.length !== leaves.length || active.some((leaf, i) => leaf.path !== leaves[i]?.occurrence)) {
      throw new EditObservationError("coverage", "Observed occurrences differ from the retained composition schedule");
    }
  } else if (leaves.length) {
    throw new EditObservationError("coverage", "Composition observations require a retained schedule");
  } else {
    collect("", rendered.output, size);
  }
  return leaves;
}
