//! Zero-JS WebAssembly prepared scene runtime for Web, Edge, and Node.
//! Evaluates `prepared.json` via `superimg_rust.wasm` and emits byte-identical SIDL v1 frames.

import { decodeDisplayListBinary, type DisplayListFrame } from "@superimg/stdlib/tree";

export interface PreparedWasmEvent {
  frame: number;
  trigger: string;
}

export interface PreparedWasmViewport {
  width: number;
  height: number;
}

export interface PreparedWasmState {
  variant?: string;
  inputs?: Record<string, number>;
  events?: PreparedWasmEvent[];
  text?: Record<string, string>;
  viewport?: PreparedWasmViewport | null;
}

export interface PreparedWasmRequest extends PreparedWasmState {
  frame: number;
}

interface SuperImgWasmExports {
  memory: WebAssembly.Memory;
  si_wasm_alloc(len: number): number;
  si_wasm_dealloc(ptr: number, len: number): void;
  si_scene_new(ptr: number, len: number): number;
  si_scene_set_state(handle: number, ptr: number, len: number): number;
  si_wasm_sample(handle: number, ptr: number, len: number): number;
  si_wasm_sample_frame(handle: number, frame: number): number;
  si_wasm_out_ptr(): number;
  si_wasm_out_len(): number;
  si_wasm_error_ptr(): number;
  si_wasm_error_len(): number;
  si_scene_free(handle: number): void;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function encodeProgramBytes(program: Uint8Array | string | object): Uint8Array {
  if (program instanceof Uint8Array) return program;
  if (typeof program === "string") return textEncoder.encode(program);
  return textEncoder.encode(JSON.stringify(program));
}

function normalizeStateKey(state: PreparedWasmState): string {
  const variant = state.variant ?? "default";
  const inputs = state.inputs
    ? Object.keys(state.inputs)
        .sort()
        .map((k) => [k, state.inputs![k]])
    : [];
  const text = state.text
    ? Object.keys(state.text)
        .sort()
        .map((k) => [k, state.text![k]])
    : [];
  const events = state.events ? state.events.map((e) => [e.frame, e.trigger]) : [];
  const viewport = state.viewport ? [state.viewport.width, state.viewport.height] : null;
  return JSON.stringify([variant, inputs, events, text, viewport]);
}

function serializeState(state: PreparedWasmState): Uint8Array {
  const payload: Record<string, unknown> = {
    variant: state.variant ?? "default",
    inputs: state.inputs ?? {},
    events: state.events ?? [],
    text: state.text ?? {},
  };
  if (state.viewport) {
    payload.viewport = state.viewport;
  }
  return textEncoder.encode(JSON.stringify(payload));
}

function validateWasmExports(instance: WebAssembly.Instance): SuperImgWasmExports {
  const exports = instance.exports as Partial<SuperImgWasmExports>;
  const required: Array<keyof SuperImgWasmExports> = [
    "memory",
    "si_wasm_alloc",
    "si_wasm_dealloc",
    "si_scene_new",
    "si_scene_set_state",
    "si_wasm_sample",
    "si_wasm_sample_frame",
    "si_wasm_out_ptr",
    "si_wasm_out_len",
    "si_wasm_error_ptr",
    "si_wasm_error_len",
    "si_scene_free",
  ];
  for (const name of required) {
    if (!exports[name]) {
      throw new Error(`superimg_rust.wasm is missing required export "${name}"`);
    }
  }
  return exports as SuperImgWasmExports;
}

/**
 * WebAssembly host wrapper for a compiled Rust prepared scene (`prepared.json`).
 *
 * Uses `si_scene_set_state` + `si_wasm_sample_frame` so steady-state frame playback
 * crosses the Wasm boundary with a single integer argument and zero per-frame JSON.
 */
export class PreparedWasmScene {
  private readonly wasm: SuperImgWasmExports;
  private handle: number;
  private lastStateKey: string | null = null;

  private constructor(wasm: SuperImgWasmExports, programBytes: Uint8Array) {
    this.wasm = wasm;
    this.handle = this.withWasmBuffer(programBytes, (ptr, len) =>
      this.wasm.si_scene_new(ptr, len),
    );
    if (this.handle === 0) {
      throw new Error(this.readError() || "Failed to load prepared scene in WebAssembly");
    }
  }

