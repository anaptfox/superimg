import { describe, expect, it } from "vitest";
import { createPreparedRenderContext } from "@superimg/core";
import { defineInputs, input } from "@superimg/types";
import { Fill, Frame, Text } from "@superimg/stdlib/tree";
import { lower } from "@superimg/stdlib/tree/lower";
import {
  defineInteractive,
  defineStateMachine,
  keyframesFromEvents,
  recordPath,
  type MappedEventKeyframe,
} from "./index.js";

interface SyntheticCanonEvent {
  readonly tsMs: number;
  readonly type: "telemetry.tick" | "utterance.start" | "utterance.end" | "mood.shift" | "debug.noop";
  readonly text?: string;
  readonly mood?: string;
}

describe("keyframesFromEvents & Canon replay", () => {
  it("filters null/undefined events, passes original indices, and strips undefined fields", () => {
    const events: SyntheticCanonEvent[] = [
      { tsMs: 500, type: "telemetry.tick" },
      { tsMs: 1200, type: "utterance.start", text: "Hello" },
      { tsMs: 1500, type: "debug.noop" },
      { tsMs: -0, type: "mood.shift", mood: "curious" },
    ];
    const seenIndices: number[] = [];

    const keyframes = keyframesFromEvents<
      SyntheticCanonEvent,
      { caption: string; mood: string }
    >(events, (event, index): MappedEventKeyframe<{ caption: string; mood: string }> | null | undefined => {
      seenIndices.push(index);
      if (event.type === "telemetry.tick") return null;
      if (event.type === "debug.noop") return undefined;
      if (event.type === "utterance.start") {
        return {
          atSeconds: event.tsMs / 1000,
          trigger: "speak",
          data: { caption: event.text },
          step: undefined,
        };
      }
      return {
        atSeconds: event.tsMs / 1000,
        trigger: "wake",
        data: { mood: event.mood },
      };
    });

    expect(seenIndices).toEqual([0, 1, 2, 3]);
    expect(keyframes).toEqual([
      { atSeconds: 0, trigger: "wake", data: { mood: "curious" } },
      { atSeconds: 1.2, trigger: "speak", data: { caption: "Hello" } },
    ]);
    expect("step" in keyframes[1]!).toBe(false);
  });

  it("stably sorts ascending by atSeconds and preserves input order for ties", () => {
    const trace = [
      { ts: 2.0, id: "late" },
      { ts: 1.0, id: "tie-first" },
      { ts: 0.25, id: "early" },
      { ts: 1.0, id: "tie-second" },
      { ts: 1.0, id: "tie-third" },
    ];

    const keyframes = keyframesFromEvents(trace, (ev) => ({
      atSeconds: ev.ts,
      trigger: ev.id,
    }));

    expect(keyframes.map((kf) => [kf.atSeconds, kf.trigger])).toEqual([
      [0.25, "early"],
      [1.0, "tie-first"],
      [1.0, "tie-second"],
      [1.0, "tie-third"],
      [2.0, "late"],
    ]);
  });

  it.each([
    ["negative", -0.25],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
  ])("throws RangeError with offending event index on %s atSeconds", (_label, badSeconds) => {
    const events = [
      { ts: 0.5, skip: false },
      { ts: 1.0, skip: true },
      { ts: badSeconds, skip: false },
    ];

    expect(() =>
      keyframesFromEvents(events, (ev) => (ev.skip ? null : { atSeconds: ev.ts })),
    ).toThrowError(RangeError);

    expect(() =>
      keyframesFromEvents(events, (ev) => (ev.skip ? null : { atSeconds: ev.ts })),
    ).toThrow(/event\[2\]\.atSeconds/);
  });

  it("replays a guideless defineInteractive + stateMachine rig from a synthetic Canon trace via recordPath()", () => {
    type RigData = {
      caption?: string;
      scale?: number;
      pose?: string;
    };

    const machine = defineStateMachine({
      id: "companion",
      initial: "idle",
      states: {
        idle: { scale: 1.0, pose: "idle" },
        speaking: { scale: 1.5, pose: "speaking" },
        resting: { scale: 0.8, pose: "resting" },
      },
      transitions: [
        { from: "idle", to: "speaking", trigger: "speak", duration: 0.4, easing: "linear" },
        { from: "speaking", to: "resting", trigger: "rest", duration: 0.4, easing: "linear" },
      ],
    });

    const rig = defineInteractive<RigData>({
      size: { width: 480, height: 270 },
      stateMachine: machine,
      render(ctx) {
        const d = ctx.director({ intro: "20%", hold: "80%" });
        const pulse = d.tween(0, 10, { during: "intro", easing: "linear" });
        const scale = typeof ctx.data.scale === "number" ? ctx.data.scale : 1;
        const pose = ctx.data.pose ?? "idle";
        const caption = ctx.data.caption ?? "(silent)";
        return Frame(
          { width: ctx.width, height: ctx.height },
          Fill({ color: "#111827" }),
          Text(
            { id: "status", entity: "companion-status" },
            `${pose}|${scale.toFixed(2)}|${caption}|p=${pulse.toFixed(1)}`,
          ),
        );
      },
    });

    const canonTrace: SyntheticCanonEvent[] = [
      { tsMs: 1800, type: "utterance.end" },
      { tsMs: 100, type: "telemetry.tick" },
      { tsMs: 600, type: "utterance.start", text: "Greetings, Fox" },
    ];

    const keyframes = keyframesFromEvents<SyntheticCanonEvent, RigData>(
      canonTrace,
      (event) => {
        switch (event.type) {
          case "utterance.start":
            return {
              atSeconds: event.tsMs / 1000,
              trigger: "speak",
              data: { caption: event.text },
            };
          case "utterance.end":
            return {
              atSeconds: event.tsMs / 1000,
              trigger: "rest",
              data: { caption: "Done" },
            };
          default:
            return null;
        }
      },
    );

    const film = recordPath(rig, keyframes, { fps: 30, durationSeconds: 3 });
    expect(film.config).toMatchObject({
      width: 480,
      height: 270,
      fps: 30,
      duration: "3s",
    });

    const renderAt = (timeSeconds: number) =>
      lower(
        film.render(
          createPreparedRenderContext<RigData>({
            width: 480,
            height: 270,
            fps: 30,
            timeSeconds,
            durationSeconds: 3,
          }),
        ),
      );

    // Before first Canon event (t=0.3s): initial state + default caption, director active
    const at03 = renderAt(0.3);
    expect(at03).toContain("idle|1.00|(silent)|p=5.0");

    // Mid-transition idle -> speaking at t=0.8s (0.2s / 0.4s linear = 50% -> scale 1.25)
    const at08 = renderAt(0.8);
    expect(at08).toContain("speaking|1.25|Greetings, Fox|p=10.0");

    // Settled speaking at t=1.2s
    const at12 = renderAt(1.2);
    expect(at12).toContain("speaking|1.50|Greetings, Fox|p=10.0");

    // Mid-transition speaking -> resting at t=2.0s (0.2s / 0.4s linear = 50% -> scale 1.15)
    const at20 = renderAt(2.0);
    expect(at20).toContain("resting|1.15|Done|p=10.0");

    // Settled resting at t=2.5s
    const at25 = renderAt(2.5);
    expect(at25).toContain("resting|0.80|Done|p=10.0");

    // Determinism check: scrubbing back to t=0.8s produces byte-identical output
    expect(renderAt(0.8)).toBe(at08);
  });

  it("carries defineInputs() defaults and default recordPath durationSeconds without guide or sample", () => {
    const inputs = defineInputs({
      label: input.string("Standby"),
      glow: input.number(0.25, { min: 0, max: 1 }),
    });

    const machine = defineStateMachine({
      id: "beacon",
      initial: "dim",
      states: {
        dim: { glow: 0.25 },
        bright: { glow: 1.0 },
      },
      transitions: [
        { from: "dim", to: "bright", trigger: "ignite", duration: 0.5, easing: "linear" },
      ],
    });

    const rig = defineInteractive<{ label: string; glow: number }>({
      size: { width: 320, height: 180 },
      inputs,
      stateMachine: machine,
      render(ctx) {
        return Frame(
          { width: ctx.width, height: ctx.height },
          Text({ id: "readout" }, `${ctx.data.label}:${ctx.data.glow.toFixed(2)}`),
        );
      },
    });

    const keyframes = keyframesFromEvents(
      [{ atMs: 1500, name: "ignite", label: "Active" }],
      (ev) => ({
        atSeconds: ev.atMs / 1000,
        trigger: ev.name,
        data: { label: ev.label },
      }),
    );

    // Omit durationSeconds -> defaults to max(guide=1s, lastAt + 1s = 2.5s)
    const film = recordPath(rig, keyframes, { fps: 30 });
    expect(film.config?.duration).toBe("2.5s");

    const before = lower(
      film.render(
        createPreparedRenderContext({
          width: 320,
          height: 180,
          fps: 30,
          timeSeconds: 0.5,
          durationSeconds: 2.5,
        }),
      ),
    );
    expect(before).toContain("Standby:0.25");

    const after = lower(
      film.render(
        createPreparedRenderContext({
          width: 320,
          height: 180,
          fps: 30,
          timeSeconds: 2.0,
          durationSeconds: 2.5,
        }),
      ),
    );
    expect(after).toContain("Active:1.00");
  });
});
