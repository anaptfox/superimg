import type { ProgramPlayer, ProgramSession } from "./program.js";

export interface ProgramPosition {
  readonly id: string;
  readonly frame: number;
}

export interface ProgramTake {
  readonly fps: number;
  readonly totalFrames: number;
  readonly positions: readonly (ProgramPosition & { readonly at: number })[];
}

/** Resolve a recorded position by output frame. Unchanged frames hold until the next observation. */
export function positionAt(take: ProgramTake, frame: number): ProgramPosition {
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= take.totalFrames) throw new RangeError("Outside take");
  let lo = 0, hi = take.positions.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (take.positions[mid]!.at <= frame) lo = mid + 1;
    else hi = mid;
  }
  const position = take.positions[lo - 1];
  if (!position) throw new Error("Missing opening position");
  return {id: position.id, frame: position.frame};
}

function observe(session: ProgramSession, player: ProgramPlayer, accept: (p: ProgramPosition) => void) {
  if (session.mode !== "manual" || !player.on || !player.getPresentation || !session.currentId || session.snapshot().pending) {
    throw new Error("Requires a ready manual session with presentation events");
  }
  const read = () => {
    const state = session.snapshot();
    const shown = player.getPresentation?.();
    if (!state.pending && !state.disposed && state.currentId && shown?.accepted && !shown.isPending) {
      accept({id: state.currentId, frame: shown.accepted.frame});
    }
  };
  read();
  const off = player.on("presentation", read);
  const unsubscribe = session.on("state", state => state.disposed ? close() : read());
  function close() { off(); unsubscribe(); }
  return close;
}

export function recordPositions(session: ProgramSession, player: ProgramPlayer, fps: number, now: () => number) {
  const positions: ProgramTake["positions"][number][] = [];
  const start = now();
  const clock = () => Math.round((now() - start) * fps / 1000);
  let stopped = false;
  const close = observe(session, player, position => {
    const last = positions.at(-1);
    const at = last ? Math.max(last.at, clock()) : 0;
    if (last?.id === position.id && last.frame === position.frame) return;
    if (last?.at === at) positions.pop();
    positions.push(Object.freeze({...position, at}));
  });
  if (!positions.length) { close(); throw new Error("No accepted opening frame"); }
  return { stop(): ProgramTake {
    if (stopped) throw new Error("Recording stopped");
    stopped = true;
    close();
    const totalFrames = Math.max(clock(), positions.at(-1)!.at + 1);
    return Object.freeze({ fps, totalFrames, positions: Object.freeze(positions) });
  }};
}

/** Send accepted positions to a separate host. Coalesce slow sinks to the latest position. */
export function mirrorPositions(session: ProgramSession, player: ProgramPlayer, show: (p: ProgramPosition) => Promise<void>) {
  let pending: ProgramPosition | undefined;
  let active = false, disposed = false;
  let error: unknown;
  let work = Promise.resolve();
  const close = observe(session, player, p => {
    pending = p;
    if (active || disposed) return;
    active = true;
    work = Promise.resolve().then(async () => {
      try {
        while (pending && !disposed) {
          const next = pending;
          pending = undefined;
          await show(next);
        }
      } catch (cause) { error = cause; disposed = true; close(); }
      finally { active = false; }
    });
  });
  return {
    async flush() { await work; if (error !== undefined) throw error; },
    dispose() { disposed = true; close(); },
  };
}

import type { AudioClip, AudioTimeline, CanvasSize, CompositionEntryData, RenderContext, SequenceProgram } from "@superimg/types";
import { time } from "@superimg/core/composition";

/** Map contiguous stretches of accepted source frames onto the performance clock.
 * A held position plays one source frame of sound, then falls silent until movement resumes.
 */
function replayAudio(source: AudioTimeline | undefined, take: ProgramTake, starts: Map<string, number>, narration: readonly AudioClip[]) {
  const clips: AudioClip[] = [];
  const runs: {start:number; at:number; length:number}[] = [];
  for (const position of take.positions) {
    const start = starts.get(position.id)! + position.frame;
    const last = runs.at(-1);
    if (last && last.start + last.length === start && last.at + last.length === position.at) last.length++;
    else runs.push({start, at:position.at, length:1});
  }
  for (const clip of source?.clips ?? []) {
    if (typeof clip.at !== "number" || typeof clip.duration !== "number" ||
        clip.loop || clip.fadeIn || clip.fadeOut || clip.transcript || clip.syncAt !== undefined) {
      throw new Error("Position replay requires finite, unfaded source audio without transcript or sync cues");
    }
    const trim = clip.trim?.in ?? 0;
    const offset = typeof trim === "number" ? trim : parseFloat(trim) / (trim.endsWith("f") ? take.fps : trim.endsWith("ms") ? 1000 : 1);
    for (const run of runs) {
      const start = Math.max(clip.at,run.start/take.fps);
      const end = Math.min(clip.at+clip.duration,(run.start+run.length)/take.fps);
      if (end-start <= 1e-9) continue;
      clips.push({...clip,id:clip.id+"@"+run.at,at:run.at/take.fps+(start-run.start/take.fps),
        duration:end-start, trim:{...clip.trim,in:offset+(start-clip.at)}});
    }
  }
  for (const clip of narration) {
    if (clip.atScene !== undefined) throw new Error("Narration requires output-clock timing");
    clips.push({...clip});
  }
  return clips.length ? {...source, clips} : undefined;
}

/** Render accepted positions against immutable, same-rate, hard-cut video sources. */
export function replayPositions(program: SequenceProgram, input: ProgramTake, size: CanvasSize, options: { narration?: readonly AudioClip[] } = {}) {
  if (!Number.isSafeInteger(input.totalFrames) || input.totalFrames <= 0 || input.positions[0]?.at !== 0) {
    throw new RangeError("Invalid take duration or opening position");
  }
  for (const part of program.parts) {
    if ("op" in part.content || part.content.kind === "interactive" || part.enter || part.exit ||
        !part.content.animated || part.content.config?.fps !== input.fps) {
      throw new Error("Position replay requires direct same-rate video parts without transitions");
    }
  }
  const source = time(program, {size, fps: input.fps});

  const leaves = new Map(source.composition!.schedule.leaves.map(leaf => [leaf.path, leaf]));
  const take = {...input, positions: input.positions.map(p => ({...p}))};
  let previous = -1;
  for (const {id,at,frame} of take.positions) {
    const leaf = leaves.get(id);
    if (!leaf || !Number.isSafeInteger(at) || at <= previous || at >= take.totalFrames ||
        !Number.isSafeInteger(frame) || frame < 0 || frame >= leaf.totalFrames) {
      throw new RangeError("Invalid position for source " + id);
    }
    previous = at;
  }
  const {composition: _originalSchedule, ...definition} = source;
  const {audio: originalAudio, ...config} = source.config ?? {};
  if (originalAudio && !("clips" in originalAudio)) throw new Error("Expected lifted audio timeline");
  const audio = replayAudio(originalAudio, take, new Map([...leaves].map(([id, leaf]) => [id, leaf.startFrame])), options.narration ?? []);
  return {
    ...definition,
    config: {...config, ...(audio ? {audio} : {}), duration: take.totalFrames / take.fps},
    render(ctx: RenderContext<CompositionEntryData>) {
      const {id,frame} = positionAt(take, ctx.timeline.frame);
      const globalFrame = leaves.get(id)!.startFrame + frame;
      return source.render({...ctx, globalFrame, globalTimeSeconds: globalFrame / take.fps});
    },
  };
}
