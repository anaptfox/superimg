//! Programmatic Node export API with structured deliverables, native slot coordination,
//! native BS.1770-4 loudness verification, and content-addressed take recording.

import { mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, extname, join, resolve } from "node:path";
import { createRuntime, exportMedia } from "@superimg/core/runtime";
import { resolveRuntimeTemplateInfo } from "@superimg/core";
import type {
  EncodingOptions,
  ExportManifest,
  ExportProgressEvent,
  ExportTarget,
  ExportableMedia,
  JsonObject,
  Runtime,
} from "@superimg/types";
import { loadProjectConfig, type SuperImgProjectConfig } from "../config/index.js";
import { createNodeRuntimeAdapter } from "../runtime/adapter.js";
import {
  evaluateAudioLoudness,
  measureEncodedAudioLoudness,
  type AudioLoudnessFinding,
  type AudioLoudnessMetrics,
} from "../runtime/audio-loudness.js";
import {
  acquireRenderSlot,
  type RenderSlotLease,
  type RenderSlotOptions,
} from "../runtime/render-lock.js";
import { captureTake, type RememberedTake } from "../takes/capture.js";
import { loadCascadingConfig } from "./config-loader.js";
import { writeFileAtomic } from "./png.js";
import {
  computeMediaRoute,
  normalizeProjectRoot,
  resolveMediaSource,
  selectMediaSources,
  type MediaRouteMeta,
} from "./project.js";
import { loadNodeMediaValue } from "./source.js";

export { acquireRenderSlot, type RenderSlotLease, type RenderSlotOptions };
export {
  exportMedia,
  renderStill,
  renderStrip,
  verifyFilm,
  renderFrameRange,
  type NodeProgressPhase,
  type NodeProgressEvent,
  type NodeProgressCallback,
  type ExportMediaInput,
  type RenderStillInput,
  type RenderStillResult,
  type RenderStripInput,
  type VerifyFilmInput,
  type RenderedChunkFrame,
  type RenderFrameRangeInput,
  type RenderFrameRangeResult,
} from "./host-primitives.js";

const MEDIA_FILE_EXT_RE = /\.(mp4|webm|mov|mkv|gif|png|jpe?g|webp|svg|html)$/i;

function sanitizeCutLabel(label: string): string {
  return (
    label
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^[.-]+|[.-]+$/g, "") || "cut"
  );
}

function publicationDirectory(
  outRoot: string,
  route: Pick<MediaRouteMeta, "routeId" | "fileVariant">,
  label?: string,
): string {
  const base = join(outRoot, route.routeId);
  // Prefix the segment so even an all-dot file suffix is a literal directory name.
  const variantRoot = route.fileVariant ? join(base, "variants", `variant-${route.fileVariant}`) : base;
  return label?.trim() ? join(variantRoot, "cuts", sanitizeCutLabel(label)) : variantRoot;
}

/**
 * Compute clean structured deliverable path under `<outDir>/<routeId>/`:
 * - Unlabelled: `<outDir>/<routeId>/<slug>[.<fileVariant>].<ext>`
 * - Labelled (`label: "cut-3"`): `<outDir>/<routeId>/cuts/cut-3.<ext>`
 */
export function structuredDeliverablePath(
  projectRoot: string,
  route: Pick<MediaRouteMeta, "routeId" | "slug" | "fileVariant">,
  renditionRelPath: string,
  options: { readonly outDir?: string; readonly label?: string } = {},
): string {
  const outRoot = resolve(projectRoot, options.outDir ?? "output");
  const ext = extname(renditionRelPath) || ".mp4";
  const baseDir = join(outRoot, route.routeId);
  if (options.label?.trim()) {
    return `${publicationDirectory(outRoot, route, options.label)}${ext}`;
  }
  const stem = route.fileVariant ? `${route.slug}.${route.fileVariant}` : route.slug;
  return join(baseDir, `${stem}${ext}`);
}

