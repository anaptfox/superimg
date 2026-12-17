//! Public value surface for bare `import … from "@foxworth/superimg"` inside templates.
//!
//! Names match the value exports of the `superimg` package root
//! (`packages/superimg/src/index.ts` plus `index.shared.ts`). Internal
//! template-runtime helpers are intentionally absent so a missing named
//! import fails the bundle instead of running as `undefined`.

export {
  define,
  Pixels,
  palette,
  definePixels,
  video,
  image,
  svg,
  ogImage,
  collection,
  googleFont,
  source,
  layoutTimeline,
  preparedNarrationAudio,
  planNarration,
  h,
  Frame,
  Stack,
  Text,
  Safe,
  Vector,
  vector,
  vsvg,
  Spacer,
  Fill,
  Image,
  Raster,
  RasterSurface,
  Video,
  Plate,
  Html,
  svgDocument,
  svgDocumentIdentity,
  SvgArtwork,
  NativeSurface,
  svgPart,
  svgFragment,
} from "./template-runtime.js";

export {
  SuperImgError,
  isSuperImgError,
  TemplateRuntimeError,
  IOError,
  isMediaElement,
  listCollectionEntries,
  MEDIA_INPUTS_KIND,
  input,
  defineInputs,
  isMediaInputsDefinition,
  normalizeInputSchema,
  resolveInputDefaults,
  resolveInputValues,
  validateInputValues,
  defineLayout,
  isFolderLayout,
  isFolderLayoutEntry,
} from "@superimg/types";
export type {
  FolderLayout,
  FolderLayoutSpec,
  FolderLayoutEntry,
  FolderLayoutContext,
  FolderLayoutRouteContext,
  ProjectSafeArea,
  ProjectAudioTargets,
} from "@superimg/types";
export { inkFor, measureVectorBounds } from "@superimg/stdlib/tree";
export { getSafeBox, getSafeArea } from "@superimg/stdlib/safe-area";
export type { SubjectDesign, SubjectEntity, SubjectSample, SubjectSet, SubjectBinding, SubjectValue } from "./template-runtime.js";
export type { VisualDefinition, VisualFrame, VisualPart, InstanceProps, SpatialSceneProps, SceneProjection, SpatialSceneSnapshot, SceneBounds, ScenePosition, SceneMatrix, MediaSemantic, SceneHitRegion } from "./template-runtime.js";
