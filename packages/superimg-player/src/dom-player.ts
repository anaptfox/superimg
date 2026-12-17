//! Framework-neutral DOM Player surface over the unified MediaSession.

import type { NormalizedCue } from "@superimg/core/player-core";
import type {
  MediaFrameResult,
  MediaSession,
  RuntimeState,
  RuntimeStore,
} from "@superimg/media";
import type {
  AudioValue,
  CanvasSize,
  CompositionSchedule,
  DataOf,
  DriveSource,
  MediaInputSchema,
  PlaybackMode,
  ResolveBreakdown,
  ResolveCueFinding,
  SuperImgCapabilities,
} from "@superimg/types";
import type { PlayerAudioController } from "./player-audio.js";
import { browserPlayerCapabilities, hitTestStage, queryStageEntityBounds } from "./player-stage-query.js";
import {
  loadErrorResult,
  openPlayerSession,
  prepareSessionLoad,
  resolveMediaIRForSession,
  supersededLoadResult,
} from "./player-load.js";
import { LatestLoadTransaction } from "./load-transaction.js";
import { LatestSeekQueue } from "./seek-queue.js";
import { assertAcceptedSeek, PlayerNotReadyError, toRenderedPayload } from "./player-types.js";
import type {
  LoadOptions,
  LoadResult,
  PlayerEntityBound,
  PlayerEvents,
  PlayerHitMatch,
  PlayerInput,
  PlayerUpdate,
  PlayerPresentation,
  PlayerPerformanceSnapshot,
} from "./player-types.js";

import { RasterBindings, type RasterBinding } from "./raster-bindings.js";
import { AcceptedFrames } from "./accepted-frame.js";
import type { AcceptedFrame, PlayerFrameOptions } from "./player-types.js";

export interface DomPlayerOptions extends PlayerFrameOptions {
  /** Host element or CSS selector. Posters and fallbacks remain host-owned. */
  container: string | HTMLElement;
  /** Optional preview canvas override. */
  size?: CanvasSize;
  playbackMode?: PlaybackMode;
  playerMode?: "render-only" | "dev";
  /** Enable WebAudio preview playback when the loaded media declares `audio` (default `true`). */
  audio?: boolean;
  /** Initial WebAudio mute state (default `false`). */
  muted?: boolean;
  /** Initial WebAudio master volume 0..1 (default `1`). */
  volume?: number;
  /**
   * Reduced-motion preference forwarded to template render contexts.
   * `"auto"` (default) tracks `window.matchMedia("(prefers-reduced-motion: reduce)")` in browser
   * and defaults to `false` in SSR/Node. Pass a boolean to override.
   */
  reducedMotion?: boolean | "auto";
}

export type DomPlayerEvents = Omit<PlayerEvents, "checkpoint">;

export interface RecordedPlayerKeyframe {
  readonly atSeconds: number;
  readonly data?: Record<string, unknown>;
  readonly trigger?: string;
}

