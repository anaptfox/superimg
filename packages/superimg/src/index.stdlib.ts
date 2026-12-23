//! Pure, tree-shakeable SuperImg standard library (`@foxworth/superimg/stdlib`).
//!
//! Context-free helpers usable inside helper modules, Node, browsers, and edge
//! workers without threading `ctx.std` through every function.

// Math & time windows
export {
  lerp,
  clamp,
  inverseLerp,
  map,
  mapClamp,
  smoothstep,
  step,
  fract,
  sign,
  repeat,
  pingPong,
  degToRad,
  radToDeg,
  random,
  randomInt,
  shuffle,
  createRandom,
  createRandomInt,
  createShuffle,
  createNoise,
  setNoiseSeed,
  noise2D,
  noise3D,
  span,
  env,
  seededRandom,
  type EnvelopeOptions,
  type WindowEasing,
} from "@superimg/stdlib/math";


// Easing curves
export * from "@superimg/stdlib/easing";

// Color manipulation & perceptual OKLCH mixing
export * from "@superimg/stdlib/color";
export { interpolateColor } from "@superimg/stdlib/interpolate";
export {
  inkFor,
  measureVectorBounds,
  keepRectInside,
  placeBesideAnchor,
  resolveSpatialLayout,
  type MeasureVectorBoundsOptions,
  type TreeBounds,
  type SpatialRect,
  type SpatialSide,
  type SpatialAnchorTarget,
  type SpatialObstacle,
  type SpatialCorridor,
  type SpatialConstraintItem,
  type ResolveSpatialLayoutOptions,
  type ResolvedSpatialItem,
  type SpatialLayoutResult,
} from "@superimg/stdlib/tree";

// Frame animation, springs, stagger, oscillation & motion merging
export { onN, exposure } from "@superimg/stdlib/exposure";
export { noise, boil, type NoiseOptions, type FbmOptions, type BoilOptions } from "@superimg/stdlib/noise";
export * from "@superimg/stdlib/spring";
export {
  defineStateMachine,
  evaluateStateMachine,
  lintStateMachine,
  type StateValueMap,
  type StateSpringEasing,
  type StateTransitionRule,
  type StateMachineInput,
  type StateMachineDefinition,
  type StateMachineEvent,
  type StateMachineEvaluation,
  type StateMachineLintIssue,
} from "@superimg/stdlib/state-machine";
export {
  stagger,
  staggerLead,
  staggerPlan,
  type StaggerItem,
  type StaggerLeadOptions,
  type StaggerMsOptions,
  type StaggerPlan,
  type StaggerOptions,
  type StaggerFrom,
} from "@superimg/stdlib/stagger";
export { oscillate, loop, pingpong, wiggle, type OscillateOpts, type LoopOpts, type WiggleOpts } from "@superimg/stdlib/oscillate";
export { interpolate } from "@superimg/stdlib/interpolate-number";
export { mergeMotion, composeMotion, layoutPhases, type DirectorClip } from "@superimg/stdlib/director";
export * from "@superimg/stdlib/motion-vocabulary";

// Timing, safe areas & responsive helpers
export * from "@superimg/stdlib/timing";
export { layoutTimeline, type LayoutTimelineResult } from "@superimg/stdlib/layout-timeline";
export { getSafeBox, getSafeArea, type SafeAreaPreset, type SafeAreaInsets, type AspectKind } from "@superimg/stdlib/safe-area";
export * from "@superimg/stdlib/responsive";

// Text formatting & escaping
export * from "@superimg/stdlib/text";

// SVG geometry & motion paths (pure)
export { path as motionPath, createMotionPath, morphPath, type MorphOptions } from "@superimg/stdlib/path";
export * as svgMath from "@superimg/stdlib/svg/base";

// Semantic timeline, reactive parameters, simulation, fields, articulated figures, camera, procedural audio & storyboard
export * from "@superimg/stdlib/story-timeline";
export * from "@superimg/stdlib/simulation";
export * from "@superimg/stdlib/field";
export * from "@superimg/stdlib/figure";
export { channels, type Channel } from "@superimg/stdlib";
export type { Point2D } from "@superimg/stdlib/figure";
export * from "@superimg/stdlib/camera";
export * from "@superimg/stdlib/procedural-audio";
export * from "@superimg/stdlib/storyboard";
