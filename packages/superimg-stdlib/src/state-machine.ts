//! Pure, deterministic, interruptible state machines (`defineStateMachine` /
//! `evaluateStateMachine` / `lintStateMachine`).
//!
//! Runs identically across Web, Swift/JSC, Kotlin/QuickJS, Edge, `recordPath()`,
//! and `verify()` with zero mutable hidden state.

import * as easings from "./easing.js";
import { interpolateColor } from "./interpolate.js";
import { spring } from "./spring.js";

export type StateValueMap = Readonly<Record<string, number | string | boolean>>;

export interface StateSpringEasing {
  readonly duration?: number;
  readonly bounce?: number;
}

export interface StateTransitionRule<
  TStateId extends string = string,
  TInputs extends Readonly<Record<string, unknown>> = Readonly<Record<string, unknown>>,
> {
  /** Source state id or `"*"` to match from any state. */
  readonly from: TStateId | "*";
  readonly to: TStateId;
  /** Optional trigger name required to fire at the event timestamp. */
  readonly trigger?: string;
  /** Optional pure predicate evaluated against current inputs. */
  readonly when?: (inputs: TInputs) => boolean;
  /** Transition duration in seconds (default `0.35`). */
  readonly duration?: number;
  /** Easing name (e.g. `"easeOutCubic"`) or Apple spring `{ duration, bounce }`. */
  readonly easing?: string | StateSpringEasing;
  /** Whether a subsequent matching transition may interrupt this transition mid-flight (default `true`). */
  readonly interruptible?: boolean;
  /** Higher priority wins when multiple transitions match simultaneously (default `0`). */
  readonly priority?: number;
}

export interface StateMachineDefinition<
  TStates extends Readonly<Record<string, StateValueMap>> = Readonly<Record<string, StateValueMap>>,
  TInputs extends Readonly<Record<string, unknown>> = Readonly<Record<string, unknown>>,
> {
  readonly kind: "@foxworth/superimg/state-machine";
  readonly id?: string;
  readonly initial: keyof TStates & string;
  readonly states: TStates;
  readonly transitions: readonly StateTransitionRule<keyof TStates & string, TInputs>[];
  readonly defaultInputs?: TInputs;
  /** Evaluate this machine purely at `atSeconds` given a chronological event log. */
  evaluate(
    events: readonly StateMachineEvent<TInputs>[],
    atSeconds: number,
    initialInputs?: Partial<TInputs>,
  ): StateMachineEvaluation<keyof TStates & string, TStates[keyof TStates & string]>;
}

export interface StateMachineInput<
  TStates extends Readonly<Record<string, StateValueMap>>,
  TInputs extends Readonly<Record<string, unknown>> = Readonly<Record<string, unknown>>,
> {
  readonly id?: string;
  readonly initial: keyof TStates & string;
  readonly states: TStates;
  readonly transitions: readonly StateTransitionRule<keyof TStates & string, TInputs>[];
  readonly defaultInputs?: TInputs;
}

export interface StateMachineEvent<
  TInputs extends Readonly<Record<string, unknown>> = Readonly<Record<string, unknown>>,
> {
  readonly atSeconds: number;
  readonly trigger?: string;
  readonly inputs?: Partial<TInputs>;
}

// Interpolated numbers and colors may be values absent from any declared
// pose. Preserve the field names without promising the endpoint literals.
type BlendedValue<T> = T extends number ? number : T extends string ? string : T;
type BlendedPose<T extends StateValueMap> = { readonly [K in keyof T]: BlendedValue<T[K]> };

export interface StateMachineEvaluation<
  TStateId extends string = string,
  TValues extends StateValueMap = StateValueMap,
> {
  readonly state: TStateId;
  readonly previousState: TStateId | null;
  readonly transitioning: boolean;
  readonly progress: number;
  readonly weights: Readonly<Record<string, number>>;
  readonly values: BlendedPose<TValues>;
  readonly inputs: Readonly<Record<string, unknown>>;
}

export interface StateMachineLintIssue {
  readonly severity: "info" | "warning" | "error";
  readonly code: "STATE_INVALID_TARGET" | "STATE_UNREACHABLE" | "STATE_DEAD_END";
  readonly message: string;
  readonly stateId?: string;
}

function isHexColor(value: string): boolean {
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu.test(value.trim());
}

function sampleTransitionProgress(
  elapsed: number,
  duration: number,
  easing: string | StateSpringEasing | undefined,
): number {
  if (duration <= 0) return 1;
  const raw = Math.max(0, Math.min(1, elapsed / duration));
  if (raw >= 1) return 1;
  if (raw <= 0) return 0;
  if (easing && typeof easing === "object") {
    return spring.at(elapsed, {
      duration: easing.duration ?? duration,
      bounce: easing.bounce ?? 0.2,
    });
  }
  const name = typeof easing === "string" ? easing : "easeOutCubic";
  const candidate = (easings as Record<string, unknown>)[name];
  const fn = typeof candidate === "function" ? (candidate as (t: number) => number) : easings.easeOutCubic;
  return fn(raw);
}

