//! Pure, capability-free HTML rendering helpers for `@foxworth/superimg/runtime/html`.
//!
//! Deliberately excludes font network loaders (`fonts.googleapis.com`, `resolveFontBuffers`),
//! rasterizers, compilers, and host authority so `check-workerd-compat` keeps the
//! pure HTML graph strictly capability-free.

export {
  renderTemplateFrame,
  type RenderTemplateFrameOptions,
  type RenderTemplateFrameResult,
} from "./rendering/render-frame.js";
export { parseDuration } from "./shared/utils.js";
export { resolveRuntimeTemplateInfo } from "./rendering/runtime-info.js";
export { probeDirectorPhases } from "./rendering/probe-phases.js";
export {
  prepareEdgeStdlib, describeEdgeStdlib, type EdgeStdlibPack, type EdgeStdlibOptions,
  getEdgeStdlib,
  EDGE_STDLIB_CAPABILITIES,
  type EdgeStdlibCapability,
} from "./shared/stdlib-edge.js";
export type { PreparedStdlib } from "./shared/stdlib-capabilities.js";
export { declaredStdlibCapabilities } from "./shared/stdlib-capability-types.js";
export { detectStdlibCapabilities } from "./shared/stdlib-capability-detection.js";
