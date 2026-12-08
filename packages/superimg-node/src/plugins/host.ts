//! Layer 2: Sealed executable Sigil plugin host built on Boundary two-seam
//! contracts (`createModHostSession` + `createControlRequester` + `verifyStateless`).
//!
//! Security & isolation guarantees:
//! - Plugins execute in a sealed, step-budgeted Sigil isolate (never imported directly into the host).
//! - `readProjectFile` enforces canonical `realpath` containment strictly inside `projectRoot`
//!   and records every read file's path + SHA-256 into the plugin execution's dependency ledger.
//! - `proposeEdit` is bound strictly in Boundary `mode: "request"` via `createControlRequester`
//!   — plugins can propose edits for owner review, NEVER mutate project files directly.
//! - `upgradePluginAsks` refuses silent permission widening (`needs-reapproval` + `ReceiptDiff`).
//! - `toRolldownPlugins()` adapts `transform` plugins into Rolldown plugins spliced before
//!   `superimg-input-snapshot` in `@superimg/core`'s bundler.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { extname, join, relative, resolve, sep } from "node:path";
import {
  admitAll,
  type Admission,
  type InteractionInstallation,
} from "@foxworth/boundary";
import {
  createControlRequester,
  digestControlRealization,
  type ControlJournal,
  type ProposalRecord,
} from "@foxworth/boundary/control";
import { contributeControlRequests } from "@foxworth/boundary/control/host";
import {
  buildMod,
  buildSource,
  createRunner,
  verifyStateless,
  type BuiltMod,
  type Engine,
  type Json,
  type TraceCall,
  type VerifyStatelessResult,
} from "@foxworth/sigil";
import {
  createModHostSession,
  formatReceipt,
  formatReceiptDiff,
  installHostAsks,
  type ModAskUse,
  type ModHostSession,
  type ModReceipt,
  type ReceiptDiff,
} from "@foxworth/sigil/host";
import type { CraftCritic, CraftCriticContext, CraftFinding } from "@superimg/core";
import {
  SUPERIMG_PLUGIN_CONTRACT,
  SUPERIMG_PLUGIN_FOOTPRINTS,
  type SuperImgPluginAskAlias,
  type SuperImgPluginExportAlias,
} from "./contract.js";

export interface SuperImgPluginAskContext {
  readonly pluginId: string;
  readonly dependencies: Map<string, string>;
  readonly findings: CraftFinding[];
}

export interface RegisterSuperImgPluginOptions {
  readonly id: string;
  readonly version: string;
  /** Inline TypeScript or JavaScript plugin source. Mutually exclusive with `entryPath` / `built`. */
  readonly source?: string;
  /** Path to a plugin entry file to build & seal via Sigil. */
  readonly entryPath?: string;
  /** Pre-built sealed Sigil bundle. */
  readonly built?: BuiltMod;
  /** File extensions handled by this plugin's `transform` export (e.g. `[".custom"]`). */
  readonly extensions?: readonly string[];
  /** Export aliases realized by this plugin. */
  readonly realizedExports?: readonly SuperImgPluginExportAlias[];
  /** Host asks declared by this plugin (`proposeEdit` is always forced to `mode: "request"`). */
  readonly uses?: readonly ModAskUse<typeof SUPERIMG_PLUGIN_CONTRACT.askDefinitions>[];
  /** Read footprints visible to this plugin. */
  readonly reads?: readonly string[];
  /** Optional initial pack/preset JSON data. */
  readonly data?: Json;
  /** Optional custom engine override (defaults to sealed Sigil `createRunner`). */
  readonly engine?: Engine;
  /** Optional step budget override. */
  readonly limit?: number;
  /** Optional per-call deadline in ms. */
  readonly deadlineMs?: number;
}

export interface SuperImgPluginInfo {
  readonly id: string;
  readonly version: string;
  readonly bundleSha256: string;
  readonly extensions: readonly string[];
  readonly realizedExports: readonly SuperImgPluginExportAlias[];
  readonly receipt: ModReceipt;
  readonly formattedReceipt: string;
}

