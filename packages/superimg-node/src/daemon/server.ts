//! `superimgd` — Single Multi-Project Warm Media Daemon built directly on
//! `@foxworth/boundary/harness`, `/harness/node`, and `/harness/mcp`.
//!
//! Zero bespoke daemon/SSE/grant/CAS/CLI/MCP plumbing: Boundary owns transport,
//! XDG service discovery, semver eviction, grants, ObservationBus SSE,
//! RevisionStore CAS, JobLedger fencing, TwoPhaseAcceptance, and MCP; SuperImg
//! composes media compilation, BlobStore Range streaming, shadow-git snapshots,
//! Sigil plugins/packs, and unified verification.

import { randomBytes, randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import {
  admitAll,
  bindProjection,
  directRealizationIds,
  implementInteractions,
  installInteractions,
  projectAllDirect,
} from "@foxworth/boundary";
import {
  createGrantRegistry,
  createHarnessClient,
  createHarnessServer,
  createHookRunner,
  createObservationBus,
  createRevisionStore,
  createTokenOwnerAuth,
  createTwoPhaseAcceptance,
  createTypedToolOutput,
  grantAccess,
  ownerAccess,
  type AllowedOrigins,
  type GrantRegistry,
  type HarnessCallerIdentity,
  type HarnessClient,
  type HarnessHook,
  type HarnessServer,
  type ObservationBus,
  type RevisionStore,
} from "@foxworth/boundary/harness";
import {
  createFileSpillSink,
  createJobLedger,
  discoverLocalDaemon,
  resolveXdgStateDir,
  startLocalDaemon,
  type JobLedger,
  type StartedLocalDaemon,
} from "@foxworth/boundary/harness/node";
import {
  createHarnessMcpServer,
  type CreateHarnessMcpServerOptions,
} from "@foxworth/boundary/harness/mcp";
import {
  describeCapabilities,
  inspectMotion,
  inspectTrajectories,
  renderContactSheet,
  renderTemplateFrame,
  verify,
} from "@superimg/core";
import { lowerSvg } from "@superimg/stdlib/tree";
import { createBlobStore, type BlobStore } from "./blob-store.js";
import {
  COMPILED_SUPERIMG_DAEMON,
  SUPERIMG_CONFIRM_FIRST_OPS,
  SUPERIMG_CORE_OPS,
  SUPERIMG_DAEMON_GRANT_PRESETS,
  SUPERIMG_DAEMON_INTERACTIONS,
  SUPERIMG_OWNER_ONLY_OPS,
} from "./harness-contract.js";
import { createLocationManager, type LocationManager } from "./location-runtime.js";
import {
  createShadowSnapshot,
  diffShadowSnapshot,
  listShadowSnapshots,
  revertToShadowSnapshot,
} from "./shadow-git.js";
import type { JsonObject, JsonValue } from "@foxworth/boundary/program";

export const SUPERIMG_DAEMON_APP = "superimg" as const;
export const SUPERIMG_DAEMON_VERSION = "0.2.0" as const;
export const SUPERIMG_DAEMON_PROTOCOL_VERSION = 1 as const;
/** Principal reported for callers holding the daemon owner token. */
const SUPERIMG_DAEMON_OWNER = "superimg-owner";

export interface SuperImgSurfaceState {
  readonly entry?: string;
  readonly partId?: string | null;
  readonly frame: number;
  readonly seconds: number;
  readonly playing: boolean;
  readonly aspect?: string;
  readonly reducedMotion: boolean;
  readonly lastCompileHash?: string;
  readonly lastError?: string | null;
}

export interface StoredProposal {
  readonly id: string;
  readonly kind: "pin" | "propose";
  readonly location: string;
  readonly createdAt: string;
  readonly status: "pending" | "accepted";
  readonly entry?: string;
  readonly note?: string;
  readonly pin?: JsonValue;
  readonly proposal?: JsonValue;
}

export interface SuperImgDaemonOptions {
  /** Override XDG state dir (default `$XDG_STATE_HOME/superimg` or `~/.local/state/superimg`). */
  readonly stateDir?: string;
  /** Default project root when a request omits `x-superimg-directory`. */
  readonly defaultLocation?: string;
  /** Owner bearer token (auto-generated 256-bit random hex if omitted). */
  readonly ownerToken?: string;
  /** Optional browser Origin allow-list (defaults to rejecting all browser Origins). */
  readonly allowedOrigins?: AllowedOrigins;
  /** Enable chokidar live working-tree watchers (default true). */
  readonly watch?: boolean;
  /** Optional fail-open lifecycle hooks (`onSave`, `preExport`, `postTake`). */
  readonly hooks?: readonly HarnessHook[];
  /** Override initial live surface state. */
  readonly initialSurfaceState?: Partial<SuperImgSurfaceState>;
  /** Default max inline bytes before spilling to disk via `createFileSpillSink`. */
  readonly defaultMaxInlineBytes?: number;
}

interface DaemonCallContext {
  readonly location: string;
  readonly caller: HarnessCallerIdentity;
  readonly requestId: string;
}

export interface SuperImgDaemon {
  readonly app: typeof SUPERIMG_DAEMON_APP;
  readonly version: typeof SUPERIMG_DAEMON_VERSION;
  readonly stateDir: string;
  readonly ownerToken: string;
  readonly server: HarnessServer<SuperImgSurfaceState>;
  readonly grants: GrantRegistry;
  readonly observations: ObservationBus;
  readonly surface: RevisionStore<SuperImgSurfaceState>;
  readonly blobs: BlobStore;
  readonly jobs: JobLedger;
  readonly locations: LocationManager;
  readonly proposals: Map<string, StoredProposal>;
  createOwnerClient(location?: string): HarnessClient;
  createGrantClient(token: string, location?: string): HarnessClient;
  createMcpServer(
    options?: Partial<Omit<Extract<CreateHarnessMcpServerOptions, { readonly server: unknown }>, "server">>,
  ): ReturnType<typeof createHarnessMcpServer>;
  close(): Promise<void>;
}

const DEFAULT_SURFACE_STATE: SuperImgSurfaceState = {
  frame: 0,
  seconds: 0,
  playing: false,
  reducedMotion: false,
  lastError: null,
};

function asJson(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value)) as JsonValue;
}