export interface DomPlayer<Media extends PlayerInput = PlayerInput> {
  readonly acceptedFrame: AcceptedFrame | null;
  /** Snapshot the accepted composition with live raster resources embedded as PNGs. */
  snapshotFrame(): AcceptedFrame | null;
  setSuspended(value: boolean): void;
  readonly container: HTMLElement;
  readonly store: RuntimeStore;
  readonly isMuted: boolean;
  readonly volume: number;
  readonly capabilities: SuperImgCapabilities;
  load<T extends Media>(input: T, options?: LoadOptions<NoInfer<T>>): Promise<LoadResult>;
  update(update: PlayerUpdate<Media>): Promise<void>;
  play(): void;
  pause(): void;
  togglePlayPause(): void;
  seek(to: { frame: number } | { progress: number } | { seconds: number }): Promise<void>;
  /** Serialized latest-wins seek for scrubbing/take switching without superseded rejections. */
  seekLatest(to: { frame: number } | { progress: number } | { seconds: number }): Promise<void>;
  setMuted(muted: boolean): void;
  setVolume(volume: number): void;
  /** Return the declared ViewModel `inputs` schema of the loaded media (if any). */
  getInputSchema(): MediaInputSchema | null;
  /** Return the current live input/data values bound to the mounted stage. */
  getInputs(): Readonly<Record<string, unknown>>;
  /** Live-update a single typed ViewModel input without tearing down the stage. */
  setInput<Key extends keyof DataOf<Media> & string>(key: Key, value: DataOf<Media>[Key]): Promise<void>;
  /** Live-update multiple typed ViewModel inputs without tearing down the stage. */
  setInputs(patch: Readonly<Partial<DataOf<Media>>>): Promise<void>;
  /** Fire a named ViewModel `trigger` input (incrementing its monotonic fire count) and re-render. */
  fireTrigger(key: string): Promise<number>;
  /** Toggle or restore reduced-motion mode live and re-render the current frame. */
  setReducedMotion(mode: boolean | "auto"): void;
  /** Hit-test normalized `[0..1]` stage coordinates against annotated entities/origins (innermost first). */
  hitTest(normX: number, normY: number): readonly PlayerHitMatch[];
  /** Return normalized `[0..1]` bounds of all annotated entities/origins on the mounted stage. */
  getEntityBounds(): readonly PlayerEntityBound[];
  /** Bind an IndexedRaster to every matching RasterSurface across loads. Unbind to clear it. */
  bindRaster(source: string, raster: RasterBinding): () => void;
  /** Listen for pointer clicks on an authored `entity` (or `"*"` for any entity); returns unsubscribe fn. */
  onEntityClick(entity: string, handler: (match: PlayerHitMatch, event: MouseEvent) => void): () => void;
  /** Bind clicks on an authored `entity` directly to a ViewModel `trigger` input; returns unsubscribe fn. */
  bindEntityTrigger(entity: string, triggerKey: string): () => void;
  /** Begin recording live `setInput` / `setInputs` / `fireTrigger` calls as `recordPath()` keyframes. */
  startRecordingPath(): void;
  /** Stop recording and return captured keyframes sorted chronologically. */
  stopRecordingPath(): readonly RecordedPlayerKeyframe[];
  getState(): RuntimeState;
  getPresentation(): PlayerPresentation;
  getPerformance(): PlayerPerformanceSnapshot | null;
  /** Refresh host geometry after a CSS transform that does not resize its box. */
  refreshGeometry(): void;
  /** Reload after data changes to resolve new cues. */
  getCues(): readonly NormalizedCue[];
  getCompositionSchedule(): CompositionSchedule | null;
  /** Script/film diagnostics published by `resolve()`. */
  getCueFindings(): readonly ResolveCueFinding[];
  /** Per-shot cast & prop breakdown published by `resolve()`. */
  getBreakdown(): ResolveBreakdown | null;
  getDriveKind(): DriveSource | null;
  suspendDrive(): () => void;
  cancelPendingLoad(): void;
  subscribe(listener: () => void): () => void;
  on<K extends keyof DomPlayerEvents>(event: K, callback: DomPlayerEvents[K]): () => void;
  off<K extends keyof DomPlayerEvents>(event: K, callback?: DomPlayerEvents[K]): void;
  dispose(): void;
}

/**
 * Create the small browser playback module. Loading is a two-phase candidate
 * commit, so a bad replacement never tears down the last valid frame.
 */
