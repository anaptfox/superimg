//! Lightweight, framework-neutral embeddable studio/scrubber view built on DomPlayer.

import type { AnyTemplateModule, MediaEdition } from "@superimg/types";
import { createDomPlayer, type DomPlayer } from "./dom-player.js";
import type { LoadResult, PlayerInput } from "./player-types.js";

export interface MediaScrubberOptions {
  /** Initial edition id (`"default"` or a key from `media.editions`). */
  edition?: string;
  /** Runtime data merged over `media.sample`. */
  data?: Record<string, unknown>;
  /** Start playing automatically after initial load (default: `false`). */
  autoplay?: boolean;
  /** Override loop mode (defaults to `media.config?.temporal === "loop"`). */
  loop?: boolean;
  /** Optional title shown in the header bar. */
  title?: string;
  /** Optional asset resolver forwarded to `DomPlayer.load`. */
  assetResolver?: (filename: string) => string;
  /** Called whenever the active edition changes. */
  onEditionChange?: (editionId: string) => void;
  /** Called on frame updates. */
  onFrame?: (frame: number, totalFrames: number) => void;
}

export interface MediaScrubberController {
  readonly player: DomPlayer;
  readonly root: HTMLElement;
  /** Resolves once the initial edition load settles. */
  readonly ready: Promise<LoadResult>;
  getEdition(): string;
  setEdition(editionId: string): Promise<LoadResult>;
  setData(data: Record<string, unknown>): Promise<void>;
  seek(to: { frame: number } | { seconds: number } | { progress: number }): Promise<void>;
  play(): void;
  pause(): void;
  togglePlayPause(): void;
  dispose(): void;
}

const SCRUBBER_CSS = `
.si-scrubber{box-sizing:border-box;display:flex;flex-direction:column;gap:12px;width:100%;height:100%;min-height:360px;background:#0b0d12;color:#e5e7eb;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;padding:14px;border-radius:10px;border:1px solid #1f2430;outline:none;}
.si-scrubber *{box-sizing:border-box;}
.si-scrubber-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;}
.si-scrubber-title{font-size:13px;font-weight:600;color:#f3f4f6;margin:0;}
.si-scrubber-meta{display:flex;align-items:center;gap:8px;font-size:12px;color:#9ca3af;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;}
.si-scrubber-stage-wrap{flex:1 1 auto;min-height:200px;display:flex;align-items:center;justify-content:center;background:#07090d;border:1px solid #1b202c;border-radius:8px;overflow:hidden;padding:12px;}
.si-scrubber-stage{width:100%;height:100%;max-width:100%;max-height:100%;}
.si-scrubber-controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;background:#121621;border:1px solid #1f2430;border-radius:8px;}
.si-scrubber-btn{appearance:none;background:#1b2130;color:#e5e7eb;border:1px solid #2b3347;border-radius:6px;padding:4px 9px;font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;cursor:pointer;line-height:1.4;}
.si-scrubber-btn:hover{background:#252d40;}
.si-scrubber-btn[data-active="true"]{background:#3b82f6;border-color:#60a5fa;color:#fff;}
.si-scrubber-select{background:#1b2130;color:#e5e7eb;border:1px solid #2b3347;border-radius:6px;padding:4px 8px;font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;}
.si-scrubber-range{flex:1 1 160px;accent-color:#3b82f6;cursor:pointer;}
.si-scrubber-time{font-size:12px;color:#cbd5e1;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;min-width:150px;text-align:right;}
`;

function resolveContainer(container: string | HTMLElement): HTMLElement {
  if (typeof container !== "string") return container;
  const el = document.querySelector<HTMLElement>(container);
  if (!el) throw new Error(`Media scrubber container not found: ${container}`);
  return el;
}

function getEditionsMap(
  media: AnyTemplateModule,
): Readonly<Record<string, MediaEdition<unknown, unknown>>> {
  return (
    (media as { editions?: Readonly<Record<string, MediaEdition<unknown, unknown>>> }).editions ??
    {}
  );
}

function projectEditionInput(media: AnyTemplateModule, editionId: string): PlayerInput {
  if (editionId === "default") return media as PlayerInput;
  const edition = getEditionsMap(media)[editionId];
  if (!edition) {
    throw new RangeError(`Unknown media edition "${editionId}"`);
  }
  return {
    ...media,
    render: (edition.render as AnyTemplateModule["render"] | undefined) ?? media.render,
    config: {
      ...(media.config ?? {}),
      width: edition.size.width,
      height: edition.size.height,
    },
  } as PlayerInput;
}

function formatSeconds(seconds: number): string {
  return `${Math.max(0, seconds).toFixed(2)}s`;
}

/**
 * Mount a self-contained, zero-framework media scrubber and edition switcher
 * backed by `createDomPlayer`. Suitable for embedding directly in dev routes.
 */
