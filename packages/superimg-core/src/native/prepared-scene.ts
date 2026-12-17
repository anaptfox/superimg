// Node-only preparation. No authoring code or JS engine travels with the scene.
import { isDeepStrictEqual } from "node:util";
import { prepareTree } from "./prepared-tree.js";
import { clockTrack, prepareMotion, type MotionSource, type LayoutBinding } from "./prepared-motion.js";
import { prepareText } from "./prepared-text.js";
import { readFile } from "node:fs/promises";
import { parseFontMetrics, prepareFontMetrics, type PreparedFontMetrics } from "@superimg/stdlib/svg";
import { resolve, dirname } from "node:path";
import { encodeDisplayListBinary, type DisplayListFrame } from "@superimg/stdlib/tree";
import type { StateMachineDefinition } from "@superimg/stdlib/state-machine";
import { bundleTemplate } from "../bundler/bundler.js";
import { compileTemplate } from "../rendering/compiler.js";
import { computeTotalFrames } from "../shared/frame-clock.js";
import { createTimeline } from "../shared/create-timeline.js";
import { parseDuration } from "../shared/utils.js";
import { createNativeRuntime } from "./jsc-runtime.js";
import { discoverPreparedSignals } from "./prepared-signals.js";
import { evaluatePreparedExpression as evaluate } from "./prepared-expression.js";

type Expr = (number | string)[];
type Range = { min: number; max: number; default: number };
export interface PreparedSceneOptions {
  inputs?: Record<string, Range>;
  fonts?: { family: string; weight: number; style?: "normal" | "italic"; path: string }[];
  reflow?: boolean;
  /** Uniformly fit the authored canvas into a requested viewport. */
  fit?: "contain" | "cover";
  /** Maps data keys to plain Text element IDs. */
  text?: Record<string, string>;
  variants?: Record<string, Record<string, unknown>>;
}
type Binding = { offset: number } & MotionSource;
type Variant = {
  layoutBindings?: LayoutBinding[];
  layout?: ReturnType<typeof prepareText>;
  name: string;
  base: number[];
  bindings: Binding[];
};

function prepareMachine(sm?: StateMachineDefinition) {
  if (!sm) return;
  if (!Object.hasOwn(sm.states, sm.initial) || Object.keys(sm.states).some((k) => !k)) {
    throw new Error("Invalid prepared state name or initial state");
  }
  const fields = Object.keys(sm.states[sm.initial] ?? {}).filter((k) =>
    Object.values(sm.states).every((pose) => Number.isFinite(pose[k])),
  );
  const states = Object.fromEntries(
    Object.entries(sm.states).map(([name, pose]) => [
      name,
      Object.fromEntries(fields.map((k) => [k, Number(pose[k])])),
    ]),
  );
  const seen = new Set<string>();
  const transitions = sm.transitions.map((rule) => {
    const { from, to, trigger, duration = 0.35, easing = "easeOutCubic" } = rule;
    const key = JSON.stringify([from, trigger]);
    if (
      !trigger ||
      rule.when ||
      rule.interruptible === false ||
      seen.has(key) ||
      !Object.hasOwn(states, from) ||
      !Object.hasOwn(states, to) ||
      !Number.isFinite(duration) ||
      duration < 0 ||
      !["linear", "easeOutCubic"].includes(String(easing))
    ) {
      throw new Error("Unsupported prepared transition: " + key);
    }
    seen.add(key);
    return { from, to, trigger, duration, easing: String(easing) };
  });
  return { initial: sm.initial, states, transitions };
}

// Find a shortest trigger path to each state, then exercise each outgoing edge.
function traces(machine: ReturnType<typeof prepareMachine>) {
  if (!machine) return [[]];
  const paths = new Map<string, string[]>([[machine.initial, []]]);
  const result: string[][] = [[]];
  for (const [state, path] of paths) {
    for (const edge of machine.transitions.filter((t) => t.from === state)) {
      const next = [...path, edge.trigger];
      if (!paths.has(edge.to)) paths.set(edge.to, next);
      result.push(next);
    }
  }
  if (paths.size !== Object.keys(machine.states).length) throw new Error("Unreachable prepared state");
  return result;
}