export interface SuperImgTransformResult {
  readonly code: string;
  readonly loader?: "ts" | "js";
  readonly dependencies: ReadonlyArray<{ readonly path: string; readonly sha256: string }>;
  readonly findings: readonly CraftFinding[];
  readonly proposals: readonly ProposalRecord[];
}

export interface SuperImgPluginHostOptions {
  readonly projectRoot: string;
  readonly runtime?: "node" | "bare";
  readonly admitAsks?: Admission<SuperImgPluginAskContext>;
  readonly limit?: number;
  readonly deadlineMs?: number;
}

function canonicalRealpath(target: string): string {
  try {
    return realpathSync(target);
  } catch {
    return resolve(target);
  }
}

/** Resolve `requestedPath` strictly inside `projectRoot`, rejecting traversal and symlink escapes. */
export function resolveContainedProjectFile(projectRoot: string, requestedPath: string): string {
  if (!requestedPath || requestedPath.includes("\0")) {
    throw new Error(`path_outside_project: invalid path "${requestedPath}"`);
  }
  const canonicalRoot = canonicalRealpath(projectRoot);
  const candidate = resolve(canonicalRoot, requestedPath);
  if (!existsSync(candidate)) {
    // Check lexical containment before reporting ENOENT so traversal probes always fail with containment error.
    const rel = relative(canonicalRoot, candidate);
    if (rel.startsWith("..") || rel === ".." || resolve(canonicalRoot, rel) !== candidate) {
      throw new Error(`path_outside_project: "${requestedPath}" escapes project root`);
    }
    throw new Error(`file_not_found: "${requestedPath}"`);
  }
  const canonicalTarget = realpathSync(candidate);
  if (canonicalTarget !== canonicalRoot && !canonicalTarget.startsWith(canonicalRoot + sep)) {
    throw new Error(`path_outside_project: "${requestedPath}" resolves outside project root`);
  }
  return canonicalTarget;
}

function normalizeUses(
  uses: readonly ModAskUse<typeof SUPERIMG_PLUGIN_CONTRACT.askDefinitions>[] | undefined,
): ModAskUse<typeof SUPERIMG_PLUGIN_CONTRACT.askDefinitions>[] {
  if (!uses) return [];
  return uses.map((entry) => {
    if (typeof entry === "string") {
      // `proposeEdit` is structurally request-only — plugins may never bind it in direct mode.
      if (entry === "proposeEdit") {
        return { ask: "proposeEdit", mode: "request" } as const;
      }
      return entry;
    }
    if (entry.ask === "proposeEdit" && entry.mode !== "request") {
      throw new Error('SuperImg plugin security policy: "proposeEdit" may only be bound in mode: "request".');
    }
    return entry;
  });
}