/**
 * Create an embedded zero-port `superimgd` instance backed by Boundary's
 * `createHarnessServer()`. Works identically in-process (SDK/tests/Electron
 * MessagePort) or exposed over Unix/TCP via `startSuperImgDaemon()`.
 */
export async function createSuperImgDaemon(
  options: SuperImgDaemonOptions = {},
): Promise<SuperImgDaemon> {
  const stateDir = resolve(options.stateDir ?? resolveXdgStateDir(SUPERIMG_DAEMON_APP));
  const defaultLocation = resolve(options.defaultLocation ?? process.cwd());
  const ownerToken = options.ownerToken ?? randomBytes(32).toString("hex");

  const observations = createObservationBus();
  const surface = createRevisionStore<SuperImgSurfaceState>({
    ...DEFAULT_SURFACE_STATE,
    ...(options.initialSurfaceState ?? {}),
  });
  const blobs = createBlobStore(join(stateDir, "blobs"));
  const spillSink = createFileSpillSink({ dir: join(stateDir, "spill") });
  const jobs = createJobLedger({ dir: join(stateDir, "jobs") });
  await jobs.reconcileLiveJobs({ ownerPid: process.pid });

  const locations = createLocationManager({
    observations,
    ...(options.watch !== undefined ? { watch: options.watch } : {}),
  });
  const proposals = new Map<string, StoredProposal>();
  const hookRunner = createHookRunner(options.hooks ?? []);

  const acceptance = createTwoPhaseAcceptance<
    DaemonCallContext,
    { readonly proposalId: string },
    { readonly proposalId: string; readonly kind: string; readonly location: string; readonly note?: string },
    { readonly accepted: true; readonly proposalId: string; readonly acceptedAt: string }
  >({
    isOwner: (ctx) => ctx.caller.kind === "owner",
    preview: (input) => {
      const proposal = proposals.get(input.proposalId);
      if (!proposal) throw new Error(`Unknown proposal "${input.proposalId}"`);
      return {
        proposalId: proposal.id,
        kind: proposal.kind,
        location: proposal.location,
        ...(proposal.note ? { note: proposal.note } : {}),
      };
    },
    apply: (input) => {
      const proposal = proposals.get(input.proposalId);
      if (!proposal) throw new Error(`Unknown proposal "${input.proposalId}"`);
      const accepted: StoredProposal = { ...proposal, status: "accepted" };
      proposals.set(proposal.id, accepted);
      const acceptedAt = new Date().toISOString();
      observations.publish(
        "media.proposal.accepted",
        { proposalId: proposal.id, acceptedAt },
        { location: proposal.location },
      );
      return { accepted: true, proposalId: proposal.id, acceptedAt };
    },
  });

  const installed = installInteractions<typeof SUPERIMG_DAEMON_INTERACTIONS, DaemonCallContext>(
    COMPILED_SUPERIMG_DAEMON,
    {
      installationId: "superimgd",
      realizationIds: directRealizationIds(COMPILED_SUPERIMG_DAEMON, "1"),
      implementations: implementInteractions<typeof SUPERIMG_DAEMON_INTERACTIONS, DaemonCallContext>(
        SUPERIMG_DAEMON_INTERACTIONS,
        {
        status: async (input, ctx) => {
          const targetLoc = resolve(input?.location ?? ctx.location);
          const loc = await locations.getOrOpen(targetLoc);
          const liveJobs = await jobs.listJobs();
          return asJson({
            app: SUPERIMG_DAEMON_APP,
            version: SUPERIMG_DAEMON_VERSION,
            location: loc.projectRoot,
            openLocations: locations.listLocations(),
            configPath: loc.extensions.loaded.configPath,
            plugins: loc.extensions.pluginHost.listPlugins().map((p) => ({
              id: p.id,
              version: p.version,
              extensions: p.extensions,
            })),
            packs: loc.extensions.packRegistry.report.packs.map((p) => ({
              id: p.id,
              name: p.name,
              version: p.version,
              ok: p.ok,
            })),
            compiledEntries: [...loc.compiled.keys()],
            liveJobs: liveJobs.length,
            surface: surface.snapshot(),
            capabilities: describeCapabilities(),
          });
        },

        inspect: async (input, ctx) => {
          const loc = await locations.getOrOpen(ctx.location);
          const compiled = await loc.compileEntry(input.entry);
          const data = (input.data && typeof input.data === "object" && !Array.isArray(input.data)
            ? input.data
            : undefined) as import("@superimg/types").JsonObject | undefined;
          const motion = inspectMotion(compiled.module, { ...(data ? { data } : {}) });
          const trajectories = inspectTrajectories(compiled.module, {
            ...(data ? { data } : {}),
            ...(input.samples !== undefined ? { sampleCount: input.samples } : {}),
          });
          const described = await loc.extensions.pluginHost.describeSource(compiled.entryPath);
          return asJson(
            createTypedToolOutput({
              value: asJson({
                entry: compiled.entryPath,
                sourceHash: compiled.sourceHash,
                revision: compiled.revision,
                outline: compiled.outline,
                motion: motion.metrics,
                trajectoryCount: trajectories.trajectories.length,
                trajectories: trajectories.trajectories,
                described,
                capabilities: describeCapabilities(),
              }),
              modelOutput: `Inspected ${input.entry}: ${compiled.outline.length} outline part(s), ${trajectories.trajectories.length} tracked entities, duration ${motion.metrics.duration}s.`,
            }),
          );
        },

        snapshot: async (input, ctx) => {
          const loc = await locations.getOrOpen(ctx.location);
          if (input.action === "create") {
            const visualHashes =
              input.visualHashes && typeof input.visualHashes === "object" && !Array.isArray(input.visualHashes)
                ? (input.visualHashes as Record<string, string>)
                : undefined;
            const record = createShadowSnapshot(loc.projectRoot, {
              ...(input.label ? { label: input.label } : {}),
              ...(visualHashes ? { visualHashes } : {}),
            });
            observations.publish("media.snapshot.created", record as unknown as JsonValue, {
              location: loc.projectRoot,
            });
            return record as unknown as JsonValue;
          }
          if (input.action === "list") {
            return { snapshots: listShadowSnapshots(loc.projectRoot) } as unknown as JsonValue;
          }
          if (input.action === "diff") {
            if (!input.sha) throw new Error('snapshot diff requires "sha".');
            return diffShadowSnapshot(loc.projectRoot, input.sha, input.toSha) as unknown as JsonValue;
          }
          if (input.action === "revert") {
            if (!input.sha) throw new Error('snapshot revert requires "sha".');
            const reverted = revertToShadowSnapshot(loc.projectRoot, input.sha, {
              ...(input.files ? { files: input.files } : {}),
            });
            loc.invalidate();
            observations.publish("media.snapshot.reverted", reverted as unknown as JsonValue, {
              location: loc.projectRoot,
            });
            return reverted as unknown as JsonValue;
          }
          throw new Error(`Unknown snapshot action: ${String(input.action)}`);
        },

        frame: async (input, ctx) => {
          const loc = await locations.getOrOpen(ctx.location);
          const compiled = await loc.compileEntry(input.entry);
          const data = (input.data && typeof input.data === "object" && !Array.isArray(input.data)
            ? input.data
            : undefined) as Record<string, unknown> | undefined;
          const format = input.format ?? (input.times && input.times.length > 1 ? "contact-sheet" : "html");

          if (format === "contact-sheet") {
            const sheet = renderContactSheet(compiled.module, {
              ...(input.times ? { times: input.times } : {}),
              ...(input.columns !== undefined ? { columns: input.columns } : {}),
              ...(input.tileSize !== undefined ? { tileSize: input.tileSize } : {}),
              ...(input.width !== undefined ? { width: input.width } : {}),
              ...(input.height !== undefined ? { height: input.height } : {}),
              ...(data ? { data } : {}),
            });
            const stored = blobs.put(sheet.html, "text/html; charset=utf-8");
            return createTypedToolOutput({
              value: {
                format: "contact-sheet",
                sampleCount: sheet.sampleCount,
                times: sheet.times,
                blob: stored,
              } as unknown as JsonValue,
              modelOutput: `Contact sheet (${sheet.sampleCount} tiles) stored at ${stored.url} (${stored.bytes} bytes).`,
            }) as unknown as JsonValue;
          }

          const seconds = input.seconds ?? input.times?.[0] ?? 0;
          const width = input.width ?? compiled.module.config?.width ?? 1920;
          const height = input.height ?? compiled.module.config?.height ?? 1080;
          const fps = compiled.module.config?.fps ?? 30;
          const rendered = renderTemplateFrame({
            template: compiled.module,
            seconds,
            width,
            height,
            fps,
            ...(data ? { data } : {}),
          });

          if (format === "svg") {
            const svg = rendered.svg ?? (rendered.tree ? lowerSvg(rendered.tree, { width, height }) : "");
            const stored = blobs.put(svg, "image/svg+xml; charset=utf-8");
            return createTypedToolOutput({
              value: { format: "svg", seconds, width, height, blob: stored } as unknown as JsonValue,
              modelOutput: `SVG frame at ${seconds.toFixed(2)}s (${width}x${height}) stored at ${stored.url}.`,
            }) as unknown as JsonValue;
          }

          const stored = blobs.put(rendered.html, "text/html; charset=utf-8");
          return createTypedToolOutput({
            value: { format: "html", seconds, width, height, blob: stored } as unknown as JsonValue,
            modelOutput: `HTML frame at ${seconds.toFixed(2)}s (${width}x${height}) stored at ${stored.url}.`,
          }) as unknown as JsonValue;
        },

        check: async (input, ctx) => {
          const loc = await locations.getOrOpen(ctx.location);
          const compiled = await loc.compileEntry(input.entry);
          const data = (input.data && typeof input.data === "object" && !Array.isArray(input.data)
            ? input.data
            : undefined) as import("@superimg/types").JsonObject | undefined;

          const baseReport = verify(compiled.module, {
            ...(input.times ? { times: input.times } : {}),
            ...(input.sampleCount !== undefined ? { sampleCount: input.sampleCount } : {}),
            ...(input.loop !== undefined ? { loop: input.loop } : {}),
            ...(input.contactSheet !== undefined ? { contactSheet: input.contactSheet } : {}),
            ...(data ? { data } : {}),
          });

          const pluginFindings = await loc.extensions.pluginHost.runChecks(compiled.entryPath, {
            outline: baseReport.outline,
            frames: [],
          });
          const findings = [...baseReport.findings, ...pluginFindings];
          const ok = !findings.some((f) => f.severity === "error");

          let contactSheetBlob = null;
          if (baseReport.contactSheet) {
            contactSheetBlob = blobs.put(baseReport.contactSheet.html, "text/html; charset=utf-8");
          }

          return asJson(
            createTypedToolOutput({
              value: asJson({
                ok,
                entry: compiled.entryPath,
                findings,
                outline: baseReport.outline,
                temporal: baseReport.temporal,
                audio: baseReport.audio,
                ...(contactSheetBlob ? { contactSheetBlob } : {}),
              }),
              modelOutput: `Verify ${ok ? "PASSED" : "FAILED"} for ${input.entry}: ${findings.length} finding(s) across ${baseReport.outline.length} outline part(s).`,
            }),
          );
        },

        edit: async (input, ctx) => {
          const loc = await locations.getOrOpen(ctx.location);
          const id = `prop-${randomUUID().slice(0, 8)}`;
          const record: StoredProposal = {
            id,
            kind: input.kind,
            location: loc.projectRoot,
            createdAt: new Date().toISOString(),
            status: "pending",
            ...(input.entry ? { entry: input.entry } : {}),
            ...(input.note ? { note: input.note } : {}),
            ...(input.pin !== undefined ? { pin: input.pin } : {}),
            ...(input.proposal !== undefined ? { proposal: input.proposal } : {}),
          };
          proposals.set(id, record);
          observations.publish("media.proposal.created", record as unknown as JsonValue, {
            location: loc.projectRoot,
          });
          return {
            proposed: true,
            proposal: record,
            nextStep: "Owner may preview and apply via media.accept",
          } as unknown as JsonValue;
        },

        export: async (input, ctx) => {
          const loc = await locations.getOrOpen(ctx.location);
          const preWarnings = await hookRunner.runBefore({
            operation: "preExport",
            requestId: ctx.requestId,
            location: loc.projectRoot,
            input: input as unknown as JsonValue,
          });

          const created = await jobs.createJob({
            kind: "media.export",
            location: loc.projectRoot,
            ownerPid: process.pid,
            metadata: { entry: input.entry, format: input.format ?? "contact-sheet" },
          });
          const claimed = await jobs.claimOwnership(created.jobId, created.ownershipToken, {
            ownerPid: process.pid,
          });
          if (!claimed.ok) {
            throw new Error(`Failed to claim export job ownership: ${claimed.reason}`);
          }
          const activeToken = claimed.job.ownershipToken;
          observations.publish(
            "media.export.started",
            { jobId: created.jobId, entry: input.entry },
            { location: loc.projectRoot },
          );

          try {
            const compiled = await loc.compileEntry(input.entry);
            const data = (input.data && typeof input.data === "object" && !Array.isArray(input.data)
              ? input.data
              : undefined) as Record<string, unknown> | undefined;
            const format = input.format ?? "contact-sheet";
            let stored;
            if (format === "svg") {
              const width = compiled.module.config?.width ?? 1920;
              const height = compiled.module.config?.height ?? 1080;
              const frame = renderTemplateFrame({
                template: compiled.module,
                seconds: input.times?.[0] ?? 0,
                width,
                height,
                ...(data ? { data } : {}),
              });
              const svg = frame.svg ?? (frame.tree ? lowerSvg(frame.tree, { width, height }) : "");
              stored = blobs.put(svg, "image/svg+xml; charset=utf-8");
            } else if (format === "html") {
              const frame = renderTemplateFrame({
                template: compiled.module,
                seconds: input.times?.[0] ?? 0,
                ...(data ? { data } : {}),
              });
              stored = blobs.put(frame.html, "text/html; charset=utf-8");
            } else {
              const sheet = renderContactSheet(compiled.module, {
                ...(input.times ? { times: input.times } : {}),
                ...(data ? { data } : {}),
              });
              stored = blobs.put(sheet.html, "text/html; charset=utf-8");
            }

            const resultObj: JsonObject = {
              jobId: created.jobId,
              format,
              blob: stored as unknown as JsonObject,
              warnings: preWarnings as unknown as JsonValue,
            };
            await jobs.markStopped(created.jobId, activeToken, { result: resultObj });
            observations.publish(
              "media.export.completed",
              { jobId: created.jobId, sha256: stored.sha256, bytes: stored.bytes },
              { location: loc.projectRoot },
            );
            return resultObj;
          } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            await jobs.markStopped(created.jobId, activeToken, { error: msg });
            throw error;
          }
        },

        accept: async (input, ctx) => {
          if (input.action === "preview") {
            if (!input.proposalId) throw new Error('media.accept preview requires "proposalId".');
            const env = await acceptance.preview({ proposalId: input.proposalId }, ctx, {
              requestId: ctx.requestId,
            });
            if (!env.ok) throw new Error(env.error.message);
            return env.value as unknown as JsonValue;
          }
          if (!input.previewToken || input.confirm !== true) {
            throw new Error('media.accept apply requires "previewToken" and "confirm: true".');
          }
          const env = await acceptance.apply(
            { previewToken: input.previewToken, confirm: true, requestId: ctx.requestId },
            ctx,
          );
          if (!env.ok) throw new Error(env.error.message);
          return env.value as unknown as JsonValue;
        },

        pluginsList: async (_input, ctx) => {
          const loc = await locations.getOrOpen(ctx.location);
          return {
            plugins: loc.extensions.pluginHost.listPlugins(),
            proposals: [...proposals.values()],
          } as unknown as JsonValue;
        },

        packsList: async (_input, ctx) => {
          const loc = await locations.getOrOpen(ctx.location);
          return {
            report: loc.extensions.packRegistry.report,
          } as unknown as JsonValue;
        },

        jobsList: async () => {
          return { jobs: await jobs.listJobs() } as unknown as JsonValue;
        },

        surfaceUpdate: async (input, ctx) => {
          const patch =
            input.patch && typeof input.patch === "object" && !Array.isArray(input.patch)
              ? (input.patch as Partial<SuperImgSurfaceState>)
              : {};
          const res = await surface.mutate(
            {
              ...(input.expectedRevision !== undefined ? { expectedRevision: input.expectedRevision } : {}),
              requestId: ctx.requestId,
            },
            (current) => ({ ...current, ...patch }),
          );
          if (!res.ok) {
            throw new Error(`${res.error.code}: ${res.error.message}`);
          }
          observations.publish("media.surface.updated", res.value as unknown as JsonValue, {
            location: ctx.location,
          });
          return res.value as unknown as JsonValue;
        },
      }),
    },
  );

  const projection = projectAllDirect(COMPILED_SUPERIMG_DAEMON);
  const bound = bindProjection(projection, installed.installation, { admit: admitAll });
  if (bound.status !== "bound") {
    throw new Error(`Failed to bind superimgd harness projection: ${bound.status}`);
  }
  const binding = bound.binding;

  const grants = createGrantRegistry({
    manifest: binding.manifest,
    presets: SUPERIMG_DAEMON_GRANT_PRESETS,
    ownerOnly: SUPERIMG_OWNER_ONLY_OPS,
    confirmFirst: SUPERIMG_CONFIRM_FIRST_OPS,
  });

  const server = createHarnessServer<DaemonCallContext, SuperImgSurfaceState>({
    app: SUPERIMG_DAEMON_APP,
    version: SUPERIMG_DAEMON_VERSION,
    protocolVersion: SUPERIMG_DAEMON_PROTOCOL_VERSION,
    binding,
    context: (info) => ({
      location: resolve(info.location ?? defaultLocation),
      caller: info.caller,
      requestId: info.requestId,
    }),
    access: [
      ownerAccess(createTokenOwnerAuth(ownerToken, SUPERIMG_DAEMON_OWNER)),
      grantAccess(grants),
    ],
    ...(options.allowedOrigins ? { allowedOrigins: options.allowedOrigins } : {}),
    resolveLocation: (raw) => (raw ? resolve(raw) : defaultLocation),
    discovery: {
      core: SUPERIMG_CORE_OPS,
      ownerOnly: SUPERIMG_OWNER_ONLY_OPS,
      names: {
        "media.status": "status",
        "media.inspect": "inspect",
        "media.snapshot": "snapshot",
        "media.frame": "frame",
        "media.check": "check",
        "media.edit": "edit",
        "media.export": "export",
        "media.accept": "accept",
      },
      tags: {
        "media.status": ["core", "project"],
        "media.inspect": ["core", "outline", "trajectory"],
        "media.snapshot": ["core", "git", "revert"],
        "media.frame": ["core", "render", "contact-sheet"],
        "media.check": ["core", "verify", "craft"],
        "media.edit": ["core", "pin", "proposal"],
        "media.export": ["core", "render", "job"],
        "media.accept": ["owner", "acceptance"],
      },
    },
    observations,
    ...(options.hooks ? { hooks: options.hooks } : {}),
    surface,
    spillSink,
    ...(options.defaultMaxInlineBytes !== undefined
      ? { defaultMaxInlineBytes: options.defaultMaxInlineBytes }
      : {}),
    routes: (request, info) => {
      const url = new URL(request.url);
      const match = /^\/blobs\/([a-f0-9]{64})$/.exec(url.pathname);
      if (!match) return null;
      if (info.caller.kind === "anonymous") {
        return Response.json(
          { ok: false, error: "unauthorized", message: "Blob reads require owner or grant authentication." },
          { status: 401 },
        );
      }
      return blobs.handleRequest(request, match[1]!);
    },
  });

  return {
    app: SUPERIMG_DAEMON_APP,
    version: SUPERIMG_DAEMON_VERSION,
    stateDir,
    ownerToken,
    server,
    grants,
    observations,
    surface,
    blobs,
    jobs,
    locations,
    proposals,
    createOwnerClient(location?: string) {
      return createHarnessClient({
        app: SUPERIMG_DAEMON_APP,
        fetch: server.fetch,
        token: ownerToken,
        location: resolve(location ?? defaultLocation),
      });
    },
    createGrantClient(token: string, location?: string) {
      return createHarnessClient({
        app: SUPERIMG_DAEMON_APP,
        fetch: server.fetch,
        token,
        location: resolve(location ?? defaultLocation),
      });
    },
    createMcpServer(mcpOptions = {}) {
      return createHarnessMcpServer({
        server,
        name: SUPERIMG_DAEMON_APP,
        version: SUPERIMG_DAEMON_VERSION,
        token: ownerToken,
        location: defaultLocation,
        progressive: true,
        metaPrefix: SUPERIMG_DAEMON_APP,
        spillSink,
        ...mcpOptions,
      });
    },
    async close() {
      await locations.closeAll();
    },
  };
}

