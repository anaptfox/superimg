import { createHash } from "node:crypto";
import { resolve as resolvePath } from "node:path";
import {
  DEFAULT_CHECK_CACHE_RELATIVE_PATH,
  hashSourceGraphDetailed,
  loadCheckDiskCache,
  saveCheckDiskCache,
  type SourceGraphHashEntry,
} from "@superimg/node";
import {
  probeDirectorPhases,
  createPreparedStdlibForTemplate,
  resolveRuntimeTemplateInfo,
} from "@superimg/core";
import {
  check as runtimeCheck,
  exportMedia as runtimeExportMedia,
  inspect as runtimeInspect,
  type PreparedRuntimeReport,
} from "@superimg/core/runtime";
import {
  analyzeMediaSourceFindings,
  analyzeMediaSource,
  type MediaSourceAnalysisOptions,
} from "@superimg/core/source-analysis";
import type {
  ExportBundle,
  ExportOptions,
  ExportProgressEvent,
  ExportableMedia,
  CheckOptions,
  CheckReport,
  InspectOptions,
  InspectReport,
  JsonObject as SuperImgJsonObject,
  MediaValue,
  Runtime,
  RuntimeFinding,
} from "@superimg/types";
import {
  MEDIA_INTERACTION_IDS,
  MediaInteractionError,
  type MediaProjectCheckBatchEntryResult,
  type MediaProjectCheckBatchItemResult,
  type MediaSourceCheckInteractionInput,
  type MediaSourceCheckTimingsMs,
  type MediaSourceInspectInteractionInput,
  type MediaExportInteractionInput,
  type MediaInteractionHandlers,
  type MediaProjectDiscovery,
  type MediaSourceDescription,
} from "../contracts.js";
import {
  createMediaInteractionMount,
  MediaInteractionUncertainError,
  type CreateMediaInteractionMountOptions,
  type MediaInteractionMount,
} from "../mount.js";
import type {
  MediaInteractionProgressFailure,
  MediaInteractionProgressReporter,
  MediaInteractionProgressWork,
} from "../progress.js";
import { prepareNodeMediaAnalysis } from "./analysis.js";
import { compileNodeMediaArtifact } from "./artifact.js";
import {
  discoverMediaSources,
  normalizeProjectRoot,
  readMediaSource,
  resolveMediaSource,
  type ResolvedMediaSource,
} from "./discovery.js";
import {
  snapshotCollection,
} from "./provider.js";
import { publishPortableBundle } from "./publication.js";
import {
  compileNodeMediaSource,
  loadNodeMediaValue,
  resolveNodeMediaSourceAnalysis,
  type CompiledNodeMediaSource,
  type LoadedNodeMediaValue,
  type NodeMediaAuthoringOptions,
} from "./source.js";
import {
  createProjectMediaTargetRegistry,
  resolveMediaTargetPath,
  type MediaTargetRegistry,
} from "./targets.js";
import { createMemoryRasterStore, type MediaRasterStore } from "../rasters.js";
import { createNodeArrangeHandler } from "./arrange.js";
import { createNodeThumbnailHandler } from "./thumbnail.js";
import { createNodeNarrationService, type NodeNarrationOptions } from "./narration.js";
import { SpeechDispatchUncertainError } from "./speech/index.js";
import { writeNarrationReview } from "./narration-review.js";

export type NodeMediaExecutionOptions = Readonly<{
  signal?: AbortSignal;
  timeoutMs?: number;
  providerTimeoutMs?: number;
  /** @internal Require an exact browser-safe source projection before export. */
  expectedInputIdentity?: string;
  /** @internal Host-owned request snapshot. Never accepted from portable input. */
  preparedSource?: CompiledNodeMediaSource;
  /** @internal Exact materialized/configured value for this command's source. */
  preparedValue?: LoadedNodeMediaValue;
  /** @internal Native command-owned resolved selection; never portable input. */
  preparedReport?: PreparedRuntimeReport;
  /** @internal Synchronous host retention before export starts. Never wire input. */
  retainExportSource?: (source: LoadedNodeMediaValue) => void;
}>;

export type NodeMediaRuntimeExport = (
  runtime: Runtime,
  media: ExportableMedia,
  options: ExportOptions,
) => Promise<ExportBundle>;

export type NodeMediaRuntimeCheck = (
  runtime: Runtime,
  media: MediaValue,
  options?: CheckOptions,
  prepared?: PreparedRuntimeReport,
) => Promise<CheckReport>;

export type NodeMediaRuntimeInspect = (
  runtime: Runtime,
  media: MediaValue,
  options?: InspectOptions,
  prepared?: PreparedRuntimeReport,
) => Promise<InspectReport>;

export type CreateNodeMediaInteractionMountOptions<Context> = Omit<
  CreateMediaInteractionMountOptions<Context>,
  "handlers"
> & NodeMediaAuthoringOptions & Readonly<{
  projectRoot: string;
  /** Explicit host-owned runtime. The interaction mount never disposes it. */
  runtime: Runtime;
  executionOptions?(context: Context): NodeMediaExecutionOptions;
  producerVersion?: string;
  /** Host-owned logical target registry. Absolute paths never enter contracts. */
  targets?: MediaTargetRegistry<Context>;
  /** Focused test seam; production callers use the value runtime kernel. */
  exportMedia?: NodeMediaRuntimeExport;
  /** Focused test seams; production callers use the value runtime kernel. */
  check?: NodeMediaRuntimeCheck;
  inspect?: NodeMediaRuntimeInspect;
  /** Focused test seam; production callers use publishPortableBundle. */
  publishBundle?: typeof publishPortableBundle;
  /** Host-owned decoded pixels. The thumbnail guest never decodes formats. */
  rasters?: MediaRasterStore;
  narration?: NodeNarrationOptions;
}>;

