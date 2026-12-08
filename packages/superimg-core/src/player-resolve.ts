//! Deferred template resolve() + cue normalization helpers for the browser Player.

export {
  applyTemplateResolve,
  sessionOptionsFromResolve,
} from "./rendering/resolve-template.js";
export { normalizeCues, type NormalizedCue } from "./rendering/normalize-cues.js";