type Observation = {
  flow: ReturnType<typeof prepareTree> | undefined;
  display: DisplayListFrame;
  values: Record<string, number>;
  frame: number;
};
const round4 = (n: number) => Math.round(n * 10000) / 10000;
function prepareVariant(name: string, samples: Observation[], signals: Expr[], trackFrames: number): Variant {
  const first = samples[0]!.display;
  const base = Buffer.from(encodeDisplayListBinary(first));
  const bindings: Binding[] = [];
  const columns = signals.map((expr) => samples.map((s) => evaluate(expr, s.values)));
  // Probe the encoder itself. Accept only a unique, reversible, fixed-width field.
  function visit(value: unknown, path: string[]) {
    if (value !== null && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) visit(v, [...path, k]);
      return;
    }
    if (typeof value !== "number") return;
    const read = (obj: unknown, key: string) => (obj as Record<string, unknown> | undefined)?.[key];
    const actual = samples.map((s) => path.reduce<unknown>(read, s.display));
    if (actual.every((n) => n === value)) return;
    const error = () => new Error(`Unsupported or ambiguous binding in ${name}: ${path.join(".")}`);
    const matches: Expr[] = [];
    for (const [i, column] of columns.entries()) {
      const bias = round4(value - round4(column[0]!));
      if (column.every((n, j) => round4(n + bias) === actual[j])) {
        matches.push([...signals[i]!, ...(bias ? [bias, "add"] : []), "round4"]);
      }
    }
    const track =
      matches.length !== 1 &&
      trackFrames &&
      path.at(-1) === "opacity" &&
      clockTrack(samples, actual, trackFrames);
    if (!track && matches.length !== 1) throw error();
    const copy = structuredClone(first);
    const parent = path.slice(0, -1).reduce<unknown>(read, copy) as Record<string, unknown>;
    const sentinel = 1234.56789123;
    parent[path.at(-1)!] = sentinel;
    const changed = Buffer.from(encodeDisplayListBinary(copy));
    const key = Buffer.alloc(8);
    key.writeDoubleLE(sentinel);
    const offset = changed.indexOf(key);
    if (offset < 0 || offset !== changed.lastIndexOf(key)) throw error();
    changed.writeDoubleLE(value, offset);
    if (!changed.equals(base)) throw error();
    bindings.push(track ? { offset, track } : { offset, expr: matches[0]! });
  }
  visit(first, []);
  const output = Buffer.from(base);
  for (const { display, frame, values } of samples) {
    for (const b of bindings)
      output.writeDoubleLE("expr" in b ? evaluate(b.expr, values) : b.track[frame]!, b.offset);
    if (!output.equals(encodeDisplayListBinary(display))) {
      throw new Error(`Unrepresented display-list change in ${name} at frame ${frame}`);
    }
  }
  return { name, base: [...base], bindings };
}

/**
 * Prepare a trusted, finite video for the Rust sampler. Checks every encoded
 * default frame and selected input/transition traces. These checks cannot
 * certify arbitrary branches over a continuous input domain.
 */