  /**
   * Instantiate `superimg_rust.wasm` (from raw bytes or a precompiled `WebAssembly.Module`)
   * and open a `prepared.json` program.
   */
  public static async load(
    wasmSource: BufferSource | WebAssembly.Module,
    program: Uint8Array | string | object,
  ): Promise<PreparedWasmScene> {
    const instance =
      wasmSource instanceof WebAssembly.Module
        ? await WebAssembly.instantiate(wasmSource, {})
        : (await WebAssembly.instantiate(wasmSource, {})).instance;
    return PreparedWasmScene.fromInstance(instance, program);
  }

  /**
   * Open a `prepared.json` program on an existing `superimg_rust.wasm` instance.
   */
  public static fromInstance(
    instance: WebAssembly.Instance,
    program: Uint8Array | string | object,
  ): PreparedWasmScene {
    return new PreparedWasmScene(validateWasmExports(instance), encodeProgramBytes(program));
  }

  /**
   * Update active variant, inputs, events, text overrides, and viewport once in Wasm.
   * No-ops if the normalized state matches the previously applied state.
   */
  public setState(state: PreparedWasmState): void {
    this.assertOpen();
    const key = normalizeStateKey(state);
    if (this.lastStateKey === key) return;
    const bytes = serializeState(state);
    const status = this.withWasmBuffer(bytes, (ptr, len) =>
      this.wasm.si_scene_set_state(this.handle, ptr, len),
    );
    if (status !== 0) {
      throw new Error(this.readError() || "Failed to apply prepared scene state");
    }
    this.lastStateKey = key;
  }

  /**
   * Sample a frame using the active state with zero per-frame JSON and zero buffer copy.
   * The returned view aliases Wasm linear memory and is valid only until the next Wasm call.
   */
  public sampleFrameBinaryView(frame: number): Uint8Array {
    this.assertOpen();
    if (!Number.isInteger(frame) || frame < 0) {
      throw new RangeError(`Frame index must be a non-negative integer, got ${frame}`);
    }
    const status = this.wasm.si_wasm_sample_frame(this.handle, frame >>> 0);
    if (status !== 0) {
      throw new Error(this.readError() || `Failed to sample frame ${frame}`);
    }
    const ptr = this.wasm.si_wasm_out_ptr() >>> 0;
    const len = this.wasm.si_wasm_out_len() >>> 0;
    return new Uint8Array(this.wasm.memory.buffer, ptr, len);
  }

  /**
   * Sample a frame using the active state and return an owned SIDL binary copy.
   */
  public sampleFrameBinary(frame: number): Uint8Array {
    return this.sampleFrameBinaryView(frame).slice();
  }

  /**
   * Sample and decode a `DisplayListFrame` using the active state with zero per-frame JSON.
   */
  public sampleFrame(frame: number): DisplayListFrame {
    return decodeDisplayListBinary(this.sampleFrameBinaryView(frame));
  }

  /**
   * Sample raw SIDL bytes for a full request, updating Wasm state only when changed.
   */
  public sampleBinary(request: PreparedWasmRequest): Uint8Array {
    this.setState(request);
    return this.sampleFrameBinary(request.frame);
  }

  /**
   * Sample and decode a `DisplayListFrame` for a full request, updating Wasm state only when changed.
   */
  public sample(request: PreparedWasmRequest): DisplayListFrame {
    this.setState(request);
    return this.sampleFrame(request.frame);
  }

  /**
   * Release the Rust `Scene` handle inside Wasm linear memory. Safe to call multiple times.
   */
  public dispose(): void {
    if (this.handle !== 0) {
      this.wasm.si_scene_free(this.handle);
      this.handle = 0;
      this.lastStateKey = null;
    }
  }

  private assertOpen(): void {
    if (this.handle === 0) {
      throw new Error("PreparedWasmScene has been disposed");
    }
  }

  private readError(): string {
    const ptr = this.wasm.si_wasm_error_ptr() >>> 0;
    const len = this.wasm.si_wasm_error_len() >>> 0;
    if (len === 0) return "";
    return textDecoder.decode(new Uint8Array(this.wasm.memory.buffer, ptr, len));
  }

  private withWasmBuffer<T>(bytes: Uint8Array, fn: (ptr: number, len: number) => T): T {
    const len = bytes.byteLength;
    const ptr = len > 0 ? this.wasm.si_wasm_alloc(len) >>> 0 : 0;
    try {
      if (len > 0) {
        new Uint8Array(this.wasm.memory.buffer, ptr, len).set(bytes);
      }
      return fn(ptr, len);
    } finally {
      if (len > 0 && ptr !== 0) {
        this.wasm.si_wasm_dealloc(ptr, len);
      }
    }
  }
}
