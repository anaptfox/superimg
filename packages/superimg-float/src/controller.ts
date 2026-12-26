//! CAS-backed Float Controller (`createRevisionStore`), last-accepted-frame
//! retention on compile errors, fast sequential `captureThumbnails` (using
//! `page.capturePage()`, never `page.webContents.capturePage()`), and
//! `window.superimgFloatBridge` contract.

import {
  createRevisionStore,
  type HarnessEnvelope,
  type RevisionState,
  type RevisionStore,
  type RevisionWaitOptions,
} from "@foxworth/boundary/harness";
import type { OutlinePart } from "@superimg/types";
import {
  buildFloatSpaceSpec,
  type FloatPlacementPreference,
  type FloatPresenceDeclaration,
} from "./space.js";

export interface FloatSurfaceState {
  readonly entry: string | null;
  readonly outline: readonly OutlinePart[];
  readonly partId: string | null;
  readonly frame: number;
  readonly seconds: number;
  readonly playing: boolean;
  readonly aspect: string;
  readonly stageSize: readonly [number, number];
  readonly hudVisible: boolean;
  readonly reducedMotion: boolean;
  /** Hash of the last frame/compile accepted cleanly on stage (preserved across errors!). */
  readonly lastAcceptedHash: string | null;
  /** Latest compile/render error message without discarding `lastAcceptedHash`. */
  readonly lastError: string | null;
  readonly placement: FloatPlacementPreference;
}

export interface FloatThumbnailItem {
  readonly partId: string;
  readonly label: string;
  readonly atSeconds: number;
  readonly bytes: Uint8Array;
  readonly mimeType: "image/png";
}

export interface FloatStageDriver {
  /** Navigate the already-loaded stage to a part/timestamp without cold reload. */
  seekStage(target: { readonly partId?: string; readonly seconds?: number }): Promise<void>;
  /** Capture the mounted stage directly via `page.capturePage()` (NOT `page.webContents.capturePage()`). */
  capturePage(): Promise<Uint8Array>;
}

export interface FloatControllerOptions {
  readonly initialState?: Partial<FloatSurfaceState>;
  readonly store?: RevisionStore<FloatSurfaceState>;
  readonly driver?: FloatStageDriver;
}

const DEFAULT_FLOAT_STATE: FloatSurfaceState = {
  entry: null,
  outline: [],
  partId: null,
  frame: 0,
  seconds: 0,
  playing: false,
  aspect: "16:9",
  stageSize: [640, 360],
  hudVisible: true,
  reducedMotion: false,
  lastAcceptedHash: null,
  lastError: null,
  placement: {},
};

const ASPECT_SIZES: Readonly<Record<string, readonly [number, number]>> = {
  "16:9": [640, 360],
  "9:16": [360, 640],
  "1:1": [480, 480],
  "4:5": [400, 500],
};

/**
 * Create a media-agnostic Float Controller backed by Boundary's CAS
 * `RevisionStore<FloatSurfaceState>`.
 */
