export {
  createNodeRuntimeAdapter,
  nodePlaywrightEngineOptions,
  type NodeRuntimeAdapterOptions,
  type InspectionPaintCapture,
} from "./adapter.js";
export type {
  CompositionFrameCacheIdentity,
  CompositionFrameCacheOptions,
} from "./composition-frame-cache.js";

export { prepareNodeMediaExport, type PreparedNodeMediaExport } from "./prepared-export.js";

export { decodeNodeMovieFrames, assertMovieReviewSelection, type MovieReviewClock, type DecodedMovieFrame } from "./movie-review.js";

export {
  resolveCodecWorkerMode,
  buildCodecSubprocessEnv,
  runCodecSubprocessEval,
  type CodecWorkerMode,
  type ResolvedCodecWorkerMode,
} from "./codec-worker.js";

/** @internal Shared runtime resources for command-owned frame sampling. */
export { metricFonts, prepareRuntimeResources } from "./resources.js";

export {
  acquireChromiumSlot,
  type ChromiumSlotOptions,
  type ChromiumSlotLease,
} from "./chromium-lock.js";

export {
  measurePcmLoudness,
  evaluateAudioLoudness,
  measureEncodedAudioLoudness,
  type AudioLoudnessMetrics,
  type AudioLoudnessTargets,
  type AudioLoudnessFinding,
} from "./audio-loudness.js";
