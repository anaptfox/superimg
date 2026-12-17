import { type Frame } from "@foxworth/superimg";
import { defineInteractive, recordPath } from "@foxworth/superimg/interactive";

export type GameEvent = { readonly at: number; readonly action: string };

export interface Study {
  title: string;
  instruction: string;
  controls: readonly string[];
  demo: readonly GameEvent[];
  outcome(seconds: number, events: readonly GameEvent[]): string;
  draw(seconds: number, events: readonly GameEvent[]): ReturnType<typeof Frame>;
}

export const fps = 24;
export const duration = 8;
export const size = { width: 768, height: 432 };

export function makeGame(study: Study) {
  const interactive = defineInteractive<{ events: readonly GameEvent[] }>({
    size,
    sample: { events: [] },
    guide: { id: "round", steps: [{ id: "play", label: study.title, duration: "8s", scene: {} }] },
    render(ctx) {
      const t = ctx.timeline.frame / fps;
      return study.draw(t, ctx.data.events.filter(event => event.at <= t + 1e-7));
    },
  });
  const options = { fps, durationSeconds: duration };
  const path = study.demo.map((event, i) => ({
    atSeconds: event.at,
    data: { events: study.demo.slice(0, i + 1) },
  }));
  return {
    interactive,
    live: recordPath(interactive, [], options),
    short: recordPath(interactive, path, options),
  };
}