export function createNodeMediaInteractionMount<Context>(
  options: CreateNodeMediaInteractionMountOptions<Context>,
): MediaInteractionMount<Context> {
  const projectRoot = normalizeProjectRoot(options.projectRoot);
  const exportMedia = options.exportMedia ?? runtimeExportMedia;
  const check = options.check ?? runtimeCheck;
  const inspect = options.inspect ?? runtimeInspect;
  const publishBundle = options.publishBundle ?? publishPortableBundle;
  const targets = options.targets ?? createProjectMediaTargetRegistry<Context>(projectRoot);
  const sourceAnalysis = resolveNodeMediaSourceAnalysis(options);
  const narration = createNodeNarrationService(options.narration);
  const execution = (context: Context): NodeMediaExecutionOptions =>
    options.executionOptions?.(context) ?? {};
  // Session-scoped compiled module cache keyed by templatePath + OXC graphHash.
  const compiledCache = new Map<string, { graphHash: string; compiled: CompiledNodeMediaSource }>();

  async function compileCached(
    source: ResolvedMediaSource,
    opts: Readonly<{
      preparedSource?: CompiledNodeMediaSource;
      signal?: AbortSignal;
      graph?: SourceGraphHashEntry;
    }>,
  ): Promise<{ compiled: CompiledNodeMediaSource; graphHash?: string; hashMs: number; compileMs: number }> {
    if (opts.preparedSource !== undefined) {
      return { compiled: opts.preparedSource, hashMs: 0, compileMs: 0 };
    }
    const hashStart = performance.now();
    let graph = opts.graph;
    if (graph === undefined) {
      try {
        const map = await hashSourceGraphDetailed(projectRoot, [source.relativePath]);
        graph = map.get(source.relativePath);
      } catch { /* A graph that could not be computed is compiled without caching. */ }
    }
    const graphHash = graph?.cacheable === false ? undefined : graph?.graphHash;
    const hashMs = Math.round((performance.now() - hashStart) * 100) / 100;
    if (graphHash !== undefined) {
      const hit = compiledCache.get(source.templatePath);
      if (hit && hit.graphHash === graphHash) {
        return { compiled: hit.compiled, graphHash, hashMs, compileMs: 0 };
      }
    }
    const compileStart = performance.now();
    const compiled = await compileNodeMediaSource(projectRoot, source, {
      ...(opts.signal === undefined ? {} : { signal: opts.signal }),
      ...(sourceAnalysis === undefined ? {} : { sourceAnalysis }),
      ...(options.authoringFacades === undefined ? {} : { authoringFacades: options.authoringFacades }),
    });
    const compileMs = Math.round((performance.now() - compileStart) * 100) / 100;
    if (graphHash !== undefined) {
      compiledCache.set(source.templatePath, { graphHash, compiled });
    }
    return { compiled, ...(graphHash === undefined ? {} : { graphHash }), hashMs, compileMs };
  }

  async function narrationEffect<T>(work: () => Promise<T>): Promise<T> {
    try { return await work(); }
    catch (error) {
      if (error instanceof SpeechDispatchUncertainError) throw new MediaInteractionUncertainError(error.message, { cause: error });
      throw error;
    }
  }

  const handlers: MediaInteractionHandlers<Context> = {
    async narrationReview({ input, context }) {
      const resolution = await targets.resolve({ kind: "artifact", targetId: input.target.targetId, context });
      const path = resolveMediaTargetPath(resolution, input.target.artifactId);
      const signal = boundedSignal(execution(context));
      const report = await writeNarrationReview(path, {
        ...(signal ? { signal } : {}),
        ...(input.encodedArtifactId === undefined ? {} : { encodedPath: resolveMediaTargetPath(resolution, input.encodedArtifactId) }),
      });
      return JSON.parse(JSON.stringify({ ...report, target: input.target }));
    },
    async speechVoices({ input, context }) {
      return narration.voices(input.provider, boundedSignal(execution(context)));
    },
    async speechSynthesize({ input, context }) {
      const resolution = await targets.resolve({ kind: "artifact", targetId: input.target.targetId, context });
      const path = resolveMediaTargetPath(resolution, input.target.artifactId);
      const signal = boundedSignal(execution(context));
      const result = await narrationEffect(() => narration.synthesize(input.provider, input.request, path, {
        ...(signal === undefined ? {} : { signal }), ...(input.refresh ? { refresh: true } : {}),
      }));
      return { ...result, target: { ...input.target } };
    },
    async narrationPrepare({ input, context, progress }) {
      const resolution = await targets.resolve({ kind: "artifact", targetId: input.target.targetId, context });
      const path = resolveMediaTargetPath(resolution, input.target.artifactId);
      const signal = boundedSignal(execution(context));
      const result = await narrationEffect(() => narration.prepare(input.recipe, path, {
        ...(signal === undefined ? {} : { signal }), ...(input.refresh ? { refresh: true } : {}),
        ...(input.preview ? { preview: true } : {}), ...(progress ? { progress } : {}),
      }));
      return { ...result, target: { ...input.target } };
    },
    async discover() {
      const { loadProjectConfig } = await import("@superimg/node/config");
      const loaded = await loadProjectConfig(projectRoot);
      const discoverOpts = {
        ...(loaded.config.mediaDir ? { mediaDir: loaded.config.mediaDir } : {}),
        ...(loaded.config.ignore ? { ignore: loaded.config.ignore } : {}),
      };
      return discoverProject(projectRoot, sourceAnalysis, discoverOpts);
    },
    async checkBatch({ input, context }) {
      const batchStart = performance.now();
      const interaction = execution(context);
      const signal = boundedSignal(interaction);
      throwIfAborted(signal);

      const defaultRenderedLayout = input.renderedLayout === true;
      const defaultCraft = input.craft === true;
      const concurrency = Math.max(
        1,
        Math.min(
          32,
          input.concurrency ?? (defaultRenderedLayout ? 4 : 8),
        ),
      );

      // Compute all source graph hashes up front in one fast OXC pass.
      const hashStart = performance.now();
      const uniqueSources = [...new Set(input.sources.map((item) => item.source))];
      const graphOptions = input.cacheSalt === undefined ? {} : { salt: input.cacheSalt };
      // One unresolvable source must not disable graph hashing for the rest.
      const graphHashes = await hashSourceGraphDetailed(projectRoot, uniqueSources, graphOptions).catch(async () => {
        const merged = new Map<string, SourceGraphHashEntry>();
        for (const requested of uniqueSources) {
          const one = await hashSourceGraphDetailed(projectRoot, [requested], graphOptions).catch(() => undefined);
          const entry = one?.get(requested);
          if (entry) merged.set(requested, entry);
        }
        return merged;
      });
      const hashMs = Math.round((performance.now() - hashStart) * 100) / 100;

      const cachePath = input.cache === true
        ? resolvePath(projectRoot, DEFAULT_CHECK_CACHE_RELATIVE_PATH)
        : typeof input.cache === "string"
          ? resolvePath(projectRoot, input.cache)
          : undefined;
      const diskCache = cachePath ? loadCheckDiskCache<MediaProjectCheckBatchItemResult>(cachePath) : undefined;
      let cacheDirty = false;

      const results = new Array<MediaProjectCheckBatchItemResult>(input.sources.length);
      let nextIndex = 0;

      const runWorker = async (): Promise<void> => {
        while (true) {
          throwIfAborted(signal);
          const idx = nextIndex++;
          if (idx >= input.sources.length) return;
          const item = input.sources[idx]!;
          const itemStart = performance.now();
          const snapshotDigest = item.snapshot?.snapshotDigest;
          const identity = {
            index: idx,
            requested: item.source,
            ...(snapshotDigest === undefined ? {} : { snapshotDigest }),
          };
          let source: ReturnType<typeof resolveMediaSource>;
          try {
            source = resolveMediaSource(projectRoot, item.source);
          } catch (error) {
            results[idx] = batchItemFailure(identity, item.source, item.source, error, itemStart);
            continue;
          }
          const renderedLayout = item.renderedLayout ?? defaultRenderedLayout;
          const craft = item.craft ?? defaultCraft;
          const at = item.at ?? "auto";
          const graph = graphHashes.get(item.source);
          const graphHash = graph?.cacheable === false ? undefined : graph?.graphHash;
          const cacheKey = graphHash
            ? JSON.stringify([
                source.relativePath,
                renderedLayout,
                craft,
                at,
                item.variantId ?? null,
                item.editionId ?? null,
                item.entryId ?? null,
                item.entryIds ?? null,
                snapshotDigest ?? null,
                item.data === undefined
                  ? null
                  : createHash("sha256").update(canonicalJson(item.data)).digest("hex"),
                input.cacheSalt ?? null,
              ])
            : undefined;

          if (diskCache && cacheKey && graphHash) {
            const cachedEntry = diskCache.entries[cacheKey];
            if (cachedEntry && cachedEntry.graphHash === graphHash) {
              results[idx] = Object.freeze({
                ...cachedEntry.result,
                ...identity,
                cached: true,
                timingsMs: { hash: 0, total: Math.round((performance.now() - itemStart) * 100) / 100 },
              });
              continue;
            }
          }

          try {

          const { compiled, compileMs } = await compileCached(source, {
            ...(signal === undefined ? {} : { signal }),
            ...(graph === undefined ? {} : { graph }),
          });
          const prepared = await prepareNodeMediaAnalysis(projectRoot, source, {
            preparedSource: compiled,
            ...(item.snapshot === undefined ? {} : { snapshot: item.snapshot }),
            ...(signal === undefined ? {} : { signal }),
            ...(sourceAnalysis === undefined ? {} : { sourceAnalysis }),
            ...(options.authoringFacades === undefined ? {} : { authoringFacades: options.authoringFacades }),
          });

          const checkStart = performance.now();
          const entryTargets = item.entryIds && item.entryIds.length > 0
            ? item.entryIds
            : [item.entryId];
          const allFindings: RuntimeFinding[] = [];
          const coverages: NonNullable<CheckReport["coverage"]>[] = [];
          const entries: MediaProjectCheckBatchEntryResult[] = [];
          let ok = true;
          let programDigest: string | null = null;

          for (const entryId of entryTargets) {
            const report = mergeSourceCheckFindings(
              await check(
                options.runtime,
                prepared.value,
                checkOptions(
                  {
                    source: item.source,
                    ...(item.data === undefined ? {} : { data: item.data }),
                    ...(entryId === undefined ? {} : { entryId }),
                    ...(item.variantId === undefined ? {} : { variantId: item.variantId }),
                    ...(item.editionId === undefined ? {} : { editionId: item.editionId }),
                    ...(item.snapshot === undefined ? {} : { snapshot: item.snapshot }),
                    at,
                    renderedLayout,
                    craft,
                  },
                  signal,
                ),
              ),
              prepared.compiled.sourceText,
              prepared.value,
            );
            ok = ok && report.ok;
            programDigest ??= report.programDigest;
            allFindings.push(...report.findings);
            if (report.coverage) coverages.push(report.coverage);
            if (entryId !== undefined) {
              entries.push(Object.freeze({
                entryId,
                ok: report.ok,
                programDigest: report.programDigest,
                findings: report.findings,
                ...(report.coverage ? { coverage: report.coverage } : {}),
              }));
            }
          }

          const checkElapsedMs = Math.round((performance.now() - checkStart) * 100) / 100;
          const totalMs = Math.round((performance.now() - itemStart) * 100) / 100;
          const timingsMs: MediaSourceCheckTimingsMs = {
            compile: compileMs,
            ...(renderedLayout ? { browserLayout: checkElapsedMs } : { staticCheck: checkElapsedMs }),
            total: totalMs,
          };
          const mergedCoverage = coverages.length === 1
            ? coverages[0]
            : coverages.length > 1
              ? {
                  samples: coverages.flatMap((c) => [...c.samples]),
                  checks: coverages.flatMap((c) => [...c.checks]),
                  geometry: coverages.reduce(
                    (sum, c) => ({
                      sourceEstimatedNodes: sum.sourceEstimatedNodes + c.geometry.sourceEstimatedNodes,
                      fontMeasuredNodes: sum.fontMeasuredNodes + c.geometry.fontMeasuredNodes,
                      browserMeasuredNodes: sum.browserMeasuredNodes + c.geometry.browserMeasuredNodes,
                      opaqueRegions: sum.opaqueRegions + c.geometry.opaqueRegions,
                      browserOpaqueRegions: sum.browserOpaqueRegions + (c.geometry.browserOpaqueRegions ?? 0),
                    }),
                    { sourceEstimatedNodes: 0, fontMeasuredNodes: 0, browserMeasuredNodes: 0, opaqueRegions: 0, browserOpaqueRegions: 0 },
                  ),
                  unsupported: [...new Set(coverages.flatMap((c) => [...c.unsupported]))],
                  ...(coverages.some((c) => c.approximateFonts?.length)
                    ? { approximateFonts: [...new Set(coverages.flatMap((c) => c.approximateFonts ?? []))] }
                    : {}),
                  ...(coverages.some((c) => (c.unverifiedTextPaintNodes ?? 0) > 0)
                    ? { unverifiedTextPaintNodes: coverages.reduce((sum, c) => sum + (c.unverifiedTextPaintNodes ?? 0), 0) }
                    : {}),
                  visual: "unreviewed" as const,
                }
              : undefined;

          // Environment failures (unavailable layout host) describe this machine, not the source.
          const cacheable = graphHash !== undefined
            && !allFindings.some((finding) => ENVIRONMENT_FINDING_CODES.has(finding.code));
          const itemResult: MediaProjectCheckBatchItemResult = Object.freeze({
            ...identity,
            sourceId: source.sourceId,
            relativePath: source.relativePath,
            ok,
            programDigest,
            programHash: programHash(prepared.compiled),
            ...(graphHash === undefined ? {} : { graphHash }),
            cached: false,
            cacheable,
            findings: allFindings,
            ...(mergedCoverage === undefined ? {} : { coverage: mergedCoverage }),
            ...(entries.length === 0 ? {} : { entries: Object.freeze(entries) }),
            timingsMs,
          });
          results[idx] = itemResult;

          if (diskCache && cacheKey && graphHash && cacheable) {
            diskCache.entries[cacheKey] = { graphHash, result: itemResult };
            cacheDirty = true;
          }
          } catch (error) {
            if (signal?.aborted) throw error;
            results[idx] = batchItemFailure(identity, source.sourceId, source.relativePath, error, itemStart);
          }
        }
      };

      const workerCount = Math.min(concurrency, Math.max(1, input.sources.length));
      await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
      if (diskCache && cachePath && cacheDirty) {
        saveCheckDiskCache(cachePath, diskCache);
      }

      return Object.freeze({
        schemaVersion: 0,
        kind: "media-project-check-batch",
        ok: results.every((r) => r.ok),
        results,
        timingsMs: {
          hash: hashMs,
          total: Math.round((performance.now() - batchStart) * 100) / 100,
        },
      });
    },
    async describe({ input, context }) {
      const interaction = execution(context);
      throwIfAborted(interaction.signal);
      const source = resolveMediaSource(projectRoot, input.source);
      const { compiled: loaded } = await compileCached(source, {
        ...(interaction.preparedSource === undefined ? {} : { preparedSource: interaction.preparedSource }),
        ...(interaction.signal === undefined ? {} : { signal: interaction.signal }),
      });
      throwIfAborted(interaction.signal);
      return describeSource(source, loaded);
    },
    async check({ input, context }) {
      const totalStart = performance.now();
      const interaction = execution(context);
      const signal = boundedSignal(interaction);
      throwIfAborted(signal);
      const source = resolveMediaSource(projectRoot, input.source);
      const { compiled, hashMs, compileMs } = interaction.preparedValue !== undefined
        ? { compiled: interaction.preparedValue, hashMs: 0, compileMs: 0 }
        : await compileCached(source, {
            ...(interaction.preparedSource === undefined ? {} : { preparedSource: interaction.preparedSource }),
            ...(signal === undefined ? {} : { signal }),
          });
      const prepared = await prepareNodeMediaAnalysis(projectRoot, source, {
        preparedSource: compiled,
        ...(interaction.preparedValue === undefined ? {} : { loaded: interaction.preparedValue }),
        ...(input.snapshot === undefined ? {} : { snapshot: input.snapshot }),
        ...(signal === undefined ? {} : { signal }),
        ...(sourceAnalysis === undefined
          ? {}
          : { sourceAnalysis }),
        ...(options.authoringFacades === undefined
          ? {}
          : { authoringFacades: options.authoringFacades }),
      });
      const checkStart = performance.now();
      const report = mergeSourceCheckFindings(
        await check(options.runtime, prepared.value, checkOptions(input, signal), interaction.preparedReport),
        prepared.compiled.sourceText,
        prepared.value,
      );
      const checkElapsedMs = Math.round((performance.now() - checkStart) * 100) / 100;
      const totalMs = Math.round((performance.now() - totalStart) * 100) / 100;
      return Object.freeze({
        schemaVersion: 0,
        kind: "media-source-check",
        sourceId: source.sourceId,
        relativePath: source.relativePath,
        programHash: programHash(prepared.compiled),
        report,
        timingsMs: {
          hash: hashMs,
          compile: compileMs,
          ...(input.renderedLayout === true ? { browserLayout: checkElapsedMs } : { staticCheck: checkElapsedMs }),
          total: totalMs,
        },
      });
    },
    async inspect({ input, context }) {
      const interaction = execution(context);
      const signal = boundedSignal(interaction);
      throwIfAborted(signal);
      const source = resolveMediaSource(projectRoot, input.source);
      const { compiled } = interaction.preparedValue !== undefined
        ? { compiled: interaction.preparedValue }
        : await compileCached(source, {
            ...(interaction.preparedSource === undefined ? {} : { preparedSource: interaction.preparedSource }),
            ...(signal === undefined ? {} : { signal }),
          });
      const prepared = await prepareNodeMediaAnalysis(projectRoot, source, {
        preparedSource: compiled,
        ...(interaction.preparedValue === undefined ? {} : { loaded: interaction.preparedValue }),
        ...(input.snapshot === undefined ? {} : { snapshot: input.snapshot }),
        ...(signal === undefined ? {} : { signal }),
        ...(sourceAnalysis === undefined
          ? {}
          : { sourceAnalysis }),
        ...(options.authoringFacades === undefined
          ? {}
          : { authoringFacades: options.authoringFacades }),
      });
      const report = mergeSourceInspectFindings(
        await inspect(options.runtime, prepared.value, inspectOptions(input, signal), interaction.preparedReport),
        prepared.compiled.sourceText,
        prepared.value,
      );
      return Object.freeze({
        schemaVersion: 0,
        kind: "media-source-inspection",
        sourceId: source.sourceId,
        relativePath: source.relativePath,
        programHash: programHash(prepared.compiled),
        report,
      });
    },
    async snapshot({ input, context }) {
      const interaction = execution(context);
      throwIfAborted(interaction.signal);
      const source = resolveMediaSource(projectRoot, input.source);
      const descriptor = analyzeMediaSource(
        readMediaSource(source),
        source.templatePath,
        sourceAnalysis,
      );
      if (descriptor.kind !== "collection") {
        throw new Error(`Collection snapshot requires a collection source: ${source.relativePath}`);
      }
      return snapshotCollection(descriptor, source, projectRoot, {
        ...(interaction.signal === undefined ? {} : { signal: interaction.signal }),
        ...(interaction.providerTimeoutMs === undefined
          ? {}
          : { timeoutMs: interaction.providerTimeoutMs }),
      });
    },
    thumbnail: createNodeThumbnailHandler(options.rasters ?? createMemoryRasterStore()),
    arrange: createNodeArrangeHandler<Context>({ runtime: options.runtime, exportMedia }),
    async compile({ input, context }) {
      const interaction = execution(context);
      const signal = boundedSignal(interaction);
      return compileNodeMediaArtifact({
        projectRoot,
        input,
        context,
        targets,
        ...(signal === undefined ? {} : { signal }),
        ...(sourceAnalysis === undefined
          ? {}
          : { sourceAnalysis }),
        ...(options.authoringFacades === undefined
          ? {}
          : { authoringFacades: options.authoringFacades }),
      });
    },
    async export({ input, context, progress }) {
      const interaction = execution(context);
      const signal = boundedSignal(interaction);
      throwIfAborted(signal);
      rejectUnsupportedHostOverrides(input);
      const source = resolveMediaSource(projectRoot, input.source);
      const loaded = await observeStage({
        ...(progress === undefined ? {} : { progress }),
        stageId: "source.resolve",
        ...(signal === undefined ? {} : { signal }),
        startWork: { unit: "items", completed: 0 },
        successWork: { unit: "items", completed: 1 },
        run: () => loadNodeMediaValue(projectRoot, source, {
          ...(interaction.preparedSource === undefined ? {} : { preparedSource: interaction.preparedSource }),
          ...(signal === undefined ? {} : { signal }),
          ...(interaction.providerTimeoutMs === undefined
            ? {}
            : { providerTimeoutMs: interaction.providerTimeoutMs }),
          ...(input.snapshot === undefined ? {} : { snapshot: input.snapshot }),
          ...(sourceAnalysis === undefined
            ? {}
            : { sourceAnalysis }),
          ...(options.authoringFacades === undefined
            ? {}
            : { authoringFacades: options.authoringFacades }),
        }),
      });
      if (interaction.expectedInputIdentity !== undefined) {
        const actualInputIdentity = loaded.bundle.inputIdentity ?? createHash("sha256").update(loaded.bundle.code).digest("hex");
        if (actualInputIdentity !== interaction.expectedInputIdentity) {
          throw Object.assign(new Error("Collection source changed after preview selection; refresh the snapshot before export."), {
            code: "COLLECTION_SOURCE_CHANGED",
            expectedInputIdentity: interaction.expectedInputIdentity,
            actualInputIdentity,
          });
        }
      }
      if (loaded.compiled.interactive) {
        throw new Error("Interactive media cannot be exported by the deterministic runtime");
      }
      const snapshot = loaded.snapshot;
      const media = loaded.value as ExportableMedia;

      const runtimeOptions: ExportOptions = {
        for: input.destinations,
        ...(input.entryIds === undefined ? {} : { entryIds: input.entryIds }),
        ...(input.variantIds === undefined ? {} : { variantIds: input.variantIds }),
        ...(input.editionIds === undefined ? {} : { editionIds: input.editionIds }),
        ...(input.encoding === undefined ? {} : { encoding: input.encoding }),
        ...(input.stillFrame?.kind === "at"
          ? { at: input.stillFrame.at as NonNullable<ExportOptions["at"]> }
          : {}),
        providers: "skip",
        ...(signal === undefined ? {} : { signal }),
        ...(progress === undefined
          ? {}
          : {
              onProgress: (event: ExportProgressEvent) =>
                reportRuntimeExportProgress(progress, source.sourceId, event),
            }),
      };
      interaction.retainExportSource?.(loaded);
      const bundle = await exportMedia(options.runtime, media, runtimeOptions);
      try {
        const artifactCount = bundle.artifacts.length;
        return await observeStage({
          ...(progress === undefined ? {} : { progress }),
          stageId: "publication.commit",
          ...(signal === undefined ? {} : { signal }),
          startWork: { unit: "items", completed: 0, total: artifactCount },
          successWork: {
            unit: "items",
            completed: artifactCount,
            total: artifactCount,
          },
          run: async () => {
            const target = await targets.resolve({
              kind: "publication",
              targetId: input.publication.targetId,
              context,
            });
            const finalPath = resolveMediaTargetPath(
              target,
              input.publication.publicationId,
            );
            let commitStarted = false;
            try {
              return await publishBundle({
                bundle,
                finalPath,
                targetId: input.publication.targetId,
                publicationId: input.publication.publicationId,
                sourceId: source.sourceId,
                request: input,
                ...(snapshot === undefined ? {} : { snapshot }),
                producerVersion: options.producerVersion ?? "0.1.0",
                onCommitStart: () => {
                  commitStarted = true;
                },
                ...(signal === undefined ? {} : { signal }),
              });
            } catch (error) {
              if (commitStarted) {
                if (error instanceof MediaInteractionUncertainError) throw error;
                const detail = errorMessage(error);
                throw new MediaInteractionUncertainError(
                  detail.length > 0
                    ? `Publication commit outcome uncertain: ${detail}`
                    : "Publication commit outcome uncertain",
                  { cause: error },
                );
              }
              throw error;
            }
          },
        });
      } finally {
        await bundle.dispose();
      }
    },
  };

  return createMediaInteractionMount({
    handlers,
    ...(options.progress === undefined ? {} : { progress: options.progress }),
  });
}

