//! `superimgd` — Single Multi-Project Warm Media Daemon, BlobStore,
//! Shadow-Git Snapshots, and Boundary Harness Integration.

export { createBlobStore } from "./blob-store.js";
export type { BlobStore, StoredBlob } from "./blob-store.js";

export {
  createShadowSnapshot,
  listShadowSnapshots,
  diffShadowSnapshot,
  revertToShadowSnapshot,
} from "./shadow-git.js";
export type {
  ShadowSnapshotRecord,
  ShadowSnapshotDiffFile,
  ShadowSnapshotDiff,
} from "./shadow-git.js";

export { createLocationManager } from "./location-runtime.js";
export type {
  CachedMediaCompilation,
  ProjectLocationRuntime,
  LocationManager,
} from "./location-runtime.js";

export {
  SUPERIMG_DAEMON_INTERACTIONS,
  COMPILED_SUPERIMG_DAEMON,
  SUPERIMG_CORE_OPS,
  SUPERIMG_OWNER_ONLY_OPS,
  SUPERIMG_CONFIRM_FIRST_OPS,
  SUPERIMG_DAEMON_GRANT_PRESETS,
} from "./harness-contract.js";

export {
  SUPERIMG_DAEMON_APP,
  SUPERIMG_DAEMON_VERSION,
  SUPERIMG_DAEMON_PROTOCOL_VERSION,
  createSuperImgDaemon,
  startSuperImgDaemon,
  connectSuperImgDaemon,
} from "./server.js";
export type {
  SuperImgSurfaceState,
  StoredProposal,
  SuperImgDaemonOptions,
  SuperImgDaemon,
} from "./server.js";
