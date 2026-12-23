/**
 * SuperImg Standard Library
 *
 * Re-exports all modules for convenience.
 * Individual modules can also be imported directly:
 *
 * @example
 * import { easeOutCubic } from '@foxworth/superimg/stdlib';
 * import { lerp } from '@foxworth/superimg/stdlib';
 */

export * from "./easing";
export * from "./math";
export * from "./color";
export * from "./date";
export * from "./text";
export * from "./responsive";
export * from "./subtitle";
export * from "./code";
export { createDirector, layoutPhases, mergeMotion, composeMotion, type PhaseConfig, type MotionEasing, type MotionOpts,
  type MotionResult, type MotionValue, type TweenOpts, type ValueOpts, type ValueResult,
  type BeatsOpts, type BeatState,
  type Director, type DirectorOf, type DirectorContext, type DirectorOpts, type ClipOpts, type DirectorClip,
  type NormalizedPhase, type SemanticEasing,
  type MotionRole, type EnterVerb, type ExitPath, type CubicBezierTuple, type AppleSpringConfig } from "./director.js";
export { layoutTimeline, type LayoutTimelineResult } from "./layout-timeline.js";
export { createTrack, type Track, type TrackSource } from "./track.js";
export * from "./spring";
export * from "./exposure.js";
export { noise, noise as seededNoise, boil, type NoiseOptions, type FbmOptions, type BoilOptions } from "./noise.js";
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
} from "./stagger";
export * from "./motion-vocabulary";
export * from "./channels.js";
export * from "./timing";
export * from "./phase-recipes";
export * from "./motion-presets";
export * from "./interpolate";
export * from "./path";
export { path as motionPath } from "./path";
export * from "./svg";
export * as svgMath from "./svg/base";
export * as layout from "./layout";
export * from "./safe-area";
export {
  h,
  lower,
  lowerSvg,
  needsBrowser,
  layoutTree,
  walkMediaTree,
  measureVectorBounds,
  inkFor,
  Frame,
  Stack,
  Text,
  Safe,
  Vector,
  vector,
  Code,
  Spacer,
  Fill,
  Image,
  Video,
  Plate,
  Html,
  type LowerOptions,
  type LowerSvgOptions,
  type BrowserReason,
  type NeedsBrowserConfig,
  type NeedsBrowserResult,
  type FrameProps,
  type BoxProps,
  type StackProps,
  type TextProps,
  type SafeProps,
  type VectorPoint,
  type VectorPointsValue,
  formatVectorPoints,
  type VectorAttributes,
  type VectorPaintProps,
  type VectorCircleProps,
  type VectorRectProps,
  type VectorLineProps,
  type VectorEllipseProps,
  type VectorPolylineProps,
  type VectorPolygonProps,
  type VectorViewportProps,
  type VectorLinearGradientProps,
  type VectorRadialGradientProps,
  type VectorStopProps,
  type VectorPatternProps,
  type VectorFilterProps,
  type VectorGaussianBlurProps,
  type VectorMergeNodeProps,
  type VectorTurbulenceProps,
  type VectorDisplacementMapProps,
  type VectorProps,
  type VectorViewBox,
  type VectorTransform,
  type VectorTransformValue,
  type VectorGroupProps,
  type VectorPathProps,
  type VectorDefsProps,
  type VectorMaskProps,
  type VectorClipProps,
  type VectorTextProps,
  type VectorRunProps,
  type CodeProps,
  type SpacerProps,
  type FillProps,
  type FillGradient,
  type ImageProps,
  type VideoProps,
  type PlateProps,
  type HtmlProps,
  type PadValue,
  type TextVariant,
  type TreeNodeSemantics,
  type TreeMotionSample,
  type TreeNamespace,
  type TreeBounds,
  type TreePaint,
  type TreeGeometry,
  type TreeRelations,
} from "./tree/index.js";
export { sync as videoSync, quantizeVideoTime, CLIP_SYNC_ATTR, type ClipSyncOptions, type ClipSyncResult } from "./video";
export {
  video as mediaVideo,
  youtube as mediaYoutube,
  extractYoutubeId,
  MEDIA_ATTR,
  EXTERNAL_EMBED_ATTR,
  type MediaFit,
  type MediaVideoOptions,
  type MediaYoutubeOptions,
  type MediaVideoResult,
  type MediaYoutubeResult,
} from "./media";
export {
  ready,
  token as readyToken,
  done as readyDone,
  fail as readyFail,
  WAIT_ATTR as READY_WAIT_ATTR,
  type ReadyToken,
} from "./ready.js";
export { oscillate, loop, pingpong, wiggle,
  type OscillateOpts, type LoopOpts, type WiggleOpts } from "./oscillate";
export {
  arrange,
  ArrangeError,
  alignedIntervals,
  checkAlignedIntervals,
  checkPointWithContext,
  checkRegisteredComparison,
  checkValueAgainstReference,
  pointWithContext,
  registeredComparison,
  valueAgainstReference,
} from "./arrange/index.js";
export type {
  AlignedIntervalsSpec,
  ArrangeBase,
  ArrangeFailure,
  ArrangeFailureCode,
  ArrangeSize,
  ComparisonFrame,
  EvidenceKind,
  Interval,
  IntervalMotion,
  IntervalTrack,
  PointCorrespondence,
  PointWithContextSpec,
  ReferenceItem,
  Region,
  RegisteredComparisonSpec,
  Specimen,
  SpecimenView,
  SrcView,
  TimeRef,
  TimeUnit,
  ValueAgainstReferenceSpec,
} from "./arrange/index.js";

export { visual, Instance, Scene, resolveSceneTree, collectSceneSnapshots } from "./tree/scene.js";
export { subjectSet } from "./tree/subjects.js";
export type { SubjectDesign, SubjectEntity, SubjectSample, SubjectSet } from "./tree/subjects.js";
export type { SubjectBinding, SubjectValue } from "./scene-types.js";

export { Raster, vsvg, svgFragment, type RasterProps, type TextRun, type VectorColorMatrixProps } from "./tree/index.js";
export { rgbaRasterSnapshot, type RgbaRasterSnapshot, type RasterFormat } from "./tree/raster.js";
export { createRgbaPen, type RgbaColor, type RgbaPen } from "./pixel-rgba.js";
export {
  Pixels,
  pixelFrameSnapshot,
  type PixelsProps,
  type IndexedPixelsProps,
  type RgbaPixelsProps,
  type PixelRenderContext,
  type RgbaPixelRenderContext,
} from "./pixel.js";
export * from "./story-timeline.js";
export * from "./simulation.js";
export * from "./field.js";
export * from "./figure.js";
export * from "./camera.js";
export * from "./procedural-audio.js";
export * from "./storyboard.js";