function blendStateValues<T extends StateValueMap>(from: T, to: T, t: number): T {
  const keys = new Set([...Object.keys(from), ...Object.keys(to)]);
  const out: Record<string, number | string | boolean> = {};
  for (const key of keys) {
    const a = from[key];
    const b = to[key];
    if (typeof a === "number" && typeof b === "number") {
      out[key] = a + (b - a) * t;
    } else if (typeof a === "string" && typeof b === "string" && isHexColor(a) && isHexColor(b)) {
      out[key] = interpolateColor(Math.max(0, Math.min(1, t)), [0, 1], [a, b]);
    } else {
      out[key] = t >= 0.5 - 1e-9 ? (b !== undefined ? b : a!) : (a !== undefined ? a : b!);
    }
  }
  return out as T;
}

/**
 * Pure deterministic evaluation of a `StateMachineDefinition` at `atSeconds`
 * given a sequence of timestamped input patches and triggers. Mid-flight
 * interruptions capture the exact blended pose at the event timestamp so
 * transitions stay smooth without hidden mutable runtime state.
 */
export function evaluateStateMachine<
  TStates extends Readonly<Record<string, StateValueMap>>,
  TInputs extends Readonly<Record<string, unknown>> = Readonly<Record<string, unknown>>,
>(
  machine: StateMachineDefinition<TStates, TInputs>,
  events: readonly StateMachineEvent<TInputs>[],
  atSeconds: number,
  initialInputs?: Partial<TInputs>,
): StateMachineEvaluation<keyof TStates & string, TStates[keyof TStates & string]> {
  type StateId = keyof TStates & string;
  type Values = TStates[StateId];

  const t = Number.isFinite(atSeconds) ? Math.max(0, atSeconds) : 0;
  let currentInputs: Record<string, unknown> = {
    ...(machine.defaultInputs ?? {}),
    ...(initialInputs ?? {}),
  };

  let activeState: StateId = machine.initial;
  let previousState: StateId | null = null;
  let fromValues: Values = { ...machine.states[machine.initial]! } as Values;
  let toValues: Values = { ...machine.states[machine.initial]! } as Values;
  let transitionStart = 0;
  let transitionDuration = 0;
  let transitionEasing: string | StateSpringEasing | undefined;
  let transitionInterruptible = true;

  const sortedEvents = [...events]
    .filter((ev) => Number.isFinite(ev.atSeconds) && ev.atSeconds <= t + 1e-9)
    .sort((a, b) => a.atSeconds - b.atSeconds);

  const sampleAt = (time: number): { values: Values; progress: number; transitioning: boolean } => {
    if (transitionDuration <= 0 || time >= transitionStart + transitionDuration) {
      return { values: toValues, progress: 1, transitioning: false };
    }
    const elapsed = Math.max(0, time - transitionStart);
    const p = sampleTransitionProgress(elapsed, transitionDuration, transitionEasing);
    return {
      values: blendStateValues(fromValues, toValues, p),
      progress: Math.max(0, Math.min(1, elapsed / transitionDuration)),
      transitioning: true,
    };
  };

  const tryFireTransition = (time: number, trigger?: string): void => {
    const snap = sampleAt(time);
    if (snap.transitioning && !transitionInterruptible) return;

    const candidates = machine.transitions
      .map((rule, index) => ({ rule, index }))
      .filter(({ rule }) => {
        if (rule.from !== "*" && rule.from !== activeState) return false;
        if (rule.to === activeState) return false;
        if (rule.trigger !== undefined && rule.trigger !== trigger) return false;
        if (rule.when && !rule.when(currentInputs as TInputs)) return false;
        // Require either an explicit trigger match or a `when` guard to fire automatically.
        if (rule.trigger === undefined && !rule.when) return false;
        return true;
      });

    if (candidates.length === 0) return;
    candidates.sort((a, b) => {
      const pDiff = (b.rule.priority ?? 0) - (a.rule.priority ?? 0);
      return pDiff !== 0 ? pDiff : a.index - b.index;
    });
    const winner = candidates[0]!.rule;
    const targetValues = machine.states[winner.to];
    if (!targetValues) return;

    previousState = activeState;
    activeState = winner.to;
    fromValues = { ...snap.values };
    toValues = { ...targetValues } as Values;
    transitionStart = time;
    transitionDuration = Math.max(0, winner.duration ?? 0.35);
    transitionEasing = winner.easing;
    transitionInterruptible = winner.interruptible ?? true;
  };

  // Evaluate initial condition-driven transitions at t=0.
  tryFireTransition(0, undefined);

  for (const ev of sortedEvents) {
    if (ev.inputs) {
      currentInputs = { ...currentInputs, ...ev.inputs };
    }
    tryFireTransition(Math.max(0, ev.atSeconds), ev.trigger);
  }

  const final = sampleAt(t);
  const weights: Record<string, number> = {};
  if (final.transitioning && previousState && previousState !== activeState) {
    weights[previousState] = Number((1 - final.progress).toFixed(4));
    weights[activeState] = Number(final.progress.toFixed(4));
  } else {
    weights[activeState] = 1;
  }

  return {
    state: activeState,
    previousState: final.transitioning ? previousState : null,
    transitioning: final.transitioning,
    progress: Number(final.progress.toFixed(4)),
    weights: Object.freeze(weights),
    values: Object.freeze(final.values) as BlendedPose<Values>,
    inputs: Object.freeze({ ...currentInputs }),
  };
}

