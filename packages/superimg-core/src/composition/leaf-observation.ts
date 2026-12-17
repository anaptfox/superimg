import type { CanvasSize, RenderContext, RenderOutput, SceneMatrix } from "@superimg/types";

export type LeafReview = (
  path: string,
  output: RenderOutput,
  canvas: CanvasSize,
  placement: SceneMatrix,
  inTransition: boolean,
) => void;

// Compositions and runtime entry points can live in different bundles. The
// typed context carries the observer with the individual evaluation.
interface PlacedFrameObserver {
  readonly leaf: LeafReview;
  readonly complete?: (output: RenderOutput) => void;
}

type ObservedContext<T> = RenderContext<T> & { readonly placedFrameObserver?: PlacedFrameObserver };

export function withPlacedLeafObserver<T>(
  ctx: RenderContext<T>, leaf: LeafReview, complete?: PlacedFrameObserver["complete"],
): RenderContext<T> {
  // Child contexts are spread from the outer context. A retained timed child
  // reports as one outer leaf, with its own nested tree and local clock.
  const observer: PlacedFrameObserver = { leaf, ...(complete ? { complete } : {}) };
  return Object.defineProperty({ ...ctx }, "placedFrameObserver", { value: observer });
}

export function placedFrameObserver<T>(ctx: ObservedContext<T>): PlacedFrameObserver | undefined {
  return ctx.placedFrameObserver;
}