export interface ExportNodeMediaInput {
  readonly projectRoot: string;
  /** Route ID, slug, or project-relative/absolute path to `*.media.ts`. */
  readonly source: string;
  /** Explicit destinations (`["1080x1920"]`, `["youtube"]`). Falls back to `_config.ts` / `projectConfig.defaults.destinations`. */
  readonly destinations?: readonly ExportTarget[];
  /** In-memory project config (skips reading `superimg.config.*` from disk). */
  readonly projectConfig?: SuperImgProjectConfig;
  /** Deliverable root directory relative to projectRoot (default: `projectConfig?.outDir ?? "output"`). */
  readonly outDir?: string;
  /** Ephemeral state directory relative to projectRoot (default: `projectConfig?.stateDir ?? ".superimg"`). */
  readonly stateDir?: string;
  /** Optional explicit file path (single rendition) or directory path overriding structured output. */
  readonly output?: string;
  /** Cut label (writes `<outDir>/<routeId>/cuts/<label>.<ext>` and tags the take). */
  readonly label?: string;
  readonly data?: Record<string, unknown>;
  readonly entryIds?: readonly string[];
  readonly variantIds?: readonly string[];
  readonly editionIds?: readonly string[];
  readonly at?: number | `${number}s` | `${number}ms` | `${number}f`;
  readonly encoding?: Omit<EncodingOptions, "format">;
  /** Measure BS.1770-4 loudness on encoded video deliverables (default: false; enabled when `review: true`). */
  readonly review?: boolean;
  readonly includeAudioLoudness?: boolean;
  /** Record a content-addressed source take under `<projectRoot>/<stateDir>/takes/` (default: true). */
  readonly recordTake?: boolean;
  /** Acquire a cross-process native render slot under `<projectRoot>/<stateDir>/locks/` (opt-in). */
  readonly useRenderLock?: boolean;
  readonly maxRenderSlots?: number;
  readonly onLockWait?: RenderSlotOptions["onWait"];
  /** Optional warm Runtime to reuse across multiple exports (caller remains responsible for disposing it). */
  readonly runtime?: Runtime;
  readonly signal?: AbortSignal;
  readonly onProgress?: (event: ExportProgressEvent) => void | Promise<void>;
}

export interface ExportedNodeArtifact {
  readonly path: string;
  readonly relativePath: string;
  readonly mimeType: string;
  readonly byteLength: number;
  readonly sha256: string;
}

export interface ExportNodeMediaResult {
  readonly route: MediaRouteMeta;
  readonly source: string;
  /** Primary deliverable file path when a single rendition was exported. */
  readonly file?: string;
  /** Directory containing `manifest.json` and exported deliverables. */
  readonly outputDir: string;
  readonly manifestPath: string;
  readonly manifest: ExportManifest;
  readonly artifacts: readonly ExportedNodeArtifact[];
  readonly audioLoudness?: {
    readonly metrics: AudioLoudnessMetrics;
    readonly findings: readonly AudioLoudnessFinding[];
  };
  readonly take?: {
    readonly id: string;
    readonly directory: string;
    readonly label?: string;
  };
}

/**
 * Programmatically compile, render, materialize, verify loudness, and record takes
 * for a single media source without invoking the SuperImg CLI.
 */