function createHostAskInstallation(projectRoot: string): {
  readonly installation: InteractionInstallation<SuperImgPluginAskContext>;
  readonly proposals: ProposalRecord[];
  readonly appliedEdits: () => number;
} {
  let applied = 0;
  let nextProposal = 0;
  const proposals: ProposalRecord[] = [];
  let installation!: InteractionInstallation<SuperImgPluginAskContext>;

  const forbidden = async (): Promise<never> => {
    throw new Error("SuperImg plugin attempted to cross into owner-only admin authority");
  };

  const journal: ControlJournal = {
    nextId: () => `superimg-proposal-${++nextProposal}`,
    createProposal: async (record) => {
      proposals.push(record);
      return { kind: "created", record };
    },
    getProposal: async (id) => proposals.find((p) => p.id === id),
    findProposalByDigest: async (digest) => proposals.find((p) => p.proposalDigest === digest),
    listProposals: async () => [...proposals],
    createApproval: forbidden,
    getApproval: forbidden,
    listApprovals: forbidden,
    createGrant: forbidden,
    getGrant: forbidden,
    findGrantByProposalDigest: forbidden,
    createAttempt: forbidden,
    compareAndSwapAttempt: forbidden,
    getAttempt: forbidden,
    findAttemptByProposalDigest: forbidden,
    createReceipt: forbidden,
    getReceipt: forbidden,
    findReceiptByProposalDigest: forbidden,
  };

  const editControl = digestControlRealization<SuperImgPluginAskContext>(
    { compileSchema: (schema) => ({ contract: schema as Record<string, never> }) },
    {
      interactionId: "superimg.host.proposeEdit",
      contractDigest: SUPERIMG_PLUGIN_CONTRACT.asks.handles.proposeEdit.contractDigest,
    },
    {
      realizationDigest: `sha256:${"e".repeat(64)}`,
      state: { type: "object" },
      preview: { type: "object" },
      plan: ({
        input,
      }: {
        input: {
          path: string;
          summary: string;
          patch: string;
          pinId?: string;
          entity?: string;
          origin?: { file: string; line?: number; column?: number; path?: string; blockId?: string };
        };
      }) => ({
        subject: { kind: "project-file", id: input.path },
        baseline: {},
        baselineSummary: "unchanged",
        effects: [{ kind: "edit", action: "propose", resource: input.path }],
        state: {},
        preview: {
          path: input.path,
          summary: input.summary,
          patch: input.patch,
          ...(input.pinId ? { pinId: input.pinId } : {}),
          ...(input.entity ? { entity: input.entity } : {}),
          ...(input.origin ? { origin: input.origin } : {}),
        },
      }),
      apply: () => {
        applied += 1;
        return null;
      },
      verify: () => ({ ok: true }),
      reconcile: () => ({ status: "uncertain" }),
    },
  );

  const requester = createControlRequester<string, SuperImgPluginAskContext>(
    {
      journal,
      clock: { now: () => Date.now() },
      executor: { owner: "superimg-host" },
      policy: {
        identify: (actor) => actor,
        request: () => ({ allow: true }),
        approve: forbidden,
        grant: forbidden,
        execute: forbidden,
        reconcile: forbidden,
        preflight: forbidden,
      },
    },
    {
      inspect: () => ({
        installationId: installation.installationId,
        installationDigest: installation.manifest.installationDigest,
        programDigest: installation.manifest.program.programDigest,
      }),
      resolve: (target) => ({
        target,
        hook: editControl.hook,
        parseInput: (v) => v,
        parseState: (v) => v,
        parsePreview: (v) => v,
        parseOutput: (v) => v,
      }),
    },
  );

  const requests = contributeControlRequests(SUPERIMG_PLUGIN_CONTRACT.asks, requester, {
    proposeEdit: {
      interaction: SUPERIMG_PLUGIN_CONTRACT.asks.handles.proposeEdit,
      control: editControl,
      executionRealizationId: "superimg.proposeEdit:execute:1",
      actor: (ctx) => ctx.pluginId,
    },
  });

  installation = installHostAsks<typeof SUPERIMG_PLUGIN_CONTRACT.askDefinitions, SuperImgPluginAskContext>(
    SUPERIMG_PLUGIN_CONTRACT,
    {
      installationId: "superimg-host-asks",
      version: "1",
      requests,
      requestRealizationIds: { proposeEdit: "superimg.proposeEdit:request:1" },
      implementations: {
        readProjectFile: (input, ctx) => {
          const resolved = resolveContainedProjectFile(projectRoot, input.path);
          const bytes = readFileSync(resolved);
          const sha256 = createHash("sha256").update(bytes).digest("hex");
          const relPath = relative(canonicalRealpath(projectRoot), resolved).split(sep).join("/");
          ctx.dependencies.set(resolved, sha256);
          return {
            path: relPath,
            text: bytes.toString("utf8"),
            sha256,
          };
        },
        recordFinding: (input, ctx) => {
          ctx.findings.push({
            severity: input.severity,
            code: input.code,
            message: input.message,
            suggestion: input.suggestion ?? "",
            source: "plugin",
            ...(input.atSeconds !== undefined ? { atSeconds: input.atSeconds } : {}),
            ...(input.partId !== undefined ? { partId: input.partId } : {}),
            ...(input.entity !== undefined ? { entity: input.entity } : {}),
            ...(input.sourceRef !== undefined ? { sourceRef: input.sourceRef } : {}),
            ...(input.origin !== undefined ? { origin: input.origin } : {}),
          });
          return { recorded: true };
        },
        proposeEdit: () => {
          throw new Error('Direct execution of "proposeEdit" is forbidden; use mode: "request".');
        },
      },
    },
  );

  return {
    installation,
    proposals,
    appliedEdits: () => applied,
  };
}

