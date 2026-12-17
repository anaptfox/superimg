//! Node resvg WASM init — auto-loads packaged WASM when source is omitted.

import { initWasm } from "@resvg/resvg-wasm";
import { loadDefaultWasm } from "./resvg-wasm-loader.node.js";
import type { WasmSource } from "./resvg-rasterizer.js";

// Both public packages bundle this wrapper but can share a single external
// resvg module. Match its one-shot initialization by module identity, so two
// actual copies of resvg still initialize independently.
const key = Symbol.for("@foxworth/superimg/resvg-init/v1");
type Initializations = WeakMap<typeof initWasm, Promise<void>>;
const realm = globalThis as typeof globalThis & { [key]?: Initializations };
const initializations = realm[key] ??= new WeakMap();

export function nodeEnsureInit(
  source?: WasmSource | Promise<WasmSource>,
): Promise<void> {
  const existing = initializations.get(initWasm);
  if (existing) return existing;
  const pending = (async () => {
    const input = (await source) ?? (await loadDefaultWasm());
    await initWasm(input as never);
  })();
  initializations.set(initWasm, pending);
  pending.catch(() => initializations.delete(initWasm));
  return pending;
}