/**
 * Start the warm local `superimgd` daemon coordinated via XDG
 * `~/.local/state/superimg/service.json` with semver-convergent leader eviction.
 */
export async function startSuperImgDaemon(
  options: SuperImgDaemonOptions & {
    readonly transport?: "tcp" | "unix";
    readonly host?: string;
    readonly port?: number;
    readonly socketPath?: string;
    readonly serviceFilePath?: string;
    readonly forceEvict?: boolean;
  } = {},
): Promise<{ readonly daemon: SuperImgDaemon; readonly started: StartedLocalDaemon; readonly close: () => Promise<void> }> {
  const daemon = await createSuperImgDaemon(options);
  const started = await startLocalDaemon({
    server: daemon.server,
    stateDir: daemon.stateDir,
    token: daemon.ownerToken,
    ...(options.transport ? { transport: options.transport } : {}),
    ...(options.host ? { host: options.host } : {}),
    ...(options.port !== undefined ? { port: options.port } : {}),
    ...(options.socketPath ? { socketPath: options.socketPath } : {}),
    ...(options.serviceFilePath ? { serviceFilePath: options.serviceFilePath } : {}),
    ...(options.forceEvict !== undefined ? { forceEvict: options.forceEvict } : {}),
  });

  if (started.status === "existing") {
    await daemon.close();
  }

  return {
    daemon,
    started,
    async close() {
      if (started.status === "started") {
        await started.close();
      }
      await daemon.close();
    },
  };
}

/** Discover a healthy running `superimgd` daemon from XDG `service.json` and return a connected `HarnessClient`. */
export async function connectSuperImgDaemon(options: {
  readonly location?: string;
  readonly token?: string;
  readonly serviceFilePath?: string;
  readonly timeoutMs?: number;
} = {}): Promise<{
  readonly client: HarnessClient;
  readonly baseUrl: string;
  readonly epoch: string;
  readonly version: string;
} | null> {
  const found = await discoverLocalDaemon(SUPERIMG_DAEMON_APP, {
    ...(options.serviceFilePath ? { serviceFilePath: options.serviceFilePath } : {}),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
  });
  if (!found) return null;
  const token = options.token ?? found.record.token;
  const client = createHarnessClient({
    app: SUPERIMG_DAEMON_APP,
    fetch: found.fetch,
    baseUrl: found.baseUrl,
    ...(token ? { token } : {}),
    location: resolve(options.location ?? process.cwd()),
  });
  return {
    client,
    baseUrl: found.baseUrl,
    epoch: found.health.epoch,
    version: found.health.version,
  };
}
