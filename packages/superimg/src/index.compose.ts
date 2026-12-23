//! Retained multi-scene composition authoring (`@foxworth/superimg/compose`).
export {
  retime, type RetimeMap, type RetimeOptions,
  sequence,
  together,
  choose,
  time,
  rebaseCompositionSources,
  replaceOccurrence,
  diffCompositionSchedules,
  source,
  transitions,
} from "@superimg/core/composition";
export type {
  CompositionScheduleDiff,
  ScheduleRangeChange,
  SourceInput,
  SourceFit,
  SourceImageOptions,
  SourceVideoOptions,
  BlurCrossfadeOpts,
  WipeOpts,
  DirectionalOpts,
  MaterializeOpts,
} from "@superimg/core/composition";
export type {
  Program,
  CompositionContent,
  Use,
  SequenceProgram,
  TogetherProgram,
  PlacedUse,
  ChooseProgram,
  CompositionLeafSchedule,
  CompositionSchedule,
  CompositionPlacement,
  RetainedComposition,
  CompositionEntryData,
} from "@superimg/types";
export { prepareComposition as prepareProgram } from "@superimg/core/player-composition";
export * from "@superimg/player/program";
export type {
  CompositionAssetProvider,
  CompositionAssetRequest,
  PreparedCompositionAsset,
  PrepareCompositionOptions as PrepareProgramOptions,
  PreparedComposition as PreparedProgram,
} from "@superimg/core/player-composition";
