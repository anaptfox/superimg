//! Optional Zero-JS Native Timeline compiler (`timeline.sidl.json`).
//!
//! Compiles structurally invariant animated DisplayList sequences (plus optional
//! declarative state machines) into compact keyframe channels that native Swift
//! evaluates with 0 MB JSContext overhead and sub-0.5 ms p95 latency.

import type { DisplayListFrame, DisplayMatrix, DisplayOp } from "@superimg/stdlib/tree";

export const NATIVE_TIMELINE_KIND = "@foxworth/superimg/native-timeline" as const;
export const NATIVE_TIMELINE_SCHEMA_VERSION = 1 as const;

export type NativeTimelineEasing = "linear" | "easeIn" | "easeOut" | "easeInOut" | "step";

export type NativeTimelineProperty =
  | "x"
  | "y"
  | "width"
  | "height"
  | "opacity"
  | "radius"
  | "feather"
  | "trimStart"
  | "trimEnd"
  | "trimOffset"
  | "fillColor"
  | "strokeColor"
  | "m_a"
  | "m_b"
  | "m_c"
  | "m_d"
  | "m_e"
  | "m_f";

export interface NativeTimelineKeyframe {
  time: number;
  value: number | string;
  easing?: NativeTimelineEasing;
}

export interface NativeTimelineChannel {
  opId: string;
  property: NativeTimelineProperty;
  keyframes: NativeTimelineKeyframe[];
}

export interface NativeTimelineStateOverride {
  opId: string;
  x?: number;
  y?: number;
  opacity?: number;
  fillColor?: string;
}

export interface NativeTimelineState {
  name: string;
  overrides: NativeTimelineStateOverride[];
}

export interface NativeTimelineTransition {
  from: string;
  to: string;
  trigger: string;
  duration: number;
  easing?: NativeTimelineEasing;
}

export interface NativeCompiledTimeline {
  kind: typeof NATIVE_TIMELINE_KIND;
  schemaVersion: typeof NATIVE_TIMELINE_SCHEMA_VERSION;
  width: number;
  height: number;
  fps: number;
  duration: number;
  baseFrame: DisplayListFrame;
  channels: NativeTimelineChannel[];
  initialState?: string;
  states?: NativeTimelineState[];
  transitions?: NativeTimelineTransition[];
}

export interface NativeTimelineSample {
  time: number;
  frame: DisplayListFrame;
}

export type CompileNativeTimelineResult =
  | { ok: true; timeline: NativeCompiledTimeline }
  | { ok: false; reason: string };

const EPSILON = 1e-4;

function readProp(op: DisplayOp, prop: NativeTimelineProperty): number | string | undefined {
  switch (prop) {
    case "x": return op.bounds.x;
    case "y": return op.bounds.y;
    case "width": return op.bounds.width;
    case "height": return op.bounds.height;
    case "opacity": return op.opacity;
    case "radius": return "radius" in op ? op.radius : undefined;
    case "feather": return op.feather;
    case "trimStart": return op.kind === "path" ? op.trimStart : undefined;
    case "trimEnd": return op.kind === "path" ? op.trimEnd : undefined;
    case "trimOffset": return op.kind === "path" ? op.trimOffset : undefined;
    case "fillColor":
      return "fill" in op && op.fill && op.fill.kind === "solid" ? op.fill.color : undefined;
    case "strokeColor":
      return "stroke" in op && op.stroke ? op.stroke.color : undefined;
    case "m_a": return op.matrix?.a ?? 1;
    case "m_b": return op.matrix?.b ?? 0;
    case "m_c": return op.matrix?.c ?? 0;
    case "m_d": return op.matrix?.d ?? 1;
    case "m_e": return op.matrix?.e ?? 0;
    case "m_f": return op.matrix?.f ?? 0;
  }
}

const ALL_PROPS: readonly NativeTimelineProperty[] = [
  "x", "y", "width", "height", "opacity", "radius", "feather",
  "trimStart", "trimEnd", "trimOffset", "fillColor", "strokeColor",
  "m_a", "m_b", "m_c", "m_d", "m_e", "m_f",
];

function sameValue(a: number | string | undefined, b: number | string | undefined): boolean {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= EPSILON;
  return a === b;
}

function compressKeyframes(keyframes: NativeTimelineKeyframe[]): NativeTimelineKeyframe[] {
  if (keyframes.length <= 2) return keyframes;
  const out: NativeTimelineKeyframe[] = [keyframes[0]!];
  for (let i = 1; i < keyframes.length - 1; i++) {
    const prev = out[out.length - 1]!;
    const curr = keyframes[i]!;
    const next = keyframes[i + 1]!;
    if (typeof prev.value === "number" && typeof curr.value === "number" && typeof next.value === "number") {
      const dt = next.time - prev.time;
      if (dt > 1e-9) {
        const t = (curr.time - prev.time) / dt;
        const expected = prev.value + (next.value - prev.value) * t;
        if (Math.abs(curr.value - expected) <= EPSILON) {
          continue; // Redundant collinear sample
        }
      }
    } else if (prev.value === curr.value && curr.value === next.value) {
      continue;
    }
    out.push(curr);
  }
  out.push(keyframes[keyframes.length - 1]!);
  return out;
}

