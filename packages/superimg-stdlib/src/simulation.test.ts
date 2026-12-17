import { describe, expect, it, vi } from "vitest";
import { simulation, type SimulationEvent } from "./simulation.js";

interface ImpulseEvent extends SimulationEvent {
  readonly impulse: number;
}

interface ParticleState {
  x: number;
  v: number;
  tHistory: number[];
  eventCount: number;
}

function createParticleSim(options?: {
  fps?: number;
  substeps?: number;
  stride?: number;
  capacity?: number;
}) {
  return simulation<ParticleState, ImpulseEvent>({
    fps: options?.fps ?? 10,
    ...(options?.substeps !== undefined ? { substeps: options.substeps } : {}),
    ...(options?.stride !== undefined ? { stride: options.stride } : {}),
    ...(options?.capacity !== undefined ? { capacity: options.capacity } : {}),
    initial: () => ({ x: 0, v: 1, tHistory: [], eventCount: 0 }),
    advance(state, t, dt, events) {
      for (const e of events) {
        state.v += e.impulse;
        state.eventCount++;
      }
      state.x += state.v * dt;
      state.tHistory.push(t);
    },
  });
}

describe("simulation", () => {
  it("advances frame N through all substeps and delivers frame-N events on substep 0", () => {
    const sim = createParticleSim({ fps: 10, substeps: 2 });
    sim.record({ frame: 0, impulse: 3 });

    const s0 = sim.at(0);
    // dt = 1 / 20 = 0.05; v becomes 1 + 3 = 4 on substep 0; 2 substeps => x = 4 * 0.05 * 2 = 0.4
    expect(s0.v).toBe(4);
    expect(s0.x).toBeCloseTo(0.4, 12);
    expect(s0.eventCount).toBe(1);
    expect(s0.tHistory).toEqual([0, 0.05]);
    expect(sim.stats().steps).toBe(2);

    const s1 = sim.at(1);
    expect(s1.x).toBeCloseTo(0.8, 12);
    expect(s1.tHistory).toHaveLength(4);
    for (const [i, expectedT] of [0, 0.05, 0.1, 0.15].entries()) {
      expect(s1.tHistory[i]).toBeCloseTo(expectedT, 12);
    }
    expect(sim.stats().steps).toBe(4);
  });

  it("produces bit-identical results for random out-of-order seeking with TypedArray state", () => {
    interface WaveState {
      pos: Float32Array;
      vel: Float32Array;
    }
    interface Kick extends SimulationEvent {
      index: number;
      dv: number;
    }

    const makeWave = (stride: number, capacity: number) =>
      simulation<WaveState, Kick>({
        fps: 24,
        substeps: 2,
        stride,
        capacity,
        initial: () => ({
          pos: new Float32Array([0, 1, -1, 0.5]),
          vel: new Float32Array([1, -0.5, 0.25, 0]),
        }),
        advance(state, _t, dt, events) {
          for (const e of events) {
            state.vel[e.index]! += e.dv;
          }
          for (let i = 0; i < state.pos.length; i++) {
            state.vel[i] = state.vel[i]! * 0.99 - state.pos[i]! * 0.5 * dt;
            state.pos[i] = state.pos[i]! + state.vel[i]! * dt;
          }
        },
      });

    const events: Kick[] = [
      { frame: 5, index: 0, dv: 2.5 },
      { frame: 17, index: 2, dv: -1.75 },
      { frame: 41, index: 3, dv: 3.0 },
    ];

    const referenceSim = makeWave(12, 32);
    referenceSim.recordAll(events);
    const totalFrames = 60;
    const reference = Array.from({ length: totalFrames }, (_, f) =>
      referenceSim.at(f),
    );

    // Seek in deterministic pseudo-random order using cached checkpoints
    const seekOrder = [59, 0, 37, 12, 48, 5, 58, 23, 17, 41, 1, 30, 42, 11];
    const cachedBefore = referenceSim.stats().steps;
    for (const f of seekOrder) {
      expect(referenceSim.at(f)).toEqual(reference[f]);
    }
    const cachedSteps = referenceSim.stats().steps - cachedBefore;

    // Compare against cold sim with huge stride (no checkpoints)
    const coldSim = makeWave(500, 1);
    coldSim.recordAll(events);
    for (const f of seekOrder) {
      expect(coldSim.at(f)).toEqual(reference[f]);
    }
    expect(cachedSteps).toBeLessThan(coldSim.stats().steps);
  });

  it("invalidates cursor and bookmarks >= recorded event frame while preserving earlier frames", () => {
    const sim = createParticleSim({ fps: 10, stride: 5, capacity: 32 });
    const before10 = sim.at(10);
    const before20 = sim.at(20);
    // Checkpoints created at frames 4, 9, 14, 19 (since (cursor + 1) % 5 === 0)
    expect(sim.stats().checkpoints).toBe(4);

    // Record event at frame 12: bookmarks 14 and 19 should be evicted, 4 and 9 kept
    sim.record({ frame: 12, impulse: 5 });
    expect(sim.stats().checkpoints).toBe(2);

    // Frame 10 (before event) is unchanged
    expect(sim.at(10)).toEqual(before10);

    // Frame 20 (after event) reflects the impulse
    const after20 = sim.at(20);
    expect(after20.v).toBe(before20.v + 5);
    expect(after20.x).toBeGreaterThan(before20.x);
  });

  it("enforces checkpoint capacity via eviction while staying deterministic", () => {
    const sim = createParticleSim({ fps: 10, stride: 2, capacity: 3 });
    for (let f = 0; f < 20; f++) {
      sim.at(f);
      expect(sim.stats().checkpoints).toBeLessThanOrEqual(3);
    }
    expect(sim.stats().checkpoints).toBe(3);

    // Verify seeking back to an evicted early frame still yields the exact state
    const fresh = createParticleSim({ fps: 10, stride: 2, capacity: 32 });
    expect(sim.at(3)).toEqual(fresh.at(3));
    expect(sim.at(19)).toEqual(fresh.at(19));
  });

  it("isolates recorded events, tape snapshots, and returned state from external mutation", () => {
    const sim = createParticleSim({ fps: 10 });
    const event = { frame: 2, impulse: 4 };
    sim.record(event);
    // Mutate caller's event object
    (event as { impulse: number }).impulse = 999;

    const s2 = sim.at(2);
    expect(s2.v).toBe(5); // 1 + 4, not 1 + 999

    // Mutate returned state
    s2.v = -100;
    s2.tHistory.push(999);
    expect(sim.at(2).v).toBe(5);
    expect(sim.at(2).tHistory).toHaveLength(3);

    // Mutate returned tape
    const t = sim.tape();
    expect(t).toEqual([{ frame: 2, impulse: 4 }]);
    (t[0] as { impulse: number }).impulse = -50;
    expect(sim.tape()).toEqual([{ frame: 2, impulse: 4 }]);
  });

  it("sorts tape by frame while preserving insertion order for same-frame events", () => {
    const sim = createParticleSim({ fps: 10 });
    sim.recordAll([
      { frame: 5, impulse: 1 },
      { frame: 2, impulse: 10 },
      { frame: 2, impulse: 20 },
      { frame: 0, impulse: 3 },
    ]);

    expect(sim.tape()).toEqual([
      { frame: 0, impulse: 3 },
      { frame: 2, impulse: 10 },
      { frame: 2, impulse: 20 },
      { frame: 5, impulse: 1 },
    ]);

    expect(sim.at(2).v).toBe(1 + 3 + 10 + 20);
  });

  it("supports a custom clone function", () => {
    const cloneSpy = vi.fn((s: { count: number }) => ({ count: s.count }));
    const sim = simulation<{ count: number }>({
      fps: 10,
      stride: 2,
      initial: () => ({ count: 0 }),
      advance(state) {
        state.count += 1;
      },
      clone: cloneSpy,
    });

    expect(sim.at(3)).toEqual({ count: 4 });
    expect(cloneSpy).toHaveBeenCalled();
  });

  it("resets state, checkpoints, steps, and recorded events on reset()", () => {
    const sim = createParticleSim({ fps: 10, stride: 2 });
    sim.record({ frame: 1, impulse: 7 });
    expect(sim.at(5).v).toBe(8);
    expect(sim.stats().steps).toBe(6);
    expect(sim.stats().checkpoints).toBeGreaterThan(0);
    expect(sim.tape()).toHaveLength(1);

    sim.reset();

    expect(sim.stats()).toEqual({ steps: 0, checkpoints: 0 });
    expect(sim.tape()).toEqual([]);
    expect(sim.at(5).v).toBe(1);
    expect(sim.stats().steps).toBe(6);
  });

  it("validates spec parameters and frame numbers", () => {
    expect(() => createParticleSim({ fps: 0 })).toThrow(RangeError);
    expect(() => createParticleSim({ fps: 24.5 })).toThrow(RangeError);
    expect(() => createParticleSim({ substeps: 0 })).toThrow(RangeError);
    expect(() => createParticleSim({ stride: -1 })).toThrow(RangeError);
    expect(() => createParticleSim({ capacity: 0 })).toThrow(RangeError);

    const sim = createParticleSim({ fps: 10 });
    expect(() => sim.at(-1)).toThrow(RangeError);
    expect(() => sim.at(1.5)).toThrow(RangeError);
    expect(() => sim.at(Number.NaN)).toThrow(RangeError);
    expect(() => sim.record({ frame: -2, impulse: 1 })).toThrow(RangeError);
    expect(() => sim.record({ frame: 0.5, impulse: 1 })).toThrow(RangeError);
    expect(() =>
      sim.recordAll([
        { frame: 1, impulse: 1 },
        { frame: -1, impulse: 2 },
      ]),
    ).toThrow(RangeError);
    // Atomic validation in recordAll: invalid batch does not partially record
    expect(sim.tape()).toEqual([]);
  });
});