export function createDomPlayer<Media extends PlayerInput = PlayerInput>(options: DomPlayerOptions): DomPlayer<Media>;
export function createDomPlayer(options: DomPlayerOptions): DomPlayer {
  const container = resolveContainer(options.container);
  ensurePlayerHost(container);
  if (options.size) applyHostAspectRatio(container, options.size.width, options.size.height);

  let session: MediaSession | null = null;
  let stage: HTMLElement | null = null;
  let sessionDisposers: Array<() => void> = [];
  let disposed = false;
  let generation = 0;
  let suspended = options.suspended ?? false;
  const frames = new AcceptedFrames(options.onFrameAccepted);
  let compositionSchedule: CompositionSchedule | null = null;
  let resolveCues: ((fps: number, duration: number) => readonly NormalizedCue[]) | null = null;
  const getCues = (): readonly NormalizedCue[] => {
    const state = session?.getState();
    return state && resolveCues ? resolveCues(state.fps, state.duration) : [];
  };
  let resolvedCueFindings: readonly ResolveCueFinding[] = [];
  let resolvedBreakdown: ResolveBreakdown | null = null;
  let controls: Awaited<ReturnType<typeof prepareSessionLoad>>["controls"] | null = null;
  let currentInputs: Record<string, unknown> = {};
  let recordingPath = false;
  let recordedKeyframes: RecordedPlayerKeyframe[] = [];
  let audioController: PlayerAudioController | null = null;
  const audioEnabled = options.audio ?? true;
  let audioMuted = options.muted ?? false;
  let audioVolume = Math.max(0, Math.min(1, options.volume ?? 1));
  const loadTransaction = new LatestLoadTransaction();
  const seekQueue = new LatestSeekQueue<{ frame: number } | { progress: number } | { seconds: number }>();
  let playbackMode = options.playbackMode ?? "once";
  const explicitPlaybackMode = options.playbackMode !== undefined;
  const listeners = new Set<() => void>();
  let events: Partial<{ [K in keyof DomPlayerEvents]: Set<DomPlayerEvents[K]> }> = {};
  const entityClickHandlers = new Set<{ entity: string; handler: (match: PlayerHitMatch, event: MouseEvent) => void }>();
  const handleContainerClick = (event: MouseEvent): void => {
    if (disposed || entityClickHandlers.size === 0) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const normX = (event.clientX - rect.left) / rect.width;
    const normY = (event.clientY - rect.top) / rect.height;
    const matches = hitTestStage(stage, normX, normY);
    if (matches.length === 0) return;
    for (const entry of entityClickHandlers) {
      const hit = entry.entity === "*"
        ? matches[0]
        : matches.find((m) => m.entity === entry.entity);
      if (hit) entry.handler(hit, event);
    }
  };
  let clickAttached = false;
  const syncClickAttachment = (): void => {
    const needed = !disposed && entityClickHandlers.size > 0;
    if (needed && !clickAttached) {
      container.addEventListener("click", handleContainerClick);
      clickAttached = true;
    } else if (!needed && clickAttached) {
      container.removeEventListener("click", handleContainerClick);
      clickAttached = false;
    }
  };

  const reducedMotionController = createReducedMotionController(
    options.reducedMotion,
    () => {
      if (!disposed && session && session.getState().isReady) {
        void session.renderFrame(session.getState().currentFrame).catch(() => undefined);
      }
    },
  );

  const requireSession = (operation: string): MediaSession => {
    if (disposed || !session) throw new PlayerNotReadyError(operation);
    return session;
  };

  const currentSeconds = (current: MediaSession): number => {
    const state = current.getState();
    return state.fps > 0 ? state.currentFrame / state.fps : 0;
  };

  const emitState = (): void => listeners.forEach((listener) => listener());
  const emit = <K extends keyof DomPlayerEvents>(
    event: K,
    ...args: Parameters<DomPlayerEvents[K]>
  ): void => {
    events[event]?.forEach((callback) => {
      (callback as (...values: Parameters<DomPlayerEvents[K]>) => void)(...args);
    });
  };

  const rasters = new RasterBindings(() => stage, error => emit("error", error));
  const clearSessionWiring = (): void => {
    for (const dispose of sessionDisposers) dispose();
    sessionDisposers = [];
  };

  const getPresentation = (): PlayerPresentation => Object.freeze({
    generation,
    ...(session?.getPresentation() ?? { requestedFrame: null, accepted: null, isReady: false, isPending: false, disposed }),
  });

  const wireSession = (next: MediaSession): void => {
    // Detached containers can receive their first iframe document after load commits.
    const iframe = stage?.querySelector("iframe");
    const onLoad = () => rasters.refresh();
    iframe?.addEventListener("load", onLoad);
    sessionDisposers = [
      () => iframe?.removeEventListener("load", onLoad),
      next.subscribe(emitState),
      next.on("presentation", (presentation) => {
        if (!presentation.isPending) rasters.refresh();
        emit("presentation", getPresentation());
      }),
      next.on("rendered", (result) => {
        frames.publish(next.acceptedFrame, generation, error => emit("error", error));
        emit("rendered", toRenderedPayload(result));
        emit("frame", result.frame, next.getState().totalFrames);
      }),
      next.on("ready", () => emit("ready")),
      next.on("play", () => emit("play")),
      next.on("pause", () => emit("pause")),
      next.on("ended", () => {
        audioController?.pause();
        emit("ended");
      }),
      next.on("error", (error) => emit("error", error)),
    ];
  };

  const store: RuntimeStore = {
    getState: () => requireSession("store.getState").getState(),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    play: () => {
      const current = requireSession("store.play");
      current.play();
      if (!suspended) audioController?.play(currentSeconds(current));
    },
    pause: () => {
      requireSession("store.pause").pause();
      audioController?.pause();
    },
    togglePlayPause: () => {
      const current = requireSession("store.togglePlayPause");
      current.togglePlayPause();
      if (current.getState().isPlaying) audioController?.play(currentSeconds(current));
      else audioController?.pause();
    },
    beginScrub: () => requireSession("store.beginScrub").beginScrub(),
    endScrub: () => requireSession("store.endScrub").endScrub(),
    seekFrame: async (frame) => {
      const current = requireSession("store.seekFrame");
      const res = await current.seekFrame(frame);
      const state = current.getState();
      if (state.fps > 0) audioController?.seek(res.frame / state.fps, state.isPlaying);
    },
    seekProgress: async (progress) => {
      const current = requireSession("store.seekProgress");
      const res = await current.seekProgress(progress);
      const state = current.getState();
      if (state.fps > 0) audioController?.seek(res.frame / state.fps, state.isPlaying);
    },
  };

  return {
    container,
    store,
    get isMuted() { return audioMuted; },
    get volume() { return audioVolume; },
    get capabilities() { return browserPlayerCapabilities(audioEnabled); },
    async load(input: PlayerInput, loadOptions: LoadOptions = {}) {
      if (disposed) throw new Error("DomPlayer is disposed");
      const prevSession = session;
      const prevState = prevSession?.getState();
      const preserveSeconds =
        loadOptions.preserveTime && prevSession && prevState && prevState.fps > 0
          ? prevState.currentFrame / prevState.fps
          : null;
      const outcome = await loadTransaction.run({
        prepare: async (scope) => {
          let candidate: MediaSession | null = null;
          let candidateStage: HTMLElement | null = null;
          const candidateDisposers: Array<() => void> = [];
          const disposeCandidateEvents = () => {
            for (const dispose of candidateDisposers.splice(0)) dispose();
          };
          scope.defer(disposeCandidateEvents);
          scope.defer(() => candidateStage?.remove());
          scope.defer(() => candidate?.dispose());

          const prepared = await prepareSessionLoad(input, loadOptions, options.size);
          let nextPlaybackMode = playbackMode;
          if (!explicitPlaybackMode) {
            const temporal = (prepared.sessionInput as { config?: { temporal?: string } }).config?.temporal;
            nextPlaybackMode = temporal === "loop" ? "loop" : "once";
          }
          candidate = await openPlayerSession(
            {
              ...prepared,
              sessionInput: attachReducedMotionCarrier(
                prepared.sessionInput,
                reducedMotionController.get,
              ),
            },
            { fit: options.fit ?? "cover", ...loadOptions },
            loadOptions.playerMode ?? options.playerMode ?? "render-only",
            nextPlaybackMode,
          );
          const initialState = candidate.getState();
          resolveMediaIRForSession(loadOptions, {
            width: initialState.width,
            height: initialState.height,
            fps: initialState.fps,
            totalFrames: initialState.totalFrames,
          });

          const buffered: Array<{ type: "rendered"; result: MediaFrameResult } | { type: "ready" }> = [];
          candidateDisposers.push(
            candidate.on("rendered", (result) => buffered.push({ type: "rendered", result })),
            candidate.on("ready", () => buffered.push({ type: "ready" })),
          );
          candidateStage = createStage();
          candidateStage.style.visibility = "hidden";
          container.appendChild(candidateStage);
          const ready = candidate.ready();
          void ready.catch(() => undefined);
          await candidate.mount(candidateStage);
          await ready;
          if (preserveSeconds !== null && preserveSeconds > 0 && initialState.duration > 0) {
            const clampedSeconds = Math.min(preserveSeconds, initialState.duration);
            await candidate.seekTimeSeconds(clampedSeconds);
          }
          disposeCandidateEvents();
          let nextAudioController: PlayerAudioController | null = null;
          const authoredAudio = (prepared.sessionInput as { config?: { audio?: AudioValue } })?.config?.audio;
          if (audioEnabled && authoredAudio !== undefined) {
            const { createPlayerAudioController } = await import("./player-audio.js");
            nextAudioController = createPlayerAudioController({
              audio: authoredAudio,
              fps: initialState.fps,
              durationSeconds: initialState.duration,
              ...(loadOptions.assetResolver !== undefined ? { assetResolver: loadOptions.assetResolver } : {}),
              muted: audioMuted,
              volume: audioVolume,
            });
            scope.defer(() => nextAudioController?.dispose());
          }
          rasters.prepare(candidateStage);
          return {
            prepared,
            candidate,
            stage: candidateStage,
            buffered,
            initialState,
            playbackMode: nextPlaybackMode,
            audioController: nextAudioController,
            compositionSchedule: prepared.sessionInput.composition?.schedule ?? null,
            resolveCues: prepared.resolveCues,
          };
        },
        commit: (next) => {
          const preservePlaying = loadOptions.preserveTime && session?.playbackRequested;
          // Commit the already-painted candidate before removing the old surface.
          next.stage.style.visibility = "visible";
          audioController?.dispose();
          audioController = next.audioController;
          clearSessionWiring();
          session?.dispose();
          stage?.remove();
          session = next.candidate;
          if (suspended) session.setSuspended(true);
          generation++;
          compositionSchedule = next.compositionSchedule;
          resolveCues = next.resolveCues;
          resolvedCueFindings = next.prepared.cueFindings ? Object.freeze([...next.prepared.cueFindings]) : [];
          resolvedBreakdown = next.prepared.breakdown ?? null;
          controls = next.prepared.controls;
          currentInputs = controls.initial;
          stage = next.stage;
          playbackMode = next.playbackMode;
          wireSession(session);
          applyHostAspectRatio(container, next.initialState.width, next.initialState.height);
          if (preservePlaying) {
            session.play();
            if (!suspended) audioController?.play(currentSeconds(session));
          }
          emitState();
          emit("presentation", getPresentation());
          for (const event of next.buffered) {
            if (event.type === "rendered") {
              emit("rendered", toRenderedPayload(event.result));
              emit("frame", event.result.frame, session.getState().totalFrames);
            } else {
              emit("ready");
            }
          }
          const state = session.getState();
          frames.publish(session.acceptedFrame, generation, error => emit("error", error));
          return {
            status: "success" as const,
            cues: getCues(),
            totalFrames: state.totalFrames,
            duration: state.duration,
            width: state.width,
            height: state.height,
            fps: state.fps,
            ...(next.prepared.cueFindings !== undefined ? { cueFindings: resolvedCueFindings } : {}),
            ...(next.prepared.breakdown !== undefined ? { breakdown: next.prepared.breakdown } : {}),
          };
        },
      });
      if (outcome.status === "committed") return outcome.value;
      if (outcome.status === "superseded") return supersededLoadResult();
      const err = outcome.error instanceof Error ? outcome.error : new Error(String(outcome.error));
      emit("error", err);
      return loadErrorResult(outcome.error);
    },
    async update(update) {
      const current = requireSession("update");
      const next = { ...update };
      const size = next.size ? { ...next.size } : undefined;
      if (next.size) {
        next.width = next.size.width;
        next.height = next.size.height;
        delete next.size;
      }
      if (next.data) {
        next.data = controls!.patch(currentInputs, next.data);
      }
      await current.update(next);
      if (session === current && next.data) currentInputs = next.data;
      if (size && session === current) options.size = size;
    },
    getInputSchema: () => controls?.schema ?? null,
    getInputs: () => Object.freeze({ ...currentInputs }),
    async setInput(key, value) {
      await this.setInputs({ [key]: value });
    },
    async setInputs(patch) {
      const current = requireSession("setInputs");
      const candidate = controls!.patch(currentInputs, patch);
      await current.update({ data: candidate });
      if (session !== current) return;
      currentInputs = candidate;
      if (recordingPath) {
        recordedKeyframes.push({
          atSeconds: Number(currentSeconds(current).toFixed(4)),
          data: { ...patch },
        });
      }
    },
    async fireTrigger(key) {
      const current = requireSession("fireTrigger");
      if (controls?.schema && controls.schema[key]?.kind !== "trigger") throw new TypeError(`Unknown trigger "${key}".`);
      const prev = typeof currentInputs[key] === "number" && Number.isFinite(currentInputs[key] as number)
        ? (currentInputs[key] as number)
        : 0;
      const nextCount = prev + 1;
      const candidate = { ...currentInputs, [key]: nextCount };
      await current.update({ data: candidate });
      if (session !== current) return nextCount;
      currentInputs = candidate;
      if (recordingPath) {
        recordedKeyframes.push({
          atSeconds: Number(currentSeconds(current).toFixed(4)),
          trigger: key,
        });
      }
      return nextCount;
    },
    play: () => {
      const current = requireSession("play");
      current.play();
      if (!suspended) audioController?.play(currentSeconds(current));
    },
    pause: () => {
      requireSession("pause").pause();
      audioController?.pause();
    },
    togglePlayPause: () => {
      const current = requireSession("togglePlayPause");
      current.togglePlayPause();
      if (current.getState().isPlaying) audioController?.play(currentSeconds(current));
      else audioController?.pause();
    },
    async seek(to) {
      const current = requireSession("seek");
      const result = "frame" in to ? await current.seekFrame(to.frame)
        : "seconds" in to ? await current.seekTimeSeconds(to.seconds)
          : await current.seekProgress(to.progress);
      assertAcceptedSeek(result, "frame" in to ? to.frame : undefined);
      const state = current.getState();
      if (state.fps > 0) audioController?.seek(result.frame / state.fps, state.isPlaying);
    },
    seekLatest(to) {
      requireSession("seekLatest");
      return seekQueue.enqueue(to, async (target) => {
        if (disposed || !session) return;
        const current = session;
        const result = "frame" in target ? await current.seekFrame(target.frame)
          : "seconds" in target ? await current.seekTimeSeconds(target.seconds)
            : await current.seekProgress(target.progress);
        assertAcceptedSeek(result, "frame" in target ? target.frame : undefined);
        const state = current.getState();
        if (state.fps > 0) audioController?.seek(result.frame / state.fps, state.isPlaying);
      });
    },
    setMuted(muted) {
      audioMuted = muted;
      audioController?.setMuted(muted);
    },
    setVolume(volume) {
      audioVolume = Math.max(0, Math.min(1, volume));
      audioController?.setVolume(audioVolume);
    },
    setReducedMotion(mode) {
      reducedMotionController.setMode(mode);
    },
    hitTest(normX, normY) {
      return hitTestStage(stage, normX, normY);
    },
    getEntityBounds() {
      return queryStageEntityBounds(stage);
    },
    bindRaster(source, raster) {
      if (disposed) throw new Error("DomPlayer is disposed");
      return rasters.bind(source, raster);
    },
    onEntityClick(entity, handler) {
      const entry = { entity, handler };
      entityClickHandlers.add(entry);
      syncClickAttachment();
      return () => {
        entityClickHandlers.delete(entry);
        syncClickAttachment();
      };
    },
    bindEntityTrigger(entity, triggerKey) {
      return this.onEntityClick(entity, () => {
        void this.fireTrigger(triggerKey).catch(() => undefined);
      });
    },
    startRecordingPath() {
      recordingPath = true;
      recordedKeyframes = [];
      if (session) {
        recordedKeyframes.push({
          atSeconds: Number(currentSeconds(session).toFixed(4)),
          data: { ...currentInputs },
        });
      }
    },
    stopRecordingPath() {
      recordingPath = false;
      const out = [...recordedKeyframes].sort((a, b) => a.atSeconds - b.atSeconds);
      recordedKeyframes = [];
      return out;
    },
    getState: () => requireSession("getState").getState(),
    getPresentation,
    snapshotFrame() { return rasters.snapshot(this.acceptedFrame); },
    get acceptedFrame() { return frames.read(session?.acceptedFrame ?? null, generation); },
    setSuspended(value) {
      if (value === suspended) return;
      suspended = value;
      session?.setSuspended(value);
      if (session?.getState().isPlaying) audioController?.play(currentSeconds(session));
      else audioController?.pause();
    },
    getPerformance: () => {
      const snapshot = session?.getPerformance();
      return snapshot ? Object.freeze({ generation, ...snapshot }) : null;
    },
    refreshGeometry: () => requireSession("refreshGeometry").refreshGeometry(),
    getCues,
    getCompositionSchedule: () => compositionSchedule,
    getCueFindings: () => resolvedCueFindings,
    getBreakdown: () => resolvedBreakdown,
    getDriveKind: () => null,
    cancelPendingLoad: () => loadTransaction.invalidate(),
    suspendDrive: () => {
      if (disposed) throw new Error("DomPlayer is disposed");
      return () => undefined;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    on(event, callback) {
      let set = events[event] as Set<typeof callback> | undefined;
      if (!set) {
        set = new Set<typeof callback>();
        Object.assign(events, { [event]: set });
      }
      set.add(callback);
      return () => this.off(event, callback);
    },
    off(event, callback) {
      if (!callback) {
        events[event]?.clear();
        return;
      }
      events[event]?.delete(callback as never);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      rasters.dispose();
      frames.clear();
      generation++;
      loadTransaction.invalidate();
      seekQueue.clear();
      reducedMotionController.dispose();
      audioController?.dispose();
      audioController = null;
      clearSessionWiring();
      session?.dispose();
      session = null;
      stage?.remove();
      stage = null;
      compositionSchedule = null;
      resolveCues = null;
      resolvedCueFindings = [];
      resolvedBreakdown = null;
      emit("presentation", getPresentation());
      listeners.clear();
      events = {};
      entityClickHandlers.clear();
      syncClickAttachment();
    },
  };
}

function resolveContainer(target: string | HTMLElement): HTMLElement {
  if (typeof target === "string") {
    const element = document.querySelector(target);
    if (!element) throw new Error(`DomPlayer container not found: ${target}`);
    return element as HTMLElement;
  }
  return target;
}

function ensurePlayerHost(container: HTMLElement): void {
  if (typeof getComputedStyle === "function" && getComputedStyle(container).position === "static") {
    container.style.position = "relative";
  }
}

function createStage(): HTMLElement {
  const stage = document.createElement("div");
  stage.setAttribute("data-superimg-dom-stage", "1");
  stage.style.cssText = "position:absolute;inset:0;width:100%;height:100%;min-height:1px;";
  return stage;
}

function applyHostAspectRatio(container: HTMLElement, width?: number, height?: number): void {
  if (!(width && height && width > 0 && height > 0)) return;
  if (!container.style.aspectRatio) container.style.aspectRatio = `${width} / ${height}`;
  if (!container.style.width) container.style.width = "100%";
  if (!container.style.maxWidth) container.style.maxWidth = "100%";
  if (!container.style.background) container.style.background = "transparent";
  container.setAttribute("data-superimg-stage", "1");
  container.setAttribute("data-superimg-width", String(width));
  container.setAttribute("data-superimg-height", String(height));
}

const REDUCED_MOTION_SYMBOL = Symbol.for("superimg.reducedMotion");

function attachReducedMotionCarrier(
  input: PlayerInput,
  getReducedMotion: () => boolean,
): PlayerInput {
  const carrier = Object.create(input) as PlayerInput;
  Object.defineProperty(carrier, REDUCED_MOTION_SYMBOL, {
    value: getReducedMotion,
    enumerable: false,
    configurable: true,
  });
  return carrier;
}

function createReducedMotionController(
  initialMode: boolean | "auto" | undefined,
  onChange: () => void,
): { get: () => boolean; setMode: (mode: boolean | "auto") => void; dispose: () => void } {
  const mql =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;
  let mode: boolean | "auto" = initialMode ?? "auto";
  let current = typeof mode === "boolean" ? mode : Boolean(mql?.matches);
  const handleChange = (event: MediaQueryListEvent) => {
    if (mode !== "auto") return;
    const next = Boolean(event.matches);
    if (next === current) return;
    current = next;
    onChange();
  };
  let disposeListener: () => void = () => undefined;
  const attachListener = () => {
    disposeListener();
    disposeListener = () => undefined;
    if (mode !== "auto" || !mql) return;
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", handleChange);
      disposeListener = () => mql.removeEventListener("change", handleChange);
    } else if (typeof mql.addListener === "function") {
      mql.addListener(handleChange);
      disposeListener = () => mql.removeListener(handleChange);
    }
  };
  attachListener();
  return {
    get: () => current,
    setMode(nextMode) {
      mode = nextMode;
      const next = typeof nextMode === "boolean" ? nextMode : Boolean(mql?.matches);
      attachListener();
      if (next !== current) {
        current = next;
        onChange();
      }
    },
    dispose() {
      disposeListener();
    },
  };
}
