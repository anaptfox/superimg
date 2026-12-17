import { compileTemplate } from "../rendering/compiler.js";
import {
  createRenderContext,
  createImageRenderContext,
  createSvgRenderContext,
} from "../rendering/create-render-context.js";
import { createStaticStdlib, setDirectorFactory, setTrackFactory, type StaticStdlib } from "../shared/stdlib.js";
import { createDirector, mergeMotion } from "@superimg/stdlib/director";
import { createTrack } from "@superimg/stdlib/track";
import { lowerDisplayList, encodeDisplayListBinary } from "@superimg/stdlib/tree";
import { parseFontMetrics, createTextMeasurer, type MetricFontFace } from "@superimg/stdlib/svg";
import * as math from "@superimg/stdlib/math";
import * as color from "@superimg/stdlib/color";
import * as text from "@superimg/stdlib/text";
import * as responsive from "@superimg/stdlib/responsive";
import * as code from "@superimg/stdlib/code";
import { layoutTimeline } from "@superimg/stdlib/layout-timeline";
import { oscillate, loop, pingpong, wiggle } from "@superimg/stdlib/oscillate";
import { onN, exposure } from "@superimg/stdlib/exposure";
import { noise, boil } from "@superimg/stdlib/noise";
import { spring } from "@superimg/stdlib/spring";
import { stagger } from "@superimg/stdlib/stagger";
import { interpolateColor } from "@superimg/stdlib/interpolate";
import { timing } from "@superimg/stdlib/timing";
import { phases } from "@superimg/stdlib/phase-recipes";
import { motion } from "@superimg/stdlib/motion-presets";
import { getSafeArea, getSafeBox } from "@superimg/stdlib/safe-area";
import { path, createMotionPath } from "@superimg/stdlib/path";
import {
  defineStateMachine,
  evaluateStateMachine,
  type StateMachineDefinition,
  type StateMachineEvent,
} from "@superimg/stdlib/state-machine";
import * as svgBase from "@superimg/stdlib/svg/base";
import * as layout from "@superimg/stdlib/layout";

function createPreparedNativeStdlib(): StaticStdlib {
  const std = createStaticStdlib();
  setDirectorFactory(std, createDirector);
  setTrackFactory(std, createTrack);
  Object.assign(std, {
    math,
    color,
    text,
    responsive,
    createResponsive: responsive.createResponsive,
    code,
    layoutTimeline,
    oscillate,
    loop,
    pingpong,
    wiggle,
    onN,
    exposure,
    noise,
    boil,
    spring,
    stagger,
    interpolateColor,
    mergeMotion,
    timing,
    phases,
    motion,
    getSafeArea,
    getSafeBox,
    path,
    createMotionPath,
    defineStateMachine,
    evaluateStateMachine,
    layout,
  });
  Object.assign(std.svg, svgBase);
  return std;
}

export function encodeBase64(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += alphabet[(n >>> 18) & 63]!;
    out += alphabet[(n >>> 12) & 63]!;
    out += i + 1 < bytes.length ? alphabet[(n >>> 6) & 63]! : "=";
    out += i + 2 < bytes.length ? alphabet[n & 63]! : "=";
  }
  return out;
}

export function decodeBase64(input: string): Uint8Array {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const clean = input.replace(/\s/g, "");
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(clean)) {
    throw new TypeError("Invalid base64");
  }
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (alphabet.indexOf(clean[i]!) << 18) |
      (alphabet.indexOf(clean[i + 1]!) << 12) |
      ((clean[i + 2] === "=" ? 0 : alphabet.indexOf(clean[i + 2]!)) << 6) |
      (clean[i + 3] === "=" ? 0 : alphabet.indexOf(clean[i + 3]!));
    bytes.push((n >>> 16) & 255);
    if (clean[i + 2] !== "=") bytes.push((n >>> 8) & 255);
    if (clean[i + 3] !== "=") bytes.push(n & 255);
  }
  return new Uint8Array(bytes);
}

export interface NativeArtifactFont {
  family: string;
  weight?: number;
  style?: "normal" | "italic";
  base64: string;
}

export interface NativeArtifactPayload {
  programCode: string;
  media: Record<string, unknown>;
  job: Record<string, unknown>;
  fonts?: NativeArtifactFont[];
}

export interface NativeSampleRequest {
  seconds?: number;
  frame?: number;
  width?: number;
  height?: number;
  scale?: number;
  safeArea?: { top: number; left: number; bottom: number; right: number };
  reduceMotion?: boolean;
  data?: Record<string, unknown>;
  edition?: string;
  strict?: boolean;
}

export interface NativePointerEvent {
  kind: "down" | "move" | "up" | "hover" | "leave" | "tap";
  x: number;
  y: number;
  entity?: string;
  pointerId?: number;
  atSeconds?: number;
}

