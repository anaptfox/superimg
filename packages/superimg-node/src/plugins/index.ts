//! SuperImg Sigil two-layer extensibility (data-only Packs + sealed Plugins).

export {
  SUPERIMG_PLUGIN_CONTRACT,
  SUPERIMG_PLUGIN_CONTRACT_DEF,
  SUPERIMG_PLUGIN_FOOTPRINTS,
} from "./contract.js";
export type {
  SuperImgPluginContract,
  SuperImgPluginExportAlias,
  SuperImgPluginAskAlias,
} from "./contract.js";

export {
  SUPERIMG_PACK_FORMAT,
  SUPERIMG_DATA_PACK_KINDS,
  motionTasteKind,
  themeTokensKind,
  destinationPresetKind,
  reviewPresetKind,
  createSuperImgPackHost,
  canonicalJson,
  checkMetaKeys,
  checkPackForHost,
  checkPacks,
  contribute,
  createPackHost,
  createRegistry,
  createRelease,
  defineKind,
  defineMetaSchema,
  defineModDataKind,
  definePack,
  formatModGuide,
  formatPackProblems,
  MAX_RELEASE_BYTES,
  nearestKey,
  readRelease,
  readReviewedContribution,
  releaseDigest,
  resolvePackOrder,
} from "./packs.js";
export type {
  MotionTasteValue,
  ThemeTokensValue,
  DestinationPresetValue,
  ReviewPresetValue,
  Kind,
  Pack,
  PackHost,
  PackHostModRegistration,
  Problem,
} from "./packs.js";

export { defineMediaLib } from "./media-lib.js";
export type {
  MediaLibDefinition,
  MediaLibDescriptor,
  MediaLibRegistrationResult,
} from "./media-lib.js";

export {
  attributeProposals,
  createSuperImgPluginHost,
  resolveContainedProjectFile,
} from "./host.js";
export type {
  SuperImgPluginAskContext,
  SuperImgPluginAskSelection,
  SuperImgPluginSourceImports,
  SuperImgPluginHelpers,
  SuperImgPluginAdapter,
  SuperImgPluginStepOptions,
  SuperImgPluginStepResult,
  RegisterSuperImgPluginOptions,
  SuperImgPluginInfo,
  SuperImgTransformResult,
  SuperImgPluginHostOptions,
  SuperImgPluginHost,
  BuiltMod,
  VerifyStatelessResult,
} from "./host.js";
