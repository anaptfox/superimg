//! Per-frame stdlib binding — video sync and scale helpers (+ optional IR sink).

import type { Stdlib } from "@superimg/types";
import { sync as videoSync, type ClipSyncOptions } from "@superimg/stdlib/video";
import type { MediaVideoOptions, MediaYoutubeOptions } from "@superimg/stdlib/media";
import { getMediaPack, getVideoSync, type StaticStdlib } from "./stdlib.js";
import type { IrInstrumentSink } from "../ir/instrument.js";

export interface TimingWindow {
  fps: number;
  frame: number;
  totalFrames: number;
  progress: number;
  timeSeconds: number;
  durationSeconds: number;
}

export function bindStdTiming(
  base: StaticStdlib,
  window: TimingWindow,
  scale = 1,
  instrument?: IrInstrumentSink,
): Stdlib {
  const sceneId = instrument?.sceneId ?? "default";
  const sceneStartFrame = instrument?.sceneStartFrame ?? 0;
  const totalFrames = instrument?.totalFrames ?? window.totalFrames;
  const frame = instrument?.frame ?? window.frame;
  const strict = instrument?.strictIds === true;

  /** Only require ids when the matching IR hook is active (strict compile attaches all hooks). */
  const requireId = (
    api: string,
    id: string | undefined,
    hookActive: boolean,
  ): string => {
    if (id) return id;
    if (strict && instrument && hookActive) {
      throw new Error(
        `${api}: missing required id (Media IR). Pass id: "my.${api.split(".").pop()}"`,
      );
    }
    if (instrument && hookActive) {
      instrument.onIssue?.({
        code: "anonymous_id",
        message: `${api} has no stable id; temporal semantics are sampled`,
        sceneId,
        frame,
      });
    }
    return "";
  };

  return {
    ...base,
    px: (value: number) => `${value * scale}px`,
    scale,
    video: {
      sync: (opts: ClipSyncOptions) => {
        const videoSyncFn = getVideoSync(base) ?? videoSync;
        const hook = !!instrument?.onVideoSync;
        const id = requireId("std.video.sync", opts.id, hook);
        const result = videoSyncFn(opts, window.fps);
        if (id && instrument?.onVideoSync) {
          instrument.onVideoSync({
            localId: id,
            sceneId,
            src: opts.src,
            mediaTime: result.time,
            frame,
            sceneStartFrame,
            totalFrames,
          });
        }
        return result;
      },
    },
    media: {
      video: (opts: MediaVideoOptions) => {
        const pack = getMediaPack(base);
        if (!pack) {
          throw new Error(
            'SuperImg stdlib capability "media" was not prepared. Load templates through Player/createRenderPlan before rendering.',
          );
        }
        return pack.video(opts, window.fps);
      },
      youtube: (opts: MediaYoutubeOptions) => {
        const pack = getMediaPack(base);
        if (!pack) {
          throw new Error(
            'SuperImg stdlib capability "media" was not prepared. Load templates through Player/createRenderPlan before rendering.',
          );
        }
        return pack.youtube(opts, window.fps);
      },
    },
  };
}