export interface NativeInteractiveState {
  revision: number;
  inputs: Record<string, unknown>;
  pointer: {
    x: number;
    y: number;
    down: boolean;
    entity: string | null;
    kind: string;
    pointerId: number;
  };
  stateMachine: ReturnType<typeof evaluateStateMachine> | null;
}

export function createNativeRuntime(observeTree?: (tree: unknown) => void) {
  const baseStdlib = createPreparedNativeStdlib();
  const sessions = new Map<
    string,
    {
      template: NonNullable<ReturnType<typeof compileTemplate>["media"]>;
      job: Record<string, unknown>;
      measurer: ReturnType<typeof createTextMeasurer>;
      inputs: Record<string, unknown>;
      events: StateMachineEvent[];
      pointer: {
        x: number;
        y: number;
        down: boolean;
        entity: string | null;
        kind: string;
        pointerId: number;
      };
      revision: number;
    }
  >();
  let nextId = 0;

  function resolveStateMachine(template: unknown): StateMachineDefinition | null {
    if (!template || typeof template !== "object") return null;
    const candidate = (template as { stateMachine?: unknown }).stateMachine;
    if (
      candidate &&
      typeof candidate === "object" &&
      (candidate as { kind?: unknown }).kind === "@foxworth/superimg/state-machine"
    ) {
      return candidate as StateMachineDefinition;
    }
    return null;
  }

  function snapshotState(
    session: NonNullable<ReturnType<typeof sessions.get>>,
    atSeconds = 0,
  ): NativeInteractiveState {
    const sm = resolveStateMachine(session.template);
    const stateMachine = sm
      ? evaluateStateMachine(sm, session.events, atSeconds, session.inputs)
      : null;
    return {
      revision: session.revision,
      inputs: { ...session.inputs },
      pointer: { ...session.pointer },
      stateMachine,
    };
  }

  return {
    loadArtifact(payload: NativeArtifactPayload) {
      const compiled = compileTemplate(payload.programCode);
      if (!compiled.media) throw compiled.error ?? new Error("Expected a media artifact");
      const template = compiled.media;
      const faces: MetricFontFace[] = [];
      for (const font of payload.fonts ?? []) {
        try {
          faces.push({
            family: font.family,
            weight: font.weight ?? 400,
            style: font.style ?? "normal",
            metrics: parseFontMetrics(decodeBase64(font.base64)),
          });
        } catch {
          /* unsupported font container (e.g. woff2 without brotli): fall back to heuristic */
        }
      }
      const id = String(++nextId);
      const inputSchemaDefaults =
        typeof (template as { inputs?: { defaults?: () => Record<string, unknown> } }).inputs?.defaults === "function"
          ? (template as { inputs: { defaults: () => Record<string, unknown> } }).inputs.defaults()
          : {};
      const initialInputs: Record<string, unknown> = {
        ...inputSchemaDefaults,
        ...(template.sample ?? {}),
        ...((payload.job.data as Record<string, unknown>) ?? {}),
      };
      sessions.set(id, {
        template,
        job: payload.job,
        measurer: createTextMeasurer(faces),
        inputs: initialInputs,
        events: [],
        pointer: { x: 0, y: 0, down: false, entity: null, kind: "leave", pointerId: 0 },
        revision: 0,
      });
      const { width, height, fps, durationSeconds, totalFrames, animated } = payload.job;
      return {
        id,
        width: Number(width),
        height: Number(height),
        fps: Number(fps),
        durationSeconds: Number(durationSeconds),
        totalFrames: Number(totalFrames),
        animated: Boolean(animated),
        editions: Object.keys(template.editions ?? {}),
        defaultData: initialInputs,
      };
    },
    setInputs(id: string, patch: Record<string, unknown> = {}, atSeconds = 0): NativeInteractiveState {
      const session = sessions.get(id);
      if (!session) throw new Error(`Unknown artifact: ${id}`);
      const nextPatch = patch && typeof patch === "object" ? patch : {};
      Object.assign(session.inputs, nextPatch);
      session.events.push({
        atSeconds: Number.isFinite(atSeconds) ? Math.max(0, atSeconds) : 0,
        inputs: { ...nextPatch },
      });
      session.revision += 1;
      return snapshotState(session, atSeconds);
    },
    fireTrigger(id: string, name: string, atSeconds = 0): NativeInteractiveState {
      const session = sessions.get(id);
      if (!session) throw new Error(`Unknown artifact: ${id}`);
      const prev = typeof session.inputs[name] === "number" ? (session.inputs[name] as number) : 0;
      session.inputs[name] = prev + 1;
      session.events.push({
        atSeconds: Number.isFinite(atSeconds) ? Math.max(0, atSeconds) : 0,
        trigger: name,
        inputs: { [name]: prev + 1 },
      });
      session.revision += 1;
      return snapshotState(session, atSeconds);
    },
    dispatchPointer(id: string, event: NativePointerEvent): NativeInteractiveState {
      const session = sessions.get(id);
      if (!session) throw new Error(`Unknown artifact: ${id}`);
      const atSeconds = Number.isFinite(event.atSeconds) ? Math.max(0, event.atSeconds ?? 0) : 0;
      const entity = event.entity ?? null;
      const isDown =
        event.kind === "down"
          ? true
          : event.kind === "up" || event.kind === "leave" || event.kind === "tap"
            ? false
            : session.pointer.down;
      session.pointer = {
        x: Number.isFinite(event.x) ? event.x : 0,
        y: Number.isFinite(event.y) ? event.y : 0,
        down: isDown,
        entity,
        kind: event.kind,
        pointerId: event.pointerId ?? 0,
      };
      const triggerName =
        event.kind === "tap"
          ? entity ? `tap:${entity}` : "tap"
          : event.kind === "down"
            ? entity ? `pointer:down:${entity}` : "pointer:down"
            : event.kind === "hover"
              ? entity ? `hover:${entity}` : "hover"
              : event.kind === "leave"
                ? "leave"
                : undefined;
      if (triggerName) {
        const prev = typeof session.inputs[triggerName] === "number" ? (session.inputs[triggerName] as number) : 0;
        session.inputs[triggerName] = prev + 1;
        session.events.push({
          atSeconds,
          trigger: triggerName,
          inputs: {
            [triggerName]: prev + 1,
            pointerX: session.pointer.x,
            pointerY: session.pointer.y,
            pointerDown: isDown,
            ...(entity ? { activeEntity: entity } : {}),
          },
        });
      }
      session.revision += 1;
      return snapshotState(session, atSeconds);
    },
    getState(id: string, atSeconds = 0): NativeInteractiveState {
      const session = sessions.get(id);
      if (!session) throw new Error(`Unknown artifact: ${id}`);
      return snapshotState(session, atSeconds);
    },
    sampleArtifact(id: string, request: NativeSampleRequest = {}) {
      const session = sessions.get(id);
      if (!session) throw new Error(`Unknown artifact: ${id}`);
      const { template, job, measurer } = session;
      const edition = request.edition ? template.editions?.[request.edition] : undefined;
      const width = request.width ?? edition?.size.width ?? Number(job.width);
      const height = request.height ?? edition?.size.height ?? Number(job.height);
      const fps = Number(job.fps);
      const totalFrames = Number(job.totalFrames);
      const duration = Number(job.durationSeconds);
      const seconds = Math.max(0, Math.min(duration > 0 ? duration : Number.MAX_SAFE_INTEGER, request.seconds ?? 0));
      const frame = Math.max(
        0,
        Math.min(
          Math.max(0, totalFrames - 1),
          Math.round(request.frame ?? seconds * fps),
        ),
      );
      const data = {
        ...template.sample,
        ...((job.data as Record<string, unknown>) ?? {}),
        ...session.inputs,
        ...request.data,
      };
      const sm = resolveStateMachine(template);
      const stateEval = sm ? evaluateStateMachine(sm, session.events, seconds, data) : null;
      const assetResolver = (key: string) => key;
      const ctx = job.animated
        ? createRenderContext(
            frame,
            fps,
            totalFrames,
            width,
            height,
            data,
            {},
            assetResolver,
            undefined,
            undefined,
            undefined,
            baseStdlib,
            undefined,
            undefined,
            template.config?.temporal === "loop",
          )
        : job.medium === "svg"
          ? createSvgRenderContext(width, height, { data, assetResolver, preparedStdlib: baseStdlib })
          : createImageRenderContext(width, height, { data, assetResolver, preparedStdlib: baseStdlib });
      Object.assign(ctx, {
        scale: request.scale ?? 1,
        safeArea: request.safeArea ?? { top: 0, left: 0, bottom: 0, right: 0 },
        reduceMotion: request.reduceMotion ?? false,
        inputs: data,
        pointer: { ...session.pointer },
        events: [...session.events],
        ...(stateEval ? { state: stateEval } : {}),
      });
      const render = edition?.render ?? template.render;
      const tree = render(ctx as never);
      observeTree?.(tree);
      return lowerDisplayList(tree, {
        width,
        height,
        measurer,
        ...(typeof job.background === "string" ? { background: job.background } : {}),
        ...(request.strict !== undefined ? { strict: request.strict } : {}),
      });
    },
    sampleArtifactBinary(id: string, request: NativeSampleRequest = {}) {
      const frame = this.sampleArtifact(id, request);
      return encodeDisplayListBinary(frame);
    },
    sampleArtifactBinaryBase64(id: string, request: NativeSampleRequest = {}) {
      return encodeBase64(this.sampleArtifactBinary(id, request));
    },
    disposeArtifact(id: string) {
      sessions.delete(id);
    },
  };
}

export function installNativeRuntime(target: object = globalThis) {
  const runtime = createNativeRuntime();
  Object.assign(target, { __superimgNative: runtime });
  return runtime;
}