/** Key-order-independent JSON so `{a,b}` and `{b,a}` share one cache entry. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().filter((key) => record[key] !== undefined).map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
}

const ENVIRONMENT_FINDING_CODES: ReadonlySet<string> = new Set(["BROWSER_NOT_INSTALLED", "RENDERED_LAYOUT_FAILED"]);

function batchItemFailure(
  identity: Readonly<{ index: number; requested: string; snapshotDigest?: string }>,
  sourceId: string,
  relativePath: string,
  cause: unknown,
  itemStart: number,
): MediaProjectCheckBatchItemResult {
  return Object.freeze({
    ...identity,
    sourceId,
    relativePath,
    ok: false,
    programDigest: null,
    cached: false,
    cacheable: false,
    findings: [],
    error: Object.freeze({
      code: errorCode(cause) ?? "SOURCE_CHECK_FAILED",
      message: cause instanceof Error ? cause.message : String(cause),
    }),
    timingsMs: { total: Math.round((performance.now() - itemStart) * 100) / 100 },
  });
}

function discoverProject(
  projectRoot: string,
  sourceAnalysis?: MediaSourceAnalysisOptions,
  options?: import("./discovery.js").DiscoverMediaOptions,
): MediaProjectDiscovery {
  return Object.freeze({
    schemaVersion: 0,
    kind: "media-project-discovery",
    sources: discoverMediaSources(projectRoot, options).map((source) => {
      const descriptor = analyzeMediaSource(
        readMediaSource({
          templatePath: source.entrypoint,
        }),
        source.entrypoint,
        sourceAnalysis,
      );
      return Object.freeze({
        sourceId: source.name,
        relativePath: source.relativePath,
        sourceKind: descriptor.kind === "collection" ? "collection" : "media-module",
      });
    }),
  });
}

type LoadedSource = CompiledNodeMediaSource;

async function describeSource(
  source: ResolvedMediaSource,
  loaded: LoadedSource,
): Promise<MediaSourceDescription> {
  const programHash = createHash("sha256").update(loaded.bundle.code).digest("hex");
  if (loaded.compiled.interactive) {
    return {
      schemaVersion: 0,
      kind: "media-source-description",
      sourceId: source.sourceId,
      relativePath: source.relativePath,
      sourceKind: "interactive",
      programHash,
      animated: true,
      canvas: {
        width: loaded.compiled.interactive.size?.width ?? 1920,
        height: loaded.compiled.interactive.size?.height ?? 1080,
      },
      fps: 1,
      duration: 1,
      totalFrames: 1,
      temporal: "interactive",
      fonts: [],
      phases: [],
      editions: [],
      variantIds: [],
      editionIds: ["default"],
    };
  }
  const media = loaded.compiled.media!;
  const runtime = resolveRuntimeTemplateInfo(media);
  const phases = runtime.isAnimated
    ? probeDirectorPhases(media, {
        preparedStdlib: await createPreparedStdlibForTemplate(media),
        fps: runtime.fps,
        durationSeconds: runtime.duration,
        width: runtime.width,
        height: runtime.height,
        data: runtime.data,
      }) ?? []
    : [];
  return {
    schemaVersion: 0,
    kind: "media-source-description",
    sourceId: source.sourceId,
    relativePath: source.relativePath,
    sourceKind: loaded.descriptor.kind === "collection" ? "collection" : "media",
    programHash,
    media: media.media,
    medium: media.medium,
    animated: media.animated,
    canvas: { width: runtime.width, height: runtime.height },
    fps: runtime.fps,
    duration: runtime.duration,
    totalFrames: runtime.totalFrames,
    temporal: runtime.isAnimated ? media.config?.temporal ?? "once" : "static",
    fonts: [...runtime.fonts],
    phases: phases.map((phase) => ({
      name: phase.name,
      start: phase.start,
      end: phase.end,
      startSeconds: phase.start * runtime.duration,
      endSeconds: phase.end * runtime.duration,
    })),
    editions: Object.entries(media.editions ?? {}).map(([id, edition]) => ({
      id,
      width: edition.size.width,
      height: edition.size.height,
    })),
    ...(loaded.descriptor.kind === "collection"
      ? { collectionEntries: loaded.descriptor.entries.kind }
      : {}),
    variantIds: Object.keys(media.variants ?? {}).sort(),
    editionIds: ["default", ...Object.keys(media.editions ?? {}).sort()],
  };
}

function rejectUnsupportedHostOverrides(input: MediaExportInteractionInput): void {
  if (input.rasterizer === "blitz") {
    throw new MediaInteractionError(
      "INVALID_INPUT",
      "media.export.input.rasterizer",
      "The initialized value runtime, not an interaction input, selects rasterizers",
    );
  }
  if (input.debugHtml === true) {
    throw new MediaInteractionError(
      "INVALID_INPUT",
      "media.export.input.debugHtml",
      "Debug HTML artifacts are unavailable from the portable runtime bundle",
    );
  }
}

function checkOptions(
  input: MediaSourceCheckInteractionInput,
  signal: AbortSignal | undefined,
): CheckOptions {
  return {
    providers: "skip",
    ...(input.data === undefined
      ? {}
      : { data: input.data as unknown as SuperImgJsonObject }),
    ...(input.entryId === undefined ? {} : { entryId: input.entryId }),
    ...(input.variantId === undefined ? {} : { variantId: input.variantId }),
    ...(input.editionId === undefined ? {} : { editionId: input.editionId }),
    ...(input.at === undefined ? {} : { at: input.at as NonNullable<CheckOptions["at"]> }),
    ...(input.renderedLayout === undefined ? {} : { renderedLayout: input.renderedLayout }),
    ...(input.craft === undefined ? {} : { craft: input.craft }),
    ...(signal === undefined ? {} : { signal }),
  };
}

function inspectOptions(
  input: MediaSourceInspectInteractionInput,
  signal: AbortSignal | undefined,
): InspectOptions {
  return {
    providers: "skip",
    ...(input.data === undefined
      ? {}
      : { data: input.data as unknown as SuperImgJsonObject }),
    ...(input.entryId === undefined ? {} : { entryId: input.entryId }),
    ...(input.variantId === undefined ? {} : { variantId: input.variantId }),
    ...(input.editionId === undefined ? {} : { editionId: input.editionId }),
    ...(input.at === undefined ? {} : { at: input.at as NonNullable<InspectOptions["at"]> }),
    ...(input.renderedLayout === undefined ? {} : { renderedLayout: input.renderedLayout }),
    ...(input.includeIR === undefined ? {} : { includeIR: input.includeIR }),
    ...(signal === undefined ? {} : { signal }),
  };
}

function programHash(loaded: CompiledNodeMediaSource): string {
  return createHash("sha256").update(loaded.bundle.code).digest("hex");
}

function sourceFindings(source: string, value: MediaValue): readonly RuntimeFinding[] {
  // A loaded definition knows the helper defaults and survives import aliases.
  // Do not reclassify it using an fps/duration regex over source text.
  const isAnimated = value.kind === "interactive" ? true
    : value.kind === "collection" ? value.media.animated : value.animated;
  return analyzeMediaSourceFindings(source, { isAnimated });
}

function mergeSourceCheckFindings(report: CheckReport, source: string, value: MediaValue): CheckReport {
  const findings = mergeFindings(report.findings, sourceFindings(source, value));
  return Object.freeze({
    ...report,
    ok: report.ok && findings.every((finding) => finding.severity !== "error"),
    findings,
  });
}

function mergeSourceInspectFindings(report: InspectReport, source: string, value: MediaValue): InspectReport {
  return Object.freeze({
    ...report,
    findings: mergeFindings(report.findings, sourceFindings(source, value)),
  });
}

function mergeFindings(
  runtime: readonly RuntimeFinding[],
  source: readonly RuntimeFinding[],
): readonly RuntimeFinding[] {
  const seen = new Set(runtime.map((finding) => `${finding.code}\0${finding.message}`));
  return Object.freeze([
    ...runtime,
    ...source.filter((finding) => {
      const key = `${finding.code}\0${finding.message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
  ]);
}

function boundedSignal(options: NodeMediaExecutionOptions): AbortSignal | undefined {
  const timeout = options.timeoutMs === undefined
    ? undefined
    : AbortSignal.timeout(options.timeoutMs);
  if (!options.signal) return timeout;
  return timeout === undefined ? options.signal : AbortSignal.any([options.signal, timeout]);
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return;
  throw normalizeCancellationError(signal.reason, signal);
}

async function reportRuntimeExportProgress(
  progress: MediaInteractionProgressReporter,
  sourceId: string,
  event: ExportProgressEvent,
): Promise<void> {
  const subject = event.item === undefined
    ? { kind: "stage" as const, stageId: event.stageId }
    : {
        kind: "item" as const,
        stageId: event.stageId,
        item: {
          itemId: event.item.itemId,
          kind: event.item.kind,
          sourceId,
          ...(event.item.entryId === undefined
            ? {}
            : { entryId: event.item.entryId }),
          variantId: event.item.variantId,
          editionId: event.item.editionId,
          renditionId: event.item.renditionId,
        },
      };
  const base = {
    subject,
    ...(event.work === undefined ? {} : { work: event.work }),
  };
  if (event.state === "failed") {
    const error = event.error ?? {
      code: "RUNTIME_EXPORT_FAILED",
      message: "The runtime export failed",
    };
    await progress.report({
      ...base,
      state: "failed",
      error: {
        code: error.code ?? "RUNTIME_EXPORT_FAILED",
        path: event.stageId,
        message: error.message,
      },
    });
  } else if (event.state === "cancelled") {
    await progress.report({
      ...base,
      state: "cancelled",
      ...(event.reason === undefined ? {} : { reason: event.reason }),
    });
  } else {
    await progress.report({ ...base, state: event.state });
  }
}

async function observeStage<Value>(options: Readonly<{
  progress?: MediaInteractionProgressReporter;
  stageId: string;
  signal?: AbortSignal;
  startWork?: MediaInteractionProgressWork;
  successWork?: MediaInteractionProgressWork;
  run(): Promise<Value>;
}>): Promise<Value> {
  if (options.progress === undefined) return options.run();
  const subject = { kind: "stage" as const, stageId: options.stageId };
  await options.progress.report({
    subject,
    state: "started",
    ...(options.startWork === undefined ? {} : { work: options.startWork }),
  });
  try {
    const value = await options.run();
    await options.progress.report({
      subject,
      state: "succeeded",
      ...(options.successWork === undefined ? {} : { work: options.successWork }),
    });
    return value;
  } catch (cause) {
    const normalized = normalizeCancellationError(cause, options.signal);
    if (normalized instanceof MediaInteractionUncertainError) {
      await options.progress.report({
        subject,
        state: "uncertain",
        reason: normalized.reason,
      });
    } else if (isCancellationError(normalized)) {
      const reason = errorMessage(normalized);
      await options.progress.report({
        subject,
        state: "cancelled",
        ...(reason.length === 0 ? {} : { reason }),
      });
    } else {
      await options.progress.report({
        subject,
        state: "failed",
        error: progressFailure(normalized, options.stageId),
      });
    }
    throw normalized;
  }
}

function normalizeCancellationError(
  cause: unknown,
  signal: AbortSignal | undefined,
): unknown {
  if (
    !signal?.aborted ||
    cause instanceof MediaInteractionUncertainError ||
    isCancellationError(cause)
  ) {
    return cause;
  }
  const signalReason = signal.reason;
  const message = errorMessage(signalReason) ||
    errorMessage(cause) ||
    "Media interaction cancelled";
  const error = new Error(message, cause === undefined ? undefined : { cause });
  error.name = isTimeoutError(signalReason) ? "TimeoutError" : "AbortError";
  return error;
}

function isCancellationError(cause: unknown): cause is Error {
  return cause instanceof Error &&
    (
      cause.name === "AbortError" ||
      cause.name === "TimeoutError" ||
      errorCode(cause) === "RUNTIME_CANCELLED"
    );
}

function isTimeoutError(cause: unknown): boolean {
  return cause instanceof Error && cause.name === "TimeoutError";
}

function progressFailure(
  cause: unknown,
  path: string,
): MediaInteractionProgressFailure {
  return {
    code: errorCode(cause) ?? "INTERACTION_FAILED",
    path,
    message: errorMessage(cause) || "The media interaction failed",
  };
}

function errorCode(cause: unknown): string | undefined {
  try {
    if (typeof cause !== "object" || cause === null || !("code" in cause)) return undefined;
    return typeof cause.code === "string" && cause.code.length > 0
      ? cause.code
      : undefined;
  } catch {
    return undefined;
  }
}

function errorMessage(cause: unknown): string {
  try {
    if (cause instanceof Error) return cause.message;
    return String(cause);
  } catch {
    return "Unknown media interaction error";
  }
}
