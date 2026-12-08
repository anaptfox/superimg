//! Root `superimg` authoring entry (define build). Not the browser player graph.

export * from "./index.shared.js";

export {
  h,
  Frame,
  Stack,
  Text,
  inkFor,
  Safe,
  Vector,
  vector,
  measureVectorBounds,
  vsvg,
  svgFragment,
  Spacer,
  Fill,
  Image,
  Raster,
  Video,
  Plate,
  Html,
} from "@superimg/stdlib/tree";
export { planNarration, preparedNarrationAudio } from "@superimg/core/template-runtime";
export { getSafeBox, getSafeArea } from "@superimg/stdlib/safe-area";
export type { SafeAreaPreset, SafeAreaInsets, AspectKind } from "@superimg/stdlib/safe-area";
export type {
  FrameProps,
  BoxProps,
  StackProps,
  TextProps,
  SafeProps,
  VectorProps,
  VectorAttributes,
  VectorPaintProps,
  VectorCircleProps,
  VectorRectProps,
  VectorViewportProps,
  VectorImageProps,
  VectorLinearGradientProps,
  VectorStopProps,
  VectorPatternProps,
  VectorFilterProps,
  VectorGaussianBlurProps,
  VectorMergeNodeProps,
  VectorTurbulenceProps,
  VectorDisplacementMapProps,
  VectorColorMatrixProps,
  VectorViewBox,
  VectorTransform,
  VectorTransformValue,
  VectorGroupProps,
  VectorPathProps,
  VectorDefsProps,
  VectorMaskProps,
  VectorClipProps,
  VectorTextProps,
  VectorRunProps,
  SpacerProps,
  FillProps,
  FillGradient,
  ImageProps,
  RasterProps,
  VideoProps,
  PlateProps,
  HtmlProps,
  PadValue,
  TextVariant,
  TextRun,
  TreeNodeSemantics,
  MeasureVectorBoundsOptions,
  TreeMotionSample,
  TreeNamespace,
  TreeBounds,
  TreePaint,
  TreeGeometry,
  TreeRelations,
} from "@superimg/stdlib/tree";

export { svgDocument, svgDocumentIdentity, SvgArtwork, svgPart } from "@superimg/stdlib/tree";
export { NativeSurface, type PreparedNativeSurface } from "@superimg/stdlib/tree";
export type { SvgDocument, SvgPaintEdit } from "@superimg/stdlib/tree";
export type { NativeSurfaceHost, NativeSurfaceFrame, NativeSurfaceInstance, NativeSurfaceModule, PreparedNativeModuleSet } from "@superimg/types";