export function mountMediaScrubber(
  container: string | HTMLElement,
  media: AnyTemplateModule,
  options: MediaScrubberOptions = {},
): MediaScrubberController {
  const host = resolveContainer(container);
  const editions = getEditionsMap(media);
  const editionIds = ["default", ...Object.keys(editions)];
  let currentEdition = options.edition && editionIds.includes(options.edition) ? options.edition : "default";
  let currentData = options.data;
  let loopEnabled = options.loop ?? media.config?.temporal === "loop";
  let disposed = false;
  let isScrubbing = false;

  const root = document.createElement("div");
  root.className = "si-scrubber";
  root.tabIndex = 0;

  const styleEl = document.createElement("style");
  styleEl.textContent = SCRUBBER_CSS;

  const header = document.createElement("div");
  header.className = "si-scrubber-bar";

  const titleEl = document.createElement("h2");
  titleEl.className = "si-scrubber-title";
  titleEl.textContent = options.title ?? "SuperImg Studio";

  const metaEl = document.createElement("div");
  metaEl.className = "si-scrubber-meta";

  const sizeBadge = document.createElement("span");
  sizeBadge.dataset.role = "size";
  metaEl.appendChild(sizeBadge);

  let editionSelect: HTMLSelectElement | null = null;
  if (editionIds.length > 1) {
    editionSelect = document.createElement("select");
    editionSelect.className = "si-scrubber-select";
    editionSelect.setAttribute("aria-label", "Edition");
    for (const id of editionIds) {
      const opt = document.createElement("option");
      opt.value = id;
      const ed = id === "default" ? undefined : editions[id];
      opt.textContent = ed ? `${id} (${ed.size.width}×${ed.size.height})` : "default";
      if (id === currentEdition) opt.selected = true;
      editionSelect.appendChild(opt);
    }
    metaEl.appendChild(editionSelect);
  }

  header.append(titleEl, metaEl);

  const stageWrap = document.createElement("div");
  stageWrap.className = "si-scrubber-stage-wrap";
  const stageEl = document.createElement("div");
  stageEl.className = "si-scrubber-stage";
  stageWrap.appendChild(stageEl);

  const controls = document.createElement("div");
  controls.className = "si-scrubber-controls";

  const makeButton = (label: string, ariaLabel: string, role: string): HTMLButtonElement => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "si-scrubber-btn";
    btn.textContent = label;
    btn.setAttribute("aria-label", ariaLabel);
    btn.dataset.role = role;
    return btn;
  };

  const playBtn = makeButton("Play", "Play or pause", "play-pause");
  const firstBtn = makeButton("|<", "First frame", "first");
  const prevBtn = makeButton("-1f", "Previous frame", "prev");
  const nextBtn = makeButton("+1f", "Next frame", "next");
  const lastBtn = makeButton(">|", "Last frame", "last");
  const loopBtn = makeButton("Loop", "Toggle loop", "loop");
  loopBtn.dataset.active = String(loopEnabled);

  const range = document.createElement("input");
  range.type = "range";
  range.className = "si-scrubber-range";
  range.min = "0";
  range.max = "0";
  range.step = "1";
  range.value = "0";
  range.setAttribute("aria-label", "Scrub frame");

  const timeEl = document.createElement("span");
  timeEl.className = "si-scrubber-time";
  timeEl.dataset.role = "time";
  timeEl.textContent = "0.00s / 0.00s · f:0/0";

  controls.append(playBtn, firstBtn, prevBtn, nextBtn, lastBtn, range, timeEl, loopBtn);
  root.append(styleEl, header, stageWrap, controls);
  host.appendChild(root);

  const player = createDomPlayer({
    container: stageEl,
    playerMode: "dev",
  });

  const syncUi = (): void => {
    if (disposed) return;
    let state;
    try {
      state = player.getState();
    } catch {
      return;
    }
    sizeBadge.textContent = `${state.width}×${state.height}`;
    const isAnimated = state.totalFrames > 1;
    controls.style.display = isAnimated ? "flex" : "none";
    const maxFrame = Math.max(0, state.totalFrames - 1);
    range.max = String(maxFrame);
    if (!isScrubbing) {
      range.value = String(Math.min(maxFrame, Math.max(0, state.currentFrame)));
    }
    playBtn.textContent = state.isPlaying ? "Pause" : "Play";
    const seconds = state.fps > 0 ? state.currentFrame / state.fps : 0;
    timeEl.textContent = `${formatSeconds(seconds)} / ${formatSeconds(state.duration)} · f:${state.currentFrame}/${maxFrame}`;
  };

  const cleanupListeners: Array<() => void> = [];
  cleanupListeners.push(player.subscribe(syncUi));
  cleanupListeners.push(
    player.on("frame", (frame, totalFrames) => {
      syncUi();
      options.onFrame?.(frame, totalFrames);
    }),
  );

  const stepFrame = (delta: number): void => {
    let state;
    try {
      state = player.getState();
    } catch {
      return;
    }
    player.pause();
    const maxFrame = Math.max(0, state.totalFrames - 1);
    const target = Math.max(0, Math.min(maxFrame, state.currentFrame + delta));
    void player.seek({ frame: target });
  };

  const onPlayClick = (): void => player.togglePlayPause();
  const onFirstClick = (): void => {
    player.pause();
    void player.seek({ frame: 0 });
  };
  const onPrevClick = (): void => stepFrame(-1);
  const onNextClick = (): void => stepFrame(1);
  const onLastClick = (): void => {
    let state;
    try {
      state = player.getState();
    } catch {
      return;
    }
    player.pause();
    void player.seek({ frame: Math.max(0, state.totalFrames - 1) });
  };
  const onLoopClick = (): void => {
    loopEnabled = !loopEnabled;
    loopBtn.dataset.active = String(loopEnabled);
    void loadEdition(currentEdition);
  };
  const onRangeStart = (): void => {
    isScrubbing = true;
    try {
      player.store.beginScrub();
    } catch {
      // Ignore before ready
    }
  };
  const onRangeInput = (): void => {
    const target = Number.parseInt(range.value, 10);
    if (!Number.isFinite(target)) return;
    void player.store.seekFrame(target)?.catch(() => undefined);
  };
  const onRangeEnd = (): void => {
    if (!isScrubbing) return;
    isScrubbing = false;
    try {
      player.store.endScrub();
    } catch {
      // Ignore before ready
    }
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.target instanceof HTMLSelectElement || event.target instanceof HTMLTextAreaElement) return;
    if (event.key === " ") {
      event.preventDefault();
      player.togglePlayPause();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      stepFrame(event.shiftKey ? -10 : -1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      stepFrame(event.shiftKey ? 10 : 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      onFirstClick();
    } else if (event.key === "End") {
      event.preventDefault();
      onLastClick();
    }
  };

  playBtn.addEventListener("click", onPlayClick);
  firstBtn.addEventListener("click", onFirstClick);
  prevBtn.addEventListener("click", onPrevClick);
  nextBtn.addEventListener("click", onNextClick);
  lastBtn.addEventListener("click", onLastClick);
  loopBtn.addEventListener("click", onLoopClick);
  range.addEventListener("pointerdown", onRangeStart);
  range.addEventListener("input", onRangeInput);
  range.addEventListener("pointerup", onRangeEnd);
  range.addEventListener("change", onRangeEnd);
  root.addEventListener("keydown", onKeyDown);

  const loadEdition = async (editionId: string): Promise<LoadResult> => {
    const projected = projectEditionInput(media, editionId);
    const inputWithTemporal = {
      ...projected,
      config: {
        ...(projected.config ?? {}),
        temporal: loopEnabled ? "loop" : "once",
      },
    } as PlayerInput;
    currentEdition = editionId;
    if (editionSelect) editionSelect.value = editionId;
    const result = await player.load(inputWithTemporal, {
      ...(currentData !== undefined ? { data: currentData } : {}),
      ...(options.assetResolver !== undefined ? { assetResolver: options.assetResolver } : {}),
    });
    if (!disposed) {
      syncUi();
      if (options.autoplay && result.status === "success" && result.totalFrames > 1) {
        player.play();
      }
    }
    return result;
  };

  if (editionSelect) {
    const onEditionChange = (): void => {
      const next = editionSelect!.value;
      void loadEdition(next).then(() => {
        if (!disposed) options.onEditionChange?.(next);
      });
    };
    editionSelect.addEventListener("change", onEditionChange);
    cleanupListeners.push(() => editionSelect!.removeEventListener("change", onEditionChange));
  }

  const ready = loadEdition(currentEdition);

  return {
    player,
    root,
    ready,
    getEdition: () => currentEdition,
    setEdition: async (editionId) => {
      const result = await loadEdition(editionId);
      if (!disposed) options.onEditionChange?.(editionId);
      return result;
    },
    setData: async (data) => {
      currentData = data;
      await player.update({ data });
      syncUi();
    },
    seek: (to) => player.seek(to),
    play: () => player.play(),
    pause: () => player.pause(),
    togglePlayPause: () => player.togglePlayPause(),
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const dispose of cleanupListeners) dispose();
      playBtn.removeEventListener("click", onPlayClick);
      firstBtn.removeEventListener("click", onFirstClick);
      prevBtn.removeEventListener("click", onPrevClick);
      nextBtn.removeEventListener("click", onNextClick);
      lastBtn.removeEventListener("click", onLastClick);
      loopBtn.removeEventListener("click", onLoopClick);
      range.removeEventListener("pointerdown", onRangeStart);
      range.removeEventListener("input", onRangeInput);
      range.removeEventListener("pointerup", onRangeEnd);
      range.removeEventListener("change", onRangeEnd);
      root.removeEventListener("keydown", onKeyDown);
      player.dispose();
      root.remove();
    },
  };
}