export function createFloatController(options: FloatControllerOptions = {}) {
  const store: RevisionStore<FloatSurfaceState> =
    options.store ??
    createRevisionStore<FloatSurfaceState>({
      ...DEFAULT_FLOAT_STATE,
      ...(options.initialState ?? {}),
    });

  const driver = options.driver;

  async function mutate(
    updater: (current: FloatSurfaceState) => FloatSurfaceState,
    expectedRevision?: number,
  ): Promise<HarnessEnvelope<RevisionState<FloatSurfaceState>>> {
    return await store.mutate(
      expectedRevision !== undefined ? { expectedRevision } : {},
      updater,
    );
  }

  return {
    store,
    snapshot(): RevisionState<FloatSurfaceState> {
      return store.snapshot();
    },
    wait(waitOptions?: RevisionWaitOptions<FloatSurfaceState>) {
      return store.wait(waitOptions);
    },
    subscribe(listener: (snapshot: RevisionState<FloatSurfaceState>) => void) {
      return store.subscribe(listener);
    },

    /** Emit the current Quark `quark-space` presence declarations (strictly <= 2 surfaces). */
    spaceSpec(): readonly FloatPresenceDeclaration[] {
      const s = store.snapshot().state;
      return buildFloatSpaceSpec({
        stageSize: s.stageSize,
        hudVisible: s.hudVisible,
        placement: s.placement,
      });
    },

    /** Commit a successful compile update, clearing any previous compile error. */
    applyCompileUpdate(update: {
      readonly entry: string;
      readonly hash: string;
      readonly outline: readonly OutlinePart[];
    }) {
      return mutate((cur) => ({
        ...cur,
        entry: update.entry,
        outline: update.outline,
        partId:
          cur.partId && update.outline.some((p) => p.id === cur.partId)
            ? cur.partId
            : (update.outline[0]?.id ?? null),
        lastAcceptedHash: update.hash,
        lastError: null,
      }));
    },

    /** Record a compile error while strictly preserving `lastAcceptedHash` and the visible stage. */
    applyCompileError(message: string) {
      return mutate((cur) => ({
        ...cur,
        lastError: message,
      }));
    },

    async go(partId: string, expectedRevision?: number) {
      const cur = store.snapshot().state;
      const part = cur.outline.find((p) => p.id === partId);
      const seconds = part ? part.startSeconds : cur.seconds;
      if (driver) await driver.seekStage({ partId, seconds });
      return await mutate(
        (state) => ({ ...state, partId, seconds }),
        expectedRevision,
      );
    },

    async seek(seconds: number, expectedRevision?: number) {
      const clamped = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
      if (driver) await driver.seekStage({ seconds: clamped });
      return await mutate(
        (state) => {
          const matchedPart = state.outline.find(
            (p) => clamped >= p.startSeconds - 1e-4 && clamped <= p.endSeconds + 1e-4,
          );
          return {
            ...state,
            seconds: clamped,
            ...(matchedPart ? { partId: matchedPart.id } : {}),
          };
        },
        expectedRevision,
      );
    },

    async replay(expectedRevision?: number) {
      const cur = store.snapshot().state;
      const activePart = cur.outline.find((p) => p.id === cur.partId);
      const startSeconds = activePart ? activePart.startSeconds : 0;
      if (driver) await driver.seekStage({ seconds: startSeconds, ...(activePart ? { partId: activePart.id } : {}) });
      return await mutate(
        (state) => ({ ...state, seconds: startSeconds, playing: true }),
        expectedRevision,
      );
    },

    setAspect(aspect: string, customSize?: readonly [number, number], expectedRevision?: number) {
      const stageSize = customSize ?? ASPECT_SIZES[aspect] ?? store.snapshot().state.stageSize;
      return mutate((state) => ({ ...state, aspect, stageSize }), expectedRevision);
    },

    setReducedMotion(reducedMotion: boolean, expectedRevision?: number) {
      return mutate((state) => ({ ...state, reducedMotion }), expectedRevision);
    },

    setHudVisible(hudVisible: boolean, expectedRevision?: number) {
      return mutate((state) => ({ ...state, hudVisible }), expectedRevision);
    },

    setPlacement(placement: Partial<FloatPlacementPreference>, expectedRevision?: number) {
      return mutate(
        (state) => ({ ...state, placement: { ...state.placement, ...placement } }),
        expectedRevision,
      );
    },

    /** Capture current stage frame directly via `driver.capturePage()`. */
    async captureFrame(): Promise<Uint8Array> {
      if (!driver) throw new Error("FloatController has no attached stage driver for capturePage()");
      return await driver.capturePage();
    },

    /**
     * Fast sequential thumbnail strip on the ALREADY-LOADED stage: seeks each
     * `OutlinePart` in order and calls `driver.capturePage()` (zero cold reloads!),
     * then restores the previous playhead position.
     */
    async captureThumbnails(parts?: readonly OutlinePart[]): Promise<readonly FloatThumbnailItem[]> {
      if (!driver) throw new Error("FloatController has no attached stage driver for captureThumbnails()");
      const snapshot = store.snapshot().state;
      const list = parts ?? snapshot.outline;
      const out: FloatThumbnailItem[] = [];
      for (const part of list) {
        const atSeconds = part.startSeconds;
        await driver.seekStage({ partId: part.id, seconds: atSeconds });
        const bytes = await driver.capturePage();
        out.push({
          partId: part.id,
          label: part.label,
          atSeconds,
          bytes,
          mimeType: "image/png",
        });
      }
      // Restore playhead to where the user was parked.
      await driver.seekStage({
        ...(snapshot.partId ? { partId: snapshot.partId } : {}),
        seconds: snapshot.seconds,
      });
      return out;
    },
  };
}

export type FloatController = ReturnType<typeof createFloatController>;

/** Parameterized `window.superimgFloatBridge` surface exposed to preload/renderer. */
export interface SuperImgFloatBridge {
  state(): RevisionState<FloatSurfaceState>;
  go(partId: string): Promise<HarnessEnvelope<RevisionState<FloatSurfaceState>>>;
  seek(seconds: number): Promise<HarnessEnvelope<RevisionState<FloatSurfaceState>>>;
  replay(): Promise<HarnessEnvelope<RevisionState<FloatSurfaceState>>>;
  setAspect(aspect: string): Promise<HarnessEnvelope<RevisionState<FloatSurfaceState>>>;
  setReducedMotion(reduced: boolean): Promise<HarnessEnvelope<RevisionState<FloatSurfaceState>>>;
  setHudVisible(visible: boolean): Promise<HarnessEnvelope<RevisionState<FloatSurfaceState>>>;
  captureFrame(): Promise<Uint8Array>;
  subscribe(listener: (snapshot: RevisionState<FloatSurfaceState>) => void): () => void;
}

export function createFloatBridge(controller: FloatController): SuperImgFloatBridge {
  return {
    state: () => controller.snapshot(),
    go: (partId) => controller.go(partId),
    seek: (seconds) => controller.seek(seconds),
    replay: () => controller.replay(),
    setAspect: (aspect) => controller.setAspect(aspect),
    setReducedMotion: (reduced) => controller.setReducedMotion(reduced),
    setHudVisible: (visible) => controller.setHudVisible(visible),
    captureFrame: () => controller.captureFrame(),
    subscribe: (listener) => controller.subscribe(listener),
  };
}
