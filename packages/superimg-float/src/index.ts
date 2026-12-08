//! `@foxworth/superimg-float` — Shared media-agnostic floating preview host
//! backed by Quark `quark-space` constraints and Boundary `RevisionStore` CAS.

export {
  MAX_FLOAT_SURFACES,
  buildFloatSpaceSpec,
  solveFloatPlacement,
} from "./space.js";
export type {
  FloatBand,
  FloatEdge,
  FloatDisplaySelector,
  FloatRect,
  FloatDisplayInfo,
  FloatSpaceField,
  FloatSpaceConstraint,
  FloatEtiquette,
  FloatPresenceDeclaration,
  FloatPlacementPreference,
  BuildFloatSpaceOptions,
  SolvedFloatSurface,
} from "./space.js";

export {
  createFloatController,
  createFloatBridge,
} from "./controller.js";
export type {
  FloatSurfaceState,
  FloatThumbnailItem,
  FloatStageDriver,
  FloatControllerOptions,
  FloatController,
  SuperImgFloatBridge,
} from "./controller.js";
