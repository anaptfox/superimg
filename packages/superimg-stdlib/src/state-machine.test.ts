import { describe, expect, expectTypeOf, it } from "vitest";
import { defineStateMachine, evaluateStateMachine, lintStateMachine } from "./state-machine.js";

describe("pure deterministic interruptible stateMachine()", () => {
  const petRig = defineStateMachine({
    id: "sunday-pet",
    initial: "idle",
    defaultInputs: { speed: 0 },
    states: {
      idle: { scale: 1.0, y: 0, tint: "#38bdf8", talking: false },
      walk: { scale: 1.05, y: -12, tint: "#22c55e", talking: false },
      puff: { scale: 1.4, y: -24, tint: "#f59e0b", talking: true },
    },
    transitions: [
      { from: "idle", to: "walk", when: (i) => Number(i.speed) > 0.2, duration: 0.4, easing: "linear" },
      { from: "walk", to: "idle", when: (i) => Number(i.speed) <= 0.2, duration: 0.4, easing: "linear" },
      { from: "*", to: "puff", trigger: "puff", duration: 0.4, easing: { duration: 0.4, bounce: 0.2 }, priority: 10 },
      { from: "puff", to: "idle", trigger: "calm", duration: 0.3, easing: "easeOutCubic" },
    ],
  });

  it("evaluates transitions deterministically and captures mid-flight poses on interruption", () => {
    const events = [
      { atSeconds: 0.5, inputs: { speed: 1.0 } }, // idle -> walk (0.5s..0.9s)
      { atSeconds: 0.7, trigger: "puff" }, // interrupt halfway (y = -6) -> puff (0.7s..1.1s)
    ];

    const before = evaluateStateMachine(petRig, events, 0.2);
    expect(before.state).toBe("idle");
    expect(before.values.y).toBe(0);
    expect(before.transitioning).toBe(false);

    // Mid-walk before interruption
    const midWalk = evaluateStateMachine(petRig, events, 0.6);
    expectTypeOf(midWalk.values.y).toEqualTypeOf<number>();
    expectTypeOf(petRig.evaluate(events, 0.6).values.tint).toEqualTypeOf<string>();
    // @ts-expect-error Interpolated values cannot be assumed to be endpoints
    const endpoint: 0 | -12 | -24 = midWalk.values.y;
    expect(midWalk.state).toBe("walk");
    expect(midWalk.previousState).toBe("idle");
    expect(midWalk.transitioning).toBe(true);
    expect(midWalk.values.y).toBeCloseTo(-3, 2);

    // Exactly at interruption instant (0.7s): starts smoothly from captured y=-6, not jumping back to 0!
    const atInterrupt = evaluateStateMachine(petRig, events, 0.7);
    expect(atInterrupt.state).toBe("puff");
    expect(atInterrupt.previousState).toBe("walk");
    expect(atInterrupt.values.y).toBeCloseTo(-6, 2);

    // Settled in puff
    const settled = evaluateStateMachine(petRig, events, 1.5);
    expect(settled.state).toBe("puff");
    expect(settled.transitioning).toBe(false);
    expect(settled.values.scale).toBeCloseTo(1.4, 3);
    expect(settled.values.y).toBeCloseTo(-24, 3);
    expect(settled.values.talking).toBe(true);
  });

  it("lints unreachable states, dead ends, and invalid targets", () => {
    const buggy = defineStateMachine({
      initial: "a",
      states: {
        a: { x: 0 },
        b: { x: 10 },
        orphan: { x: 20 },
      },
      transitions: [
        { from: "a", to: "b", trigger: "go" },
        { from: "a", to: "missing" as "b", trigger: "bad" },
      ],
    });
    const issues = lintStateMachine(buggy);
    expect(issues.some((i) => i.code === "STATE_INVALID_TARGET")).toBe(true);
    expect(issues.some((i) => i.code === "STATE_UNREACHABLE" && i.stateId === "orphan")).toBe(true);
    expect(issues.some((i) => i.code === "STATE_DEAD_END" && i.stateId === "b")).toBe(true);
  });
});