export async function compilePreparedScene(entry: string, options: PreparedSceneOptions = {}) {
  if (options.fit !== undefined && (options.reflow || !["contain", "cover"].includes(options.fit)))
    throw new Error("Choose either reflow or a fixed canvas fit of contain or cover");
  const path = resolve(entry);
  const source = await readFile(path, "utf8");
  const programCode = await bundleTemplate(path);
  const compiled = compileTemplate(programCode);
  if (!compiled.media) throw compiled.error ?? new Error("Expected a video");
  const media = compiled.media;
  const config = media.config;
  if (
    !media.animated ||
    !config?.fps ||
    !config.duration ||
    !config.width ||
    !config.height ||
    config.temporal === "loop" ||
    "state" in media
  )
    throw new Error("Expected a finite, explicitly sized video without a step function");
  const fps = config.fps;
  const seconds =
    typeof config.duration === "number" ? config.duration : parseDuration(config.duration, "duration", fps);
  const frames = computeTotalFrames(seconds, fps);
  if (frames > 0xffffffff || !(seconds > 0) || !Number.isSafeInteger(frames) || frames < 1 || !(fps > 0))
    throw new Error("Invalid video clock");
  const machine = prepareMachine((media as { stateMachine?: StateMachineDefinition }).stateMachine);
  const fields = machine ? Object.keys(machine.states[machine.initial]!) : [];
  const inputs = options.inputs ?? {};
  const defaults: Record<string, number> = Object.create(null);
  for (const [key, range] of Object.entries(inputs)) {
    if (
      !key ||
      /[:\s]/u.test(key) ||
      ![range.min, range.max, range.default].every(Number.isFinite) ||
      !(range.min <= range.default && range.default <= range.max)
    )
      throw new Error("Invalid range: " + key);
    defaults[key] = range.default;
  }
  const presets = options.variants ?? { default: {} };
  const variants: Variant[] = [];
  const fonts = await Promise.all(
    (options.fonts ?? []).map(async ({ path: file, ...face }) => ({
      ...face,
      base64: (await readFile(resolve(dirname(path), file))).toString("base64"),
    })),
  );
  const faces = fonts.map(({ base64, ...face }) => ({
    ...face,
    style: face.style ?? ("normal" as const),
    metrics: parseFontMetrics(Buffer.from(base64, "base64")),
  }));
  const metrics: PreparedFontMetrics[] = [];
  const fontCache = new Map<string, number>();
  const fontIndex = (op: Extract<DisplayListFrame["ops"][number], { kind: "text" }>) => {
    if (!op.metricsExact) {
      if (fonts.length) throw new Error("Missing font for " + op.id + ": " + op.fontFamily);
      return;
    }
    const key = JSON.stringify([op.fontFamily, op.fontWeight, op.fontStyle]);
    if (fontCache.has(key)) return fontCache.get(key);
    const table = prepareFontMetrics(faces, op.fontFamily, op.fontWeight, op.fontStyle);
    if (!table) throw new Error("Cannot prepare exact metrics for " + op.id);
    let index = metrics.indexOf(table);
    if (index < 0) index = metrics.push(table) - 1;
    fontCache.set(key, index);
    return index;
  };
  let tree: unknown;
  const runtime = createNativeRuntime(
    options.reflow
      ? (value) => {
          tree = value;
        }
      : undefined,
  );
  const job = {
    width: config.width,
    height: config.height,
    fps,
    durationSeconds: frames / fps,
    totalFrames: frames,
    animated: true,
    medium: "html",
    data: {},
  };
  for (const [name, fixed] of Object.entries(presets)) {
    if (!name || name.includes("@") || Object.keys(inputs).some((k) => Object.hasOwn(fixed, k))) {
      throw new Error("Invalid variant or overlapping inputs: " + name);
    }
    const layouts = new Map<string, ReturnType<typeof prepareText>>();
    const groups = new Map<string, Observation[]>();
    const signals = discoverPreparedSignals(source, Object.keys(inputs), fields, {
      ...media.sample,
      ...fixed,
    });
    for (const trace of traces(machine)) {
      const { id } = runtime.loadArtifact({ job, media: {}, programCode, fonts });
      try {
        trace.forEach((trigger, i) => runtime.fireTrigger(id, trigger, i / fps));
        for (let frame = trace.length ? trace.length - 1 : 0; frame < frames; frame++) {
          const time = frame / fps;
          const pose = runtime.getState(id, time).stateMachine;
          const key = pose ? name + "@" + pose.state : name;
          const timeline = createTimeline(frame, fps, frames);
          const probes = [defaults];
          // Exercise the entire default timeline plus independent live input probes.
          for (const [k, range] of Object.entries(inputs)) {
            if (options.reflow || frame === 0 || frame === frames - 1)
              probes.push({ ...defaults, [k]: range.min }, { ...defaults, [k]: range.max });
            probes.push({
              ...defaults,
              [k]: range.min + (range.max - range.min) * (((frame * 37) % 101) / 100),
            });
          }
          if (Object.keys(inputs).length > 1) {
            probes.push(
              Object.fromEntries(
                Object.entries(inputs).map(([k, range], i) => [
                  k,
                  range.min + (range.max - range.min) * (((frame * 17 + i * 43) % 101) / 100),
                ]),
              ),
            );
          }
          for (const data of probes) {
            const display = runtime.sampleArtifact(id, { frame, seconds: time, data: { ...fixed, ...data } });
            if (display.issues.length) throw new Error(`Frame ${frame}: ${display.issues[0]!.code}`);
            const flow = options.reflow ? prepareTree(tree, display, options.text ?? {}) : undefined;
            const authored = tree;
            if ((options.text || options.reflow || options.fit) && !layouts.has(key)) {
              for (const input of Object.keys(options.text ?? {}))
                if (Object.hasOwn(inputs, input))
                  throw new Error("Conflicting text and numeric input: " + input);
              const patchFrame = (patch: Record<string, string>) =>
                runtime.sampleArtifact(id, { frame, seconds: time, data: { ...fixed, ...data, ...patch } });
              const layout = prepareText(
                display,
                options.text ?? {},
                patchFrame,
                fontIndex,
                options.reflow ? authored : undefined,
                options.fit,
              );
              layouts.set(key, layout);
            }
            if (flow && data === defaults) {
              // A responsive template that branches in JS is not a declarative layout tree.
              runtime.sampleArtifact(id, {
                frame,
                seconds: time,
                width: Math.max(1, Math.floor(job.width * 0.67)),
                height: job.height + 37,
                data: { ...fixed, ...data },
              });
              if (!isDeepStrictEqual(tree, authored))
                throw new Error("Viewport-dependent render logic cannot be reflowed");
              for (const [input, target] of Object.entries(options.text ?? {})) {
                const value = "Responsive text probe " + input;
                const changed = runtime.sampleArtifact(id, {
                  frame,
                  seconds: time,
                  data: { ...fixed, ...data, [input]: value },
                });
                const next = prepareTree(tree, changed, options.text ?? {});
                const expected = Object.assign(Object.create(null), flow.defaults, { [target]: value });
                if (!isDeepStrictEqual(flow.root, next.root) || !isDeepStrictEqual(expected, next.defaults))
                  throw new Error("Indirect text binding or text-dependent constraints: " + input);
              }
            }
            const values: Record<string, number> = {
              frame,
              seconds: timeline.seconds,
              progress: timeline.progress,
            };
            for (const [k, v] of Object.entries(data)) values["input:" + k] = v;
            for (const k of fields) values["state:" + k] = Number(pose?.values[k]);
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key)!.push({ display, values, frame, flow });
          }
        }
      } finally {
        runtime.disposeArtifact(id);
      }
    }
    if (machine && groups.size !== Object.keys(machine.states).length)
      throw new Error("Insufficient frames for state coverage");
    for (const [key, samples] of groups) {
      const motion = options.reflow ? prepareMotion(samples, signals, frames, !machine) : [];
      const variant = prepareVariant(key, samples, signals, options.reflow && !machine ? frames : 0);
      const layout = layouts.get(key);
      if (layout) {
        if (motion.length) variant.layoutBindings = motion;
        variant.layout = layout;
      }
      variants.push(variant);
    }
  }
  if (!variants.length) throw new Error("Expected at least one variant");
  for (const key of Object.keys(inputs)) {
    if (
      !variants.some((v) =>
        [...v.bindings, ...(v.layoutBindings ?? [])].some(
          (b) => "expr" in b && b.expr.includes("input:" + key),
        ),
      )
    ) {
      throw new Error("No verified numeric binding for input: " + key);
    }
  }
  return {
    version: 1 as const,
    ...(metrics.length ? { metrics } : {}),
    frames,
    fps,
    inputs,
    variants,
    ...(machine ? { machine } : {}),
  };
}

export type PreparedSceneProgram = Awaited<ReturnType<typeof compilePreparedScene>>;