/**
 * Compile a sequence of sampled DisplayList frames into a Zero-JS `NativeCompiledTimeline`.
 * Returns `{ ok: false, reason }` if the scene mutates op topology or text content dynamically.
 */
export function compileNativeTimeline(
  samples: readonly NativeTimelineSample[],
  options: {
    fps: number;
    duration: number;
    initialState?: string;
    states?: NativeTimelineState[];
    transitions?: NativeTimelineTransition[];
  },
): CompileNativeTimelineResult {
  if (samples.length === 0) {
    return { ok: false, reason: "EMPTY_SAMPLES" };
  }
  const sorted = [...samples].sort((a, b) => a.time - b.time);
  const baseFrame = sorted[0]!.frame;
  const baseIds = baseFrame.ops.map((o) => `${o.kind}:${o.id}`);

  for (let s = 1; s < sorted.length; s++) {
    const f = sorted[s]!.frame;
    if (f.ops.length !== baseFrame.ops.length) {
      return { ok: false, reason: "DYNAMIC_TOPOLOGY_COUNT" };
    }
    for (let i = 0; i < f.ops.length; i++) {
      const op = f.ops[i]!;
      if (`${op.kind}:${op.id}` !== baseIds[i]) {
        return { ok: false, reason: `DYNAMIC_TOPOLOGY_OP:${op.id}` };
      }
      const baseOp = baseFrame.ops[i]!;
      if (op.kind === "text" && baseOp.kind === "text") {
        const aText = baseOp.lines.map((l) => l.text).join("\n");
        const bText = op.lines.map((l) => l.text).join("\n");
        if (aText !== bText) {
          return { ok: false, reason: `DYNAMIC_TEXT:${op.id}` };
        }
      }
      if (op.kind === "path" && baseOp.kind === "path" && op.d !== baseOp.d) {
        return { ok: false, reason: `DYNAMIC_PATH_MORPH:${op.id}` };
      }
    }
  }

  const channels: NativeTimelineChannel[] = [];
  for (let opIdx = 0; opIdx < baseFrame.ops.length; opIdx++) {
    const baseOp = baseFrame.ops[opIdx]!;
    for (const prop of ALL_PROPS) {
      const firstVal = readProp(baseOp, prop);
      if (firstVal === undefined) continue;
      let changed = false;
      const raw: NativeTimelineKeyframe[] = [];
      for (const sample of sorted) {
        const v = readProp(sample.frame.ops[opIdx]!, prop);
        if (v === undefined) {
          changed = false;
          break;
        }
        if (!sameValue(v, firstVal)) changed = true;
        raw.push({
          time: Math.round(sample.time * 10000) / 10000,
          value: typeof v === "number" ? Math.round(v * 10000) / 10000 : v,
          easing: "linear",
        });
      }
      if (changed && raw.length >= 2) {
        channels.push({
          opId: baseOp.id,
          property: prop,
          keyframes: compressKeyframes(raw),
        });
      }
    }
  }

  return {
    ok: true,
    timeline: {
      kind: NATIVE_TIMELINE_KIND,
      schemaVersion: NATIVE_TIMELINE_SCHEMA_VERSION,
      width: baseFrame.width,
      height: baseFrame.height,
      fps: options.fps,
      duration: options.duration,
      baseFrame,
      channels,
      ...(options.initialState ? { initialState: options.initialState } : {}),
      ...(options.states ? { states: options.states } : {}),
      ...(options.transitions ? { transitions: options.transitions } : {}),
    },
  };
}

function applyEasing(t: number, easing: NativeTimelineEasing | undefined): number {
  const c = Math.max(0, Math.min(1, t));
  switch (easing) {
    case "easeIn": return c * c;
    case "easeOut": return 1 - (1 - c) * (1 - c);
    case "easeInOut": return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
    case "step": return c >= 1 ? 1 : 0;
    default: return c;
  }
}

function parseHexRgba(hex: string): [number, number, number, number] | null {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
      255,
    ];
  }
  if (clean.length === 8) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
      parseInt(clean.slice(6, 8), 16),
    ];
  }
  return null;
}

function lerpColor(a: string, b: string, t: number): string {
  const pa = parseHexRgba(a);
  const pb = parseHexRgba(b);
  if (!pa || !pb) return t < 0.5 ? a : b;
  const ch = (i: number) => Math.round(pa[i]! + (pb[i]! - pa[i]!) * t).toString(16).padStart(2, "0");
  const alpha = Math.round(pa[3] + (pb[3] - pa[3]) * t);
  return alpha >= 255 ? `#${ch(0)}${ch(1)}${ch(2)}` : `#${ch(0)}${ch(1)}${ch(2)}${alpha.toString(16).padStart(2, "0")}`;
}

