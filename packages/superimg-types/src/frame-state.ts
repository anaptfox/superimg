import { createFrameTime, frameAddress } from "./frame-time.js";
import type { FrameState, RenderContext } from "./types.js";

const STATEFUL_SOURCE = Symbol.for("superimg.stateful-source");

export function statefulRenderSource(render: object): string | undefined {
  return (render as unknown as Record<symbol, string | undefined>)[STATEFUL_SOURCE];
}

interface Snapshot<S> {
  frame: number;
  value: S;
}

/** One replay cache per authored definition and effective frame clock. */
export function createStateBinder<S>(state: FrameState<S>, checkpointEvery = 24) {
  if (!Number.isSafeInteger(checkpointEvery) || checkpointEvery < 1) {
    throw new RangeError("checkpointEvery must be a positive integer");
  }
  const { init, step } = state;
  // Preview can change clocks. Bound the number of cached clock variants.
  const caches = new Map<string, (frame: number) => S>();

  function bind<TData, TOutput>(
    render: (ctx: RenderContext<TData, S>) => TOutput,
  ): (ctx: RenderContext<TData>) => TOutput {
    const wrapped = (ctx: RenderContext<TData>) => {
      const { frame, fps, total, loop } = ctx.time;
      const key = `${fps}/${total}/${loop}`;
      let sample = caches.get(key);
      if (sample === undefined) {
        if (caches.size >= 4) caches.delete(caches.keys().next().value!);
        let latest: Snapshot<S> = { frame: 0, value: init() };
        const checkpoints = [latest.value];
        sample = (target) => {
          const boundary = Math.min(Math.floor(target / checkpointEvery), checkpoints.length - 1);
          const checkpointFrame = boundary * checkpointEvery;
          const start = latest.frame <= target && latest.frame > checkpointFrame
            ? latest
            : { frame: checkpointFrame, value: checkpoints[boundary]! };
          let value = start.value;
          for (let index = start.frame + 1; index <= target; index++) {
            value = step(value, createFrameTime(index, fps, total, loop));
            if (index === checkpoints.length * checkpointEvery) checkpoints.push(value);
          }
          if (target > latest.frame) latest = { frame: target, value };
          return value;
        };
        caches.set(key, sample);
      }
      const at = sample;
      // Preserve non-enumerable runtime context channels, including IR instrumentation.
      const descriptors = Object.getOwnPropertyDescriptors(ctx);
      const history = (offset: number) => {
        if (!Number.isSafeInteger(offset) || offset > 0) {
          throw new RangeError("history offset must be a non-positive integer");
        }
        return at(frameAddress(frame + offset, total, loop));
      };
      return render(Object.create(Object.getPrototypeOf(ctx), {
        ...descriptors,
        state: { value: at(frame), enumerable: true },
        history: { value: history, enumerable: true },
      }));
    };
    // Direct value hosts use authored render source to select lazy stdlib capabilities.
    const authoredSource = [render, init, step].map(fn => Function.prototype.toString.call(fn)).join("\n");
    Object.defineProperty(wrapped, STATEFUL_SOURCE, { value: authoredSource });
    Object.defineProperty(wrapped, "toString", { value: () => render.toString() });
    return wrapped;
  }
  return bind;
}