/** Static reachability and integrity lints for any `StateMachineDefinition`. */
export function lintStateMachine(
  machine: Pick<StateMachineDefinition, "initial" | "states" | "transitions">,
): readonly StateMachineLintIssue[] {
  const stateIds = new Set(Object.keys(machine.states));
  const issues: StateMachineLintIssue[] = [];

  if (!stateIds.has(machine.initial)) {
    issues.push({
      severity: "error",
      code: "STATE_INVALID_TARGET",
      message: `Initial state "${machine.initial}" is not defined in machine.states.`,
      stateId: machine.initial,
    });
  }

  const outgoing = new Map<string, Set<string>>();
  for (const id of stateIds) outgoing.set(id, new Set());

  for (const rule of machine.transitions) {
    if (!stateIds.has(rule.to)) {
      issues.push({
        severity: "error",
        code: "STATE_INVALID_TARGET",
        message: `Transition targets unknown state "${rule.to}".`,
        stateId: rule.to,
      });
      continue;
    }
    if (rule.from === "*") {
      for (const id of stateIds) {
        if (id !== rule.to) outgoing.get(id)!.add(rule.to);
      }
    } else if (!stateIds.has(rule.from)) {
      issues.push({
        severity: "error",
        code: "STATE_INVALID_TARGET",
        message: `Transition originates from unknown state "${rule.from}".`,
        stateId: rule.from,
      });
    } else {
      outgoing.get(rule.from)!.add(rule.to);
    }
  }

  // BFS reachability from initial state
  const reachable = new Set<string>();
  const queue: string[] = stateIds.has(machine.initial) ? [machine.initial] : [];
  while (queue.length > 0) {
    const next = queue.shift()!;
    if (reachable.has(next)) continue;
    reachable.add(next);
    for (const target of outgoing.get(next) ?? []) {
      if (!reachable.has(target)) queue.push(target);
    }
  }

  for (const id of stateIds) {
    if (!reachable.has(id)) {
      issues.push({
        severity: "warning",
        code: "STATE_UNREACHABLE",
        message: `State "${id}" is unreachable from initial state "${machine.initial}".`,
        stateId: id,
      });
    } else if (stateIds.size > 1 && (outgoing.get(id)?.size ?? 0) === 0) {
      issues.push({
        severity: "info",
        code: "STATE_DEAD_END",
        message: `State "${id}" has no outgoing transitions (terminal sink).`,
        stateId: id,
      });
    }
  }

  return issues;
}

/** Define a validated, frozen, pure interruptible state machine. */
export function defineStateMachine<
  const TStates extends Readonly<Record<string, StateValueMap>>,
  TInputs extends Readonly<Record<string, unknown>> = Readonly<Record<string, unknown>>,
>(
  spec: StateMachineInput<TStates, TInputs>,
): StateMachineDefinition<TStates, TInputs> {
  if (!spec.states || !Object.prototype.hasOwnProperty.call(spec.states, spec.initial)) {
    throw new TypeError(`defineStateMachine: initial state "${String(spec.initial)}" does not exist in states.`);
  }
  const machine: StateMachineDefinition<TStates, TInputs> = Object.freeze({
    kind: "@foxworth/superimg/state-machine" as const,
    ...(spec.id !== undefined ? { id: spec.id } : {}),
    initial: spec.initial,
    states: Object.freeze({ ...spec.states }),
    transitions: Object.freeze([...spec.transitions]),
    ...(spec.defaultInputs !== undefined ? { defaultInputs: Object.freeze({ ...spec.defaultInputs }) } : {}),
    evaluate(events: readonly StateMachineEvent<TInputs>[], atSeconds: number, initialInputs?: Partial<TInputs>) {
      return evaluateStateMachine(machine, events, atSeconds, initialInputs);
    },
  });
  return machine;
}