interface RegisteredPlugin {
  readonly id: string;
  readonly version: string;
  bundleSha256: string;
  readonly extensions: readonly string[];
  readonly realizedExports: readonly SuperImgPluginExportAlias[];
  readonly session: ModHostSession<
    typeof SUPERIMG_PLUGIN_CONTRACT.exportDefinitions,
    typeof SUPERIMG_PLUGIN_CONTRACT.askDefinitions,
    SuperImgPluginAskContext,
    string
  >;
}

/**
 * Create a sealed Sigil + Boundary plugin host bound to a single `projectRoot`.
 */
export function createSuperImgPluginHost(options: SuperImgPluginHostOptions) {
  const projectRoot = resolve(options.projectRoot);
  const runtime = options.runtime ?? "node";
  const admitAsks = options.admitAsks ?? admitAll;
  const hostAsks = createHostAskInstallation(projectRoot);
  const plugins = new Map<string, RegisteredPlugin>();
  const extensionIndex = new Map<string, string>();

  async function buildPluginBundle(
    opts: Pick<RegisterSuperImgPluginOptions, "source" | "entryPath" | "built">,
  ): Promise<BuiltMod> {
    if (opts.built) return opts.built;
    if (opts.source !== undefined) {
      return await buildSource(opts.source, { loader: "ts", resolveDir: projectRoot });
    }
    if (opts.entryPath !== undefined) {
      const absEntry = resolve(projectRoot, opts.entryPath);
      return await buildMod(absEntry);
    }
    throw new TypeError("Plugin registration requires one of `source`, `entryPath`, or `built`.");
  }

  function makeRunner(built: BuiltMod, limit?: number, deadlineMs?: number): Engine {
    return createRunner({
      mod: built,
      runtime,
      ...(limit ?? options.limit ? { limit: limit ?? options.limit } : {}),
      ...(deadlineMs ?? options.deadlineMs ? { deadlineMs: deadlineMs ?? options.deadlineMs } : {}),
    });
  }

  async function registerPlugin(opts: RegisterSuperImgPluginOptions): Promise<SuperImgPluginInfo> {
    if (plugins.has(opts.id)) {
      throw new Error(`Plugin "${opts.id}" is already registered.`);
    }
    const built = await buildPluginBundle(opts);
    const engine = opts.engine ?? makeRunner(built, opts.limit, opts.deadlineMs);
    const normalizedUses = normalizeUses(opts.uses);
    const realizedExports = opts.realizedExports ?? (["transform", "check", "describe", "inspectorView"] as const);
    const reads = opts.reads ?? [SUPERIMG_PLUGIN_FOOTPRINTS.MEDIA_SOURCE];
    const extensions = (opts.extensions ?? []).map((ext) => (ext.startsWith(".") ? ext.toLowerCase() : `.${ext.toLowerCase()}`));

    for (const ext of extensions) {
      if (extensionIndex.has(ext)) {
        throw new Error(`Extension "${ext}" is already owned by plugin "${extensionIndex.get(ext)}".`);
      }
    }

    const session = createModHostSession<
      typeof SUPERIMG_PLUGIN_CONTRACT.exportDefinitions,
      typeof SUPERIMG_PLUGIN_CONTRACT.askDefinitions,
      SuperImgPluginAskContext,
      string
    >({
      modId: opts.id,
      version: opts.version,
      contract: SUPERIMG_PLUGIN_CONTRACT,
      engine,
      bundleSha256: built.sha256,
      askInstallation: hostAsks.installation,
      uses: normalizedUses,
      reads,
      realizedExports,
      admitAsks,
      scopeKey: (scope) => scope,
      viewFns: ["inspectorView"],
      ...(opts.data !== undefined ? { data: opts.data } : {}),
    });

    const entry: RegisteredPlugin = {
      id: opts.id,
      version: opts.version,
      bundleSha256: built.sha256,
      extensions,
      realizedExports,
      session,
    };
    plugins.set(opts.id, entry);
    for (const ext of extensions) extensionIndex.set(ext, opts.id);

    return {
      id: entry.id,
      version: entry.version,
      bundleSha256: entry.bundleSha256,
      extensions: entry.extensions,
      realizedExports: entry.realizedExports,
      receipt: session.receipt,
      formattedReceipt: formatReceipt(session.receipt, { title: `${entry.id}@${entry.version}` }),
    };
  }

  function findTransformPlugin(filePath: string): RegisteredPlugin | undefined {
    const lower = filePath.toLowerCase();
    for (const [ext, pluginId] of extensionIndex) {
      if (lower.endsWith(ext)) {
        return plugins.get(pluginId);
      }
    }
    const simpleExt = extname(lower);
    const directId = extensionIndex.get(simpleExt);
    return directId ? plugins.get(directId) : undefined;
  }

  async function transformSource(
    filePath: string,
    sourceText: string,
  ): Promise<SuperImgTransformResult | null> {
    const plugin = findTransformPlugin(filePath);
    if (!plugin || !plugin.realizedExports.includes("transform")) return null;

    const askCtx: SuperImgPluginAskContext = {
      pluginId: plugin.id,
      dependencies: new Map<string, string>(),
      findings: [],
    };
    const beforeProposals = hostAsks.proposals.length;

    const result = await plugin.session.callExport("transform", filePath, ({ data }) => ({
      filePath,
      sourceText,
      ext: extname(filePath).toLowerCase(),
      projectRoot,
      ...(data !== undefined ? { data } : {}),
    }));

    if (result.asks && result.asks.length > 0) {
      await plugin.session.invokeAsks(result.asks, askCtx);
    }

    if (result.dependencies) {
      for (const dep of result.dependencies) {
        const contained = resolveContainedProjectFile(projectRoot, dep);
        if (!askCtx.dependencies.has(contained)) {
          const sha256 = createHash("sha256").update(readFileSync(contained)).digest("hex");
          askCtx.dependencies.set(contained, sha256);
        }
      }
    }

    const findings: CraftFinding[] = [
      ...askCtx.findings,
      ...(result.findings ?? []).map((f) => ({
        severity: f.severity,
        code: f.code,
        message: f.message,
        suggestion: f.suggestion ?? "",
        source: "plugin" as const,
        ...(f.atSeconds !== undefined ? { atSeconds: f.atSeconds } : {}),
        ...(f.partId !== undefined ? { partId: f.partId } : {}),
        ...(f.entity !== undefined ? { entity: f.entity } : {}),
        ...(f.sourceRef !== undefined ? { sourceRef: f.sourceRef } : {}),
        ...(f.origin !== undefined ? { origin: f.origin } : {}),
      })),
    ];

    return {
      code: result.code,
      ...(result.loader ? { loader: result.loader } : {}),
      dependencies: [...askCtx.dependencies.entries()].map(([path, sha256]) => ({ path, sha256 })),
      findings,
      proposals: hostAsks.proposals.slice(beforeProposals),
    };
  }

  /**
   * Build Rolldown plugins ready to splice into `@superimg/core`'s bundler
   * (`options.plugins`, which executes before `superimg-input-snapshot`).
   */
  function toRolldownPlugins() {
    const extensions = [...extensionIndex.keys()];
    if (extensions.length === 0) return [];
    return [
      {
        name: "superimg-sigil-transform",
        async load(this: { addWatchFile?: (id: string) => void }, id: string) {
          const cleanId = id.split("?", 1)[0] ?? id;
          const plugin = findTransformPlugin(cleanId);
          if (!plugin) return null;
          const contained = resolveContainedProjectFile(projectRoot, cleanId);
          const sourceText = readFileSync(contained, "utf8");
          const transformed = await transformSource(contained, sourceText);
          if (!transformed) return null;
          if (typeof this.addWatchFile === "function") {
            for (const dep of transformed.dependencies) {
              this.addWatchFile(dep.path);
            }
          }
          return {
            code: transformed.code,
            moduleType: transformed.loader === "ts" ? "ts" : "js",
          };
        },
      },
    ];
  }

  async function runChecks(
    sourcePath: string,
    context: Pick<CraftCriticContext, "outline" | "frames">,
  ): Promise<readonly CraftFinding[]> {
    const out: CraftFinding[] = [];
    for (const plugin of plugins.values()) {
      if (!plugin.realizedExports.includes("check")) continue;
      const askCtx: SuperImgPluginAskContext = {
        pluginId: plugin.id,
        dependencies: new Map(),
        findings: [],
      };
      const res = await plugin.session.callExport("check", sourcePath, ({ data }) => ({
        sourcePath,
        outline: context.outline as unknown as Json[],
        frames: context.frames.map((f) => ({
          seconds: f.seconds,
          frame: f.frame,
          visibleText: f.visibleText,
          wordCount: f.wordCount,
          visibleLeafCount: f.visibleLeafCount,
          focalCentroid: f.focalCentroid,
        })) as unknown as Json[],
        ...(data !== undefined ? { data } : {}),
      }));
      if (res.asks && res.asks.length > 0) {
        await plugin.session.invokeAsks(res.asks, askCtx);
      }
      out.push(...askCtx.findings);
      for (const f of res.findings) {
        out.push({
          severity: f.severity,
          code: f.code,
          message: f.message,
          suggestion: f.suggestion ?? "",
          source: "plugin",
          ...(f.atSeconds !== undefined ? { atSeconds: f.atSeconds } : {}),
          ...(f.partId !== undefined ? { partId: f.partId } : {}),
          ...(f.entity !== undefined ? { entity: f.entity } : {}),
          ...(f.sourceRef !== undefined ? { sourceRef: f.sourceRef } : {}),
          ...(f.origin !== undefined ? { origin: f.origin } : {}),
        });
      }
    }
    return out;
  }

  async function describeSource(sourcePath: string, sourceText?: string) {
    const results: Array<{ pluginId: string; title?: string; parts?: readonly Json[]; metadata?: Json }> = [];
    for (const plugin of plugins.values()) {
      if (!plugin.realizedExports.includes("describe")) continue;
      const res = await plugin.session.callExport("describe", sourcePath, ({ data }) => ({
        sourcePath,
        ...(sourceText !== undefined ? { sourceText } : {}),
        ...(data !== undefined ? { data } : {}),
      }));
      results.push({
        pluginId: plugin.id,
        ...(res.title !== undefined ? { title: res.title } : {}),
        ...(res.parts !== undefined ? { parts: res.parts } : {}),
        ...(res.metadata !== undefined ? { metadata: res.metadata } : {}),
      });
    }
    return results;
  }

  async function getInspectorView(
    pluginId: string,
    input: { scopeKey: string; frame: number; seconds: number },
  ): Promise<{ readonly blocks: readonly Json[] }> {
    const plugin = plugins.get(pluginId);
    if (!plugin) throw new Error(`Unknown plugin "${pluginId}"`);
    return await plugin.session.callView("inspectorView", input.scopeKey, ({ data }) => ({
      scopeKey: input.scopeKey,
      frame: input.frame,
      seconds: input.seconds,
      ...(data !== undefined ? { data } : {}),
    }));
  }

  async function invokePluginAsk<K extends SuperImgPluginAskAlias>(
    pluginId: string,
    ask: K,
    input: Parameters<RegisteredPlugin["session"]["invokeAsk"]>[1],
    mode?: "direct" | "request",
  ) {
    const plugin = plugins.get(pluginId);
    if (!plugin) throw new Error(`Unknown plugin "${pluginId}"`);
    const askCtx: SuperImgPluginAskContext = {
      pluginId,
      dependencies: new Map(),
      findings: [],
    };
    const outcome = await plugin.session.invokeAsk(
      ask as never,
      input as never,
      askCtx,
      mode ? { mode } : undefined,
    );
    return {
      outcome,
      dependencies: [...askCtx.dependencies.entries()].map(([path, sha256]) => ({ path, sha256 })),
      findings: askCtx.findings,
    };
  }

  function upgradePluginAsks(
    pluginId: string,
    upgradeOpts: {
      readonly uses: readonly ModAskUse<typeof SUPERIMG_PLUGIN_CONTRACT.askDefinitions>[];
      readonly reads?: readonly string[];
      readonly allowWidening?: boolean;
    },
  ): {
    readonly status: "rebound" | "needs-reapproval" | "unrealized";
    readonly receipt?: ModReceipt;
    readonly nextReceipt?: ModReceipt;
    readonly diff?: ReceiptDiff;
    readonly formattedDiff?: string;
  } {
    const plugin = plugins.get(pluginId);
    if (!plugin) throw new Error(`Unknown plugin "${pluginId}"`);
    const res = plugin.session.upgradeAsks({
      uses: normalizeUses(upgradeOpts.uses),
      ...(upgradeOpts.reads ? { reads: upgradeOpts.reads } : {}),
      admit: admitAsks,
      ...(upgradeOpts.allowWidening !== undefined ? { allowWidening: upgradeOpts.allowWidening } : {}),
    });
    if (res.status === "needs-reapproval") {
      return {
        status: "needs-reapproval",
        nextReceipt: res.nextReceipt,
        diff: res.diff,
        formattedDiff: formatReceiptDiff(res.diff, { title: pluginId }),
      };
    }
    if (res.status === "rebound") {
      return {
        status: "rebound",
        receipt: res.receipt,
        diff: res.diff,
      };
    }
    return { status: "unrealized" };
  }

  async function rebindPlugin(
    pluginId: string,
    next: Pick<RegisterSuperImgPluginOptions, "source" | "entryPath" | "built" | "engine">,
  ): Promise<{ readonly bundleSha256: string }> {
    const plugin = plugins.get(pluginId);
    if (!plugin) throw new Error(`Unknown plugin "${pluginId}"`);
    const built = await buildPluginBundle(next);
    const engine = next.engine ?? makeRunner(built);
    plugin.session.rebindEngine({ engine, bundleSha256: built.sha256 });
    plugin.bundleSha256 = built.sha256;
    return { bundleSha256: built.sha256 };
  }

  async function verifyPluginStateless(
    sourceOrBuilt: string | BuiltMod,
    calls: readonly TraceCall[],
  ): Promise<VerifyStatelessResult> {
    const built = typeof sourceOrBuilt === "string"
      ? await buildSource(sourceOrBuilt, { loader: "ts", resolveDir: projectRoot })
      : sourceOrBuilt;
    return await verifyStateless(built, calls, { runtime });
  }

  function listPlugins(): readonly SuperImgPluginInfo[] {
    return [...plugins.values()].map((p) => ({
      id: p.id,
      version: p.version,
      bundleSha256: p.bundleSha256,
      extensions: p.extensions,
      realizedExports: p.realizedExports,
      receipt: p.session.receipt,
      formattedReceipt: formatReceipt(p.session.receipt, { title: `${p.id}@${p.version}` }),
    }));
  }

  function listProposals(): readonly ProposalRecord[] {
    return [...hostAsks.proposals];
  }

  function getStats(pluginId: string) {
    const plugin = plugins.get(pluginId);
    if (!plugin) throw new Error(`Unknown plugin "${pluginId}"`);
    return plugin.session.stats;
  }

  function appliedEditCount(): number {
    return hostAsks.appliedEdits();
  }

  async function close(): Promise<void> {
    await Promise.all([...plugins.values()].map((p) => p.session.close()));
    plugins.clear();
    extensionIndex.clear();
  }

  return {
    projectRoot,
    registerPlugin,
    transformSource,
    toRolldownPlugins,
    runChecks,
    describeSource,
    getInspectorView,
    invokePluginAsk,
    upgradePluginAsks,
    rebindPlugin,
    verifyPluginStateless,
    listPlugins,
    listProposals,
    getStats,
    appliedEditCount,
    close,
  };
}

export type SuperImgPluginHost = ReturnType<typeof createSuperImgPluginHost>;
export type { CraftCritic, BuiltMod, VerifyStatelessResult };