export async function exportNodeMedia(
  input: ExportNodeMediaInput,
): Promise<ExportNodeMediaResult> {
  input.signal?.throwIfAborted();
  const root = normalizeProjectRoot(input.projectRoot);
  const effectiveConfig: SuperImgProjectConfig =
    input.projectConfig !== undefined
      ? input.projectConfig
      : (await loadProjectConfig(root)).config;

  const stateDir = input.stateDir ?? effectiveConfig.stateDir ?? ".superimg";
  const outDir = input.outDir ?? effectiveConfig.outDir ?? "output";

  const loaded = await loadNodeMediaValue(root, input.source, {
    projectConfig: effectiveConfig,
    stateDir,
    ...(input.signal ? { signal: input.signal } : {}),
  });
  if (loaded.value.kind === "interactive") {
    throw Object.assign(
      new Error("Interactive media cannot be exported directly via exportNodeMedia()"),
      { code: "INTERACTIVE_EXPORT_UNSUPPORTED" },
    );
  }

  const route = computeMediaRoute(loaded.source.relativePath, effectiveConfig.mediaDir);
  const cascading = await loadCascadingConfig(loaded.source.templatePath, root);
  const destinations: readonly ExportTarget[] =
    input.destinations && input.destinations.length > 0
      ? input.destinations
      : (cascading.destinations ?? effectiveConfig.defaults?.destinations ?? []);

  if (destinations.length === 0) {
    throw Object.assign(
      new Error("exportNodeMedia() requires at least one destination (pass `destinations` or configure `defaults.destinations`)"),
      { code: "MISSING_DESTINATION" },
    );
  }

  const ownRuntime = input.runtime === undefined;
  const slotLease =
    !input.useRenderLock
      ? undefined
      : await acquireRenderSlot(root, {
          stateDir,
          ...(input.maxRenderSlots !== undefined ? { maxSlots: input.maxRenderSlots } : {}),
          ...(input.signal ? { signal: input.signal } : {}),
          ...(input.onLockWait ? { onWait: input.onLockWait } : {}),
        });

  const runtime = input.runtime ?? createRuntime(createNodeRuntimeAdapter());
  try {
    const bundle = await exportMedia(runtime, loaded.value as ExportableMedia, {
      for: destinations,
      ...(input.data ? { data: input.data as JsonObject } : {}),
      ...(input.entryIds?.length ? { entryIds: input.entryIds } : {}),
      ...(input.variantIds?.length ? { variantIds: input.variantIds } : {}),
      ...(input.editionIds?.length ? { editionIds: input.editionIds } : {}),
      ...(input.at !== undefined ? { at: input.at } : {}),
      ...(input.encoding ? { encoding: input.encoding } : {}),
      ...(input.signal ? { signal: input.signal } : {}),
      ...(input.onProgress ? { onProgress: input.onProgress } : {}),
    });

    try {
      const explicitOutput = input.output ? resolve(input.output) : undefined;
      const isExplicitFile = explicitOutput !== undefined && MEDIA_FILE_EXT_RE.test(explicitOutput);
      if (isExplicitFile && bundle.artifacts.length !== 1) {
        throw Object.assign(
          new Error(`output=${JSON.stringify(input.output)} names a single file, but export produced ${bundle.artifacts.length} renditions`),
          { code: "UNSUPPORTED_SELECTION" },
        );
      }

      const publicationDir = publicationDirectory(resolve(root, outDir), route, input.label);
      const outputDir = isExplicitFile
        ? dirname(explicitOutput!)
        : explicitOutput ?? publicationDir;
      mkdirSync(outputDir, { recursive: true });

      const written: ExportedNodeArtifact[] = [];
      let primaryFile: string | undefined;

      for (const artifact of bundle.artifacts) {
        const bytes = await artifact.bytes();
        let destPath: string;
        if (isExplicitFile) {
          destPath = explicitOutput!;
          primaryFile = destPath;
        } else if (explicitOutput !== undefined) {
          destPath = join(explicitOutput, artifact.path);
          if (bundle.artifacts.length === 1) primaryFile = destPath;
        } else if (bundle.artifacts.length === 1) {
          destPath = structuredDeliverablePath(root, route, artifact.path, {
            outDir,
            ...(input.label ? { label: input.label } : {}),
          });
          primaryFile = destPath;
        } else {
          destPath = join(publicationDir, artifact.path);
        }
        await writeFileAtomic(destPath, bytes);
        written.push(
          Object.freeze({
            path: destPath,
            relativePath: artifact.path,
            mimeType: artifact.mimeType,
            byteLength: artifact.byteLength,
            sha256: artifact.sha256,
          }),
        );
      }

      const manifestDir = isExplicitFile
        ? publicationDirectory(join(root, stateDir, "exports", createHash("sha256").update(explicitOutput!).digest("hex")), route, input.label)
        : outputDir;
      const manifestPath = join(manifestDir, "manifest.json");
      const manifestPayload = {
        ...bundle.manifest,
        route,
        renditions: written.map((a, idx) => ({
          ...bundle.manifest.artifacts[idx],
          path: a.path,
        })),
      };
      await writeFileAtomic(
        manifestPath,
        new TextEncoder().encode(`${JSON.stringify(manifestPayload, null, 2)}\n`),
      );

      let audioLoudness: ExportNodeMediaResult["audioLoudness"];
      if (input.review || input.includeAudioLoudness) {
        const movieTarget =
          written.find((a) => /\.(mp4|webm|mov|mkv)$/i.test(a.path))?.path ?? primaryFile;
        if (movieTarget && /\.(mp4|webm|mov|mkv)$/i.test(movieTarget)) {
          try {
            const metrics = await measureEncodedAudioLoudness(movieTarget, input.signal);
            if (metrics) {
              const mediaInfo =
                loaded.value.kind === "media"
                  ? resolveRuntimeTemplateInfo(loaded.value, {
                      ...(input.data ? { data: input.data as JsonObject } : {}),
                    })
                  : undefined;
              const audioTargets = cascading.audioTargets ?? effectiveConfig.defaults?.audio;
              const findings = evaluateAudioLoudness(metrics, {
                ...(audioTargets ?? {}),
                ...(mediaInfo && mediaInfo.duration > 0
                  ? { expectedDurationSeconds: mediaInfo.duration }
                  : {}),
              });
              audioLoudness = { metrics, findings };
            }
          } catch {
            input.signal?.throwIfAborted();
            // Loudness inspection is optional when the codec cannot decode the track.
          }
        }
      }

      let take: RememberedTake | undefined;
      if (input.recordTake !== false) {
        const mediaDef =
          loaded.value.kind === "media"
            ? loaded.value
            : loaded.value.media;
        const info = resolveRuntimeTemplateInfo(mediaDef, {
          ...(input.data ? { data: input.data as JsonObject } : {}),
        });
        const programHash = createHash("sha256").update(loaded.bundle.code).digest("hex");
        try {
          take = await captureTake({
            templatePath: loaded.source.templatePath,
            projectRoot: root,
            projectConfig: effectiveConfig,
            stateDir,
            preparedSource: loaded,
            description: {
              programHash,
              canvas: { width: info.width, height: info.height },
              fps: info.fps,
              duration: info.duration,
            },
            manifest: {
              renditions: written.map((a, idx) => ({
                sha256: a.sha256,
                path: a.path,
                mimeType: a.mimeType,
                coordinates: bundle.manifest.artifacts[idx]?.coordinates,
              })),
              runtime: { programDigest: bundle.manifest.programDigest },
            },
            publicationPath: manifestDir,
            ...(primaryFile ? { copyTo: primaryFile } : {}),
            ...(input.label ? { label: input.label } : {}),
          });
        } catch {
          take = undefined;
        }
      }

      return Object.freeze({
        route,
        source: loaded.source.relativePath,
        ...(primaryFile ? { file: primaryFile } : {}),
        outputDir,
        manifestPath,
        manifest: bundle.manifest,
        artifacts: Object.freeze(written),
        ...(audioLoudness ? { audioLoudness } : {}),
        ...(take
          ? {
              take: Object.freeze({
                id: take.id,
                directory: take.directory,
                ...(take.record.label ? { label: take.record.label } : {}),
              }),
            }
          : {}),
      });
    } finally {
      await bundle.dispose();
    }
  } finally {
    try {
      if (ownRuntime) await runtime.dispose();
    } finally {
      slotLease?.release();
    }
  }
}

