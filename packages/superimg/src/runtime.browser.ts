//! Browser binder for `@foxworth/superimg/runtime`.

import { createBrowserRuntimeAdapter } from "@superimg/browser-export/runtime";
import { bindRuntimeApi, createRuntime, type RuntimeApi } from "@superimg/core/runtime";
import {
  CapabilityUnavailableError,
  RuntimeCancelledError,
  type DoctorReport,
  type InitOptions,
  type Runtime,
  type SetupOptions,
} from "@superimg/types";

export * from "./runtime.shared.js";

export async function prepareNativeSurface(_options: import("./runtime.shared.js").NativeSurfacePreparationOptions): Promise<import("./runtime.shared.js").NativeSurfacePreparation> {
  throw new CapabilityUnavailableError("prepareNativeSurface");
}

export async function setup(_options?: SetupOptions): Promise<DoctorReport> {
  throw new CapabilityUnavailableError("setup");
}

export async function doctor(): Promise<DoctorReport> {
  throw new CapabilityUnavailableError("doctor");
}

export async function init(options: InitOptions = {}): Promise<Runtime> {
  if (options.renderer || options.htmlSurface) throw new TypeError("Explicit frame renderers require the Node runtime");
  if (options.signal?.aborted) throw new RuntimeCancelledError({ operation: "init" });
  const adapter = createBrowserRuntimeAdapter({
    ...(options.defaultFonts !== undefined ? { defaultFonts: options.defaultFonts } : {}),
  });
  if (options.signal?.aborted) {
    await adapter.dispose();
    throw new RuntimeCancelledError({ operation: "init" });
  }
  return createRuntime(adapter, options);
}

// Keep the host binder unreachable for planning and verification imports.
// All operations still share a single runtime, including shutdown and jobs.
let bound: RuntimeApi | undefined;
function api(): RuntimeApi {
  return bound ??= bindRuntimeApi(init);
}

export const check: RuntimeApi["check"] = (...args) => api().check(...args);
export const inspect: RuntimeApi["inspect"] = (...args) => api().inspect(...args);
export const inspectFile: RuntimeApi["inspectFile"] = (...args) => api().inspectFile(...args);
export const render: RuntimeApi["render"] = (...args) => api().render(...args);
export const renderResponse: RuntimeApi["renderResponse"] = (...args) => api().renderResponse(...args);
// Forward both plan and media overloads, including the optional second argument.
export const exportMedia: RuntimeApi["exportMedia"] = (...args: unknown[]) =>
  Reflect.apply(api().exportMedia, undefined, args);
export const startExport: RuntimeApi["startExport"] = (...args) => api().startExport(...args);
export const startConversion: RuntimeApi["startConversion"] = (...args) => api().startConversion(...args);
export const shutdown: RuntimeApi["shutdown"] = () => api().shutdown();
