export { h, isMediaElement, assertMediaElement, MEDIA_ELEMENT } from "./h.js";
export type { MediaBlendMode, MediaChild, MediaElement } from "./node-types.js";
export { lower, type LowerOptions } from "./lower.js";
export { lowerSvg, type LowerSvgOptions } from "./lower-svg.js";
export {
  lowerDisplayList,
  DISPLAY_LIST_KIND,
  DISPLAY_LIST_SCHEMA_VERSION,
  type LowerDisplayListOptions,
  type DisplayListFrame,
  type DisplayOp,
  type DisplayOpBase,
  type DisplayMatrix,
  type DisplayRect,
  type DisplayPaint,
  type DisplayGradientStop,
  type DisplayStroke,
  type DisplayBlendMode,
  type DisplayClip,
  type DisplayMask,
  type DisplayShadow,
  type DisplayTextRun,
  type DisplayTextLine,
  type DisplayAnchor,
  type DisplayListIssue,
} from "./display-list.js";
export {
  encodeDisplayListBinary,
  indexDisplayListBinary,
  decodeDisplayListBinary,
  DISPLAY_LIST_BINARY_MAGIC,
  DISPLAY_LIST_BINARY_VERSION,
} from "./display-list-binary.js";
export { needsBrowser, checkNativePortability, type NativePortabilityResult, type BrowserReason, type NeedsBrowserConfig, type NeedsBrowserResult } from "./classify.js";
export { layoutTree, layoutElement, PRIMITIVE_TYPES } from "./layout.js";
export {
  Frame,
  Stack,
  Text,
  DEFAULT_TEXT_COLOR,
  inkFor,
  Safe,
  Spacer,
  Fill,
  Image,
  Video,
  Plate,
  Html,
  type FrameProps,
  type StackProps,
  type TextProps,
  type SafeProps,
  type BoxProps,
  type BoxShadow,
  type BoxMask,
  type SpacerProps,
  type FillProps,
  type FillGradient,
  type ImageProps,
  type VideoProps,
  type PlateProps,
  type HtmlProps,
  type PadValue,
  type TextVariant,
  type TextRun,
} from "./primitives.js";
export {
  Vector,
  vector,
  VECTOR_NODE_TYPES,
  formatVectorPoints,
  type VectorPoint,
  type VectorPointsValue,
  type VectorAttributes,
  type VectorPaintProps,
  type VectorCircleProps,
  type VectorRectProps,
  type VectorLineProps,
  type VectorEllipseProps,
  type VectorPolylineProps,
  type VectorPolygonProps,
  type VectorViewportProps,
  type VectorImageProps,
  type VectorLinearGradientProps,
  type VectorRadialGradientProps,
  type VectorStopProps,
  type VectorPatternProps,
  type VectorFilterProps,
  type VectorGaussianBlurProps,
  type VectorMergeNodeProps,
  type VectorTurbulenceProps,
  type VectorDisplacementMapProps,
  type VectorColorMatrixProps,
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
} from "./vector.js";
export { Code, type CodeProps } from "./code-node.js";

export {
  walkMediaTree,
  measureVectorBounds,
  type MeasureVectorBoundsOptions,
  type TreeNodeSemantics,
  type TreeMotionSample,
  type TreeNamespace,
  type TreeBounds,
  type TreePaint,
  type TreeGeometry,
  type TreeRelations,
} from "./walk.js";

export { visual, Instance, Scene, Connect, AnchorLink, EntityHandoff, resolveSceneTree, collectSceneDescriptions, collectSceneSnapshots, multiplySceneMatrices, transformScenePoint, placeSceneSnapshot, transformSceneBounds } from "./scene.js";
export { subjectSet } from "./subjects.js";
export { svgDocument, svgDocumentIdentity, SvgArtwork, svgPart } from "../svg/document-artwork.js";
export { NativeSurface, type PreparedNativeSurface } from "./native-surface.js";
export type { SvgDocument } from "../svg/document-artwork.js";
export type { SvgPaintEdit } from "../svg/document-tree.js";
export type { SubjectDesign, SubjectEntity, SubjectSample, SubjectSet } from "./subjects.js";
export type { SubjectBinding, SubjectValue } from "../scene-types.js";
export type { ResolveSceneOptions } from "./scene.js";

export { resolveCamera, cameraMatrix, interpolateCamera } from "./scene-camera.js";

export { vsvg, svgFragment } from "./vector-markup.js";
export { Raster, RasterSurface, type RasterProps, type RasterSurfaceProps } from "./raster.js";
export {
  keepRectInside,
  placeBesideAnchor,
  resolveSpatialLayout,
  type SpatialRect,
  type SpatialSide,
  type SpatialAnchorTarget,
  type SpatialObstacle,
  type SpatialCorridor,
  type SpatialConstraintItem,
  type ResolveSpatialLayoutOptions,
  type ResolvedSpatialItem,
  type SpatialLayoutResult,
} from "./spatial-layout.js";

export { resolvePaint as resolveDisplayPaint } from "./svg-paint.js";
