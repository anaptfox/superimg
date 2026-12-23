//! Private CLI ownership of the value runtime used by native media interactions.
//!
//! The interaction mount borrows this runtime. It never creates authority and it
//! never owns runtime disposal; every CLI command closes the session it opens.

import { createRuntime, startExport } from "@superimg/core/runtime";
import { createNodeRuntimeAdapter, type InspectionPaintCapture } from "@superimg/node/runtime";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import {
  createProjectMediaTargetRegistry,
  createNodeMediaInteractionMount,
  type MediaLogicalTargetKind,
  type MediaInteractionMount,
  type MediaTargetRegistry,
  type MediaTargetResolution,
  type NodeMediaExecutionOptions,
  type NodeNarrationOptions,
} from "@foxworth/superimg-interactions";
import type { ExportBundle, ExportOptions, ExportableMedia, PausableJob, Runtime, HtmlSurfaceProvider } from "@superimg/types";
import { attachMediaJobControls } from "./media-job-controls.js";
import { commandTraceDirectory, commandProfilingEnabled, commandRendererTiming, commandInspectionDiagnostics } from "./command-profile.js";

declare const __SUPERIMG_VERSION__: string;

export type CliMediaInteractionContext = NodeMediaExecutionOptions & Readonly<{
  /** Trusted direct-command path roots; never enter portable interaction input. */
  publicationRoot?: string;
  artifactRoot?: string;
}>;

export interface CliMediaInteractionSession {
  readonly mount: MediaInteractionMount<CliMediaInteractionContext>;
  readonly runtime: Runtime;
  dispose(): Promise<void>;
}

export function resolveCliRasterizer(selection?: "native" | "blitz"): "native" | "blitz" {
  const renderer = selection ?? process.env.SUPERIMG_RENDERER ?? "native";
  if (renderer !== "native" && renderer !== "blitz") {
    throw new TypeError("Expected native or blitz for --rasterizer or SUPERIMG_RENDERER");
  }
  return renderer;
}

/** One explicit value runtime for commands that do not use project interactions. */
export function createCliValueRuntime(
  inspectionPaintCapture?: InspectionPaintCapture,
  selection?: "native" | "blitz",
  projectRoot = process.cwd(),
): Runtime {
  const traceDirectory = commandTraceDirectory();
  const renderer = resolveCliRasterizer(selection);
  return createRuntime(createNodeRuntimeAdapter({
    renderer: "native",
    ...(renderer === "blitz" ? { htmlSurface: projectBlitz(projectRoot) } : {}),
    ...(inspectionPaintCapture ? { inspectionPaintCapture } : {}),
    ...(commandProfilingEnabled() ? { onTiming: commandRendererTiming } : {}),
    ...(traceDirectory ? { inspectionTraceDirectory: traceDirectory, onInspectionDiagnostics: commandInspectionDiagnostics } : {}),
  }));
}

// Resolve the optional provider in the invoking project so CLI bundles never
// relocate the provider's wasm or require it for ordinary typed scenes.
function projectBlitz(root: string): HtmlSurfaceProvider {
  const fromProject = createRequire(resolve(root, "package.json"));
  let provider: Promise<HtmlSurfaceProvider> | undefined;
  return {
    async rasterize(input) {
      provider ??= import(pathToFileURL(fromProject.resolve("@superimg/blitz")).href)
        .then(module => module.blitz() as HtmlSurfaceProvider);
      return (await provider).rasterize(input);
    },
  };
}

export async function exportWithCliControls(
  runtime: Runtime,
  media: ExportableMedia,
  options: ExportOptions,
  starter: (runtime: Runtime, media: ExportableMedia, options: ExportOptions) => PausableJob<ExportBundle> = startExport,
): Promise<ExportBundle> {
  const job = starter(runtime, media, options);
  const detach = attachMediaJobControls(job);
  try {
    return await job.result;
  } catch (error) {
    await job.dispose();
    throw error;
  } finally {
    detach();
  }
}

export function createCliMediaInteractionSession(
  projectRoot: string,
  narration?: NodeNarrationOptions,
  selection?: "native" | "blitz",
): CliMediaInteractionSession {
  const runtime = createCliValueRuntime(undefined, selection, projectRoot);
  const projectTargets = createProjectMediaTargetRegistry<CliMediaInteractionContext>(projectRoot);
  const targets: MediaTargetRegistry<CliMediaInteractionContext> = Object.freeze({
    resolve(args: Readonly<{
      kind: MediaLogicalTargetKind;
      targetId: string;
      context: CliMediaInteractionContext;
    }>): Promise<MediaTargetResolution> | MediaTargetResolution {
      const rootPath = args.kind === "publication"
        ? args.context.publicationRoot
        : args.context.artifactRoot;
      const cliTargetId = args.kind === "publication"
        ? "cli-publication"
        : "cli-artifact";
      if (rootPath === undefined || args.targetId !== cliTargetId) {
        return projectTargets.resolve(args);
      }
      return Object.freeze({
        targetId: cliTargetId,
        rootPath,
        registryDigest: createHash("sha256")
          .update(JSON.stringify({ kind: args.kind, targetId: cliTargetId, rootPath }))
          .digest("hex"),
      });
    },
  });
  const mount = createNodeMediaInteractionMount<CliMediaInteractionContext>({
    projectRoot,
    runtime,
    targets,
    ...(narration === undefined ? {} : { narration }),
    executionOptions: (context) => context,
    producerVersion: __SUPERIMG_VERSION__,
    exportMedia: async (runtime, media, options) => await exportWithCliControls(runtime, media as ExportableMedia, options),
  });
  let disposed = false;
  const reach = process.env.SUPERIMG_ENABLE_REACH === "1" ? startReach(mount) : undefined;

  return Object.freeze({
    mount,
    runtime,
    async dispose() {
      if (disposed) return;
      disposed = true;
      const handle = reach ? await reach : undefined;
      await handle?.stop();
      await runtime.dispose();
    },
  });
}

async function startReach(
  mount: MediaInteractionMount<CliMediaInteractionContext>,
) {
  try {
    const { startMediaReach } = await import("./media-reach.js");
    return await startMediaReach(mount, {});
  } catch {
    return undefined;
  }
}
