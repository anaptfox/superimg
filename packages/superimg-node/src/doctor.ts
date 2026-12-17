import { nodeEnsureInit } from "@superimg/core/rendering/resvg-rasterizer.node";
import { RuntimeCancelledError, type DoctorReport, type SetupOptions } from "@superimg/types";
import { nodeEncoderAvailability } from "./runtime/adapter.js";

export async function doctor(): Promise<DoctorReport> {
  const ok = await nodeEnsureInit().then(() => true, () => false);
  return { ok, renderer: "native", encoders: nodeEncoderAvailability() };
}

export async function setup(options: SetupOptions = {}): Promise<DoctorReport> {
  if (options.signal?.aborted) throw new RuntimeCancelledError({ operation: "setup" });
  options.onProgress?.("Initializing native SVG rendering");
  await nodeEnsureInit();
  if (options.signal?.aborted) throw new RuntimeCancelledError({ operation: "setup" });
  return doctor();
}