function evalChannel(ch: NativeTimelineChannel, time: number): number | string {
  const kfs = ch.keyframes;
  if (kfs.length === 0) return 0;
  if (time <= kfs[0]!.time) return kfs[0]!.value;
  if (time >= kfs[kfs.length - 1]!.time) return kfs[kfs.length - 1]!.value;
  for (let i = 0; i < kfs.length - 1; i++) {
    const k0 = kfs[i]!;
    const k1 = kfs[i + 1]!;
    if (time >= k0.time && time <= k1.time) {
      const dt = k1.time - k0.time;
      const rawT = dt > 1e-9 ? (time - k0.time) / dt : 1;
      const t = applyEasing(rawT, k0.easing);
      if (typeof k0.value === "number" && typeof k1.value === "number") {
        return k0.value + (k1.value - k0.value) * t;
      }
      if (typeof k0.value === "string" && typeof k1.value === "string") {
        return lerpColor(k0.value, k1.value, t);
      }
      return t < 0.5 ? k0.value : k1.value;
    }
  }
  return kfs[kfs.length - 1]!.value;
}

/**
 * Evaluate a compiled Zero-JS `NativeCompiledTimeline` at `timeSeconds` in pure TypeScript
 * (exact mirror of `SuperImgZeroJsTimelinePlayer.sample(at:)` in Swift).
 */
export function evaluateNativeTimeline(timeline: NativeCompiledTimeline, timeSeconds: number): DisplayListFrame {
  const byOp = new Map<string, Partial<Record<NativeTimelineProperty, number | string>>>();
  for (const ch of timeline.channels) {
    let bag = byOp.get(ch.opId);
    if (!bag) {
      bag = {};
      byOp.set(ch.opId, bag);
    }
    bag[ch.property] = evalChannel(ch, timeSeconds);
  }

  const ops: DisplayOp[] = timeline.baseFrame.ops.map((op) => {
    const patch = byOp.get(op.id);
    if (!patch) return op;
    const nextBounds = {
      x: typeof patch.x === "number" ? patch.x : op.bounds.x,
      y: typeof patch.y === "number" ? patch.y : op.bounds.y,
      width: typeof patch.width === "number" ? patch.width : op.bounds.width,
      height: typeof patch.height === "number" ? patch.height : op.bounds.height,
    };
    const hasMatrixPatch =
      patch.m_a !== undefined || patch.m_b !== undefined || patch.m_c !== undefined ||
      patch.m_d !== undefined || patch.m_e !== undefined || patch.m_f !== undefined;
    let nextMatrix: DisplayMatrix | undefined = op.matrix;
    if (hasMatrixPatch) {
      nextMatrix = {
        a: typeof patch.m_a === "number" ? patch.m_a : (op.matrix?.a ?? 1),
        b: typeof patch.m_b === "number" ? patch.m_b : (op.matrix?.b ?? 0),
        c: typeof patch.m_c === "number" ? patch.m_c : (op.matrix?.c ?? 0),
        d: typeof patch.m_d === "number" ? patch.m_d : (op.matrix?.d ?? 1),
        e: typeof patch.m_e === "number" ? patch.m_e : (op.matrix?.e ?? 0),
        f: typeof patch.m_f === "number" ? patch.m_f : (op.matrix?.f ?? 0),
      };
    }
    const baseUpdated: DisplayOp = {
      ...op,
      bounds: nextBounds,
      opacity: typeof patch.opacity === "number" ? patch.opacity : op.opacity,
      ...(nextMatrix ? { matrix: nextMatrix } : {}),
      ...(typeof patch.feather === "number" ? { feather: patch.feather } : {}),
    };
    if (baseUpdated.kind === "rect" || baseUpdated.kind === "ellipse" || baseUpdated.kind === "path") {
      if (typeof patch.fillColor === "string" && baseUpdated.fill?.kind === "solid") {
        baseUpdated.fill = { kind: "solid", color: patch.fillColor };
      }
      if (typeof patch.strokeColor === "string" && baseUpdated.stroke) {
        baseUpdated.stroke = { ...baseUpdated.stroke, color: patch.strokeColor };
      }
    }
    if (baseUpdated.kind === "rect" && typeof patch.radius === "number") {
      baseUpdated.radius = patch.radius;
    }
    if (baseUpdated.kind === "path") {
      if (typeof patch.trimStart === "number") baseUpdated.trimStart = patch.trimStart;
      if (typeof patch.trimEnd === "number") baseUpdated.trimEnd = patch.trimEnd;
      if (typeof patch.trimOffset === "number") baseUpdated.trimOffset = patch.trimOffset;
    }
    return baseUpdated;
  });

  return {
    ...timeline.baseFrame,
    ops,
  };
}