export interface ExportNodeBatchInput extends Omit<ExportNodeMediaInput, "source" | "output" | "useRenderLock"> {
  /** Collection name (`"shorts"`), route prefix, glob (`"shorts/*"`), or explicit list of sources. */
  readonly selector?: string | readonly string[];
  /** Parallel exports within this batch (default: 1, sharing one warm runtime). */
  readonly concurrency?: number;
  readonly useRenderLock?: boolean;
}

export interface ExportNodeBatchResult {
  readonly count: number;
  readonly exports: readonly ExportNodeMediaResult[];
}

/**
 * Programmatically export a collection, glob, or list of sources reusing ONE warm
 * runtime and, when enabled, one cross-process native slot lease.
 */
export async function exportNodeBatch(
  input: ExportNodeBatchInput,
): Promise<ExportNodeBatchResult> {
  input.signal?.throwIfAborted();
  const root = normalizeProjectRoot(input.projectRoot);
  const effectiveConfig: SuperImgProjectConfig =
    input.projectConfig !== undefined
      ? input.projectConfig
      : (await loadProjectConfig(root)).config;

  const stateDir = input.stateDir ?? effectiveConfig.stateDir ?? ".superimg";
  const targets: string[] = Array.isArray(input.selector)
    ? [...input.selector]
    : selectMediaSources(
        root,
        typeof input.selector === "string" ? input.selector : undefined,
        { projectConfig: effectiveConfig },
      ).map((s) => s.entrypoint);

  if (targets.length === 0) {
    return Object.freeze({ count: 0, exports: Object.freeze([]) });
  }

  const publications = new Map<string, string>();
  for (const target of targets) {
    const source = resolveMediaSource(root, target, { projectConfig: effectiveConfig });
    const destination = publicationDirectory(resolve(root, input.outDir ?? effectiveConfig.outDir ?? "output"), source.route, input.label);
    const other = publications.get(destination);
    if (other) {
      throw new Error(`Batch sources ${other} and ${source.relativePath} share output directory ${destination}`);
    }
    publications.set(destination, source.relativePath);
  }

  const concurrency = input.concurrency ?? 1;
  if (!Number.isInteger(concurrency) || concurrency <= 0) throw new RangeError("concurrency must be a positive integer");
  const ownRuntime = input.runtime === undefined;
  const slotLease =
    !input.useRenderLock
      ? undefined
      : await acquireRenderSlot(root, {
          stateDir,
          ...(input.maxRenderSlots !== undefined ? { maxSlots: input.maxRenderSlots } : {}),
          ...(input.signal ? { signal: input.signal } : {}),
          ...(input.onLockWait ? { onWait: input.onLockWait } : {}),
        });

  const runtime = input.runtime ?? createRuntime(createNodeRuntimeAdapter());
  try {
    const results: ExportNodeMediaResult[] = new Array(targets.length);
    let cursor = 0;
    let failed = false;
    const worker = async (): Promise<void> => {
      while (!failed && cursor < targets.length) {
        const index = cursor++;
        input.signal?.throwIfAborted();
        results[index] = await exportNodeMedia({
          ...input,
          projectRoot: root,
          projectConfig: effectiveConfig,
          stateDir,
          source: targets[index]!,
          runtime,
          useRenderLock: false,
        });
      }
    };
    const workers = Array.from({ length: Math.min(concurrency, targets.length) }, () =>
      worker().catch((error: unknown) => {
        failed = true;
        throw error;
      }),
    );
    const outcomes = await Promise.allSettled(workers);
    const failure = outcomes.find((outcome) => outcome.status === "rejected");
    if (failure) throw failure.reason;
    return Object.freeze({ count: results.length, exports: Object.freeze(results) });
  } finally {
    try {
      if (ownRuntime) await runtime.dispose();
    } finally {
      slotLease?.release();
    }
  }
}
