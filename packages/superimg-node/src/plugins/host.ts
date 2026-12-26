//! Layer 2: Sealed executable Sigil plugin host built on Boundary two-seam
//! contracts (`createPluginHostSession` + `definePluginHost` + `verifyStateless`).
//!
//! Security & isolation guarantees:
//! - Plugins execute in a sealed, step-budgeted Sigil isolate (never imported directly into the host).
//! - `readProjectFile` enforces canonical `realpath` containment strictly inside `projectRoot`
//!   and records every read file's path + SHA-256 into the plugin execution's dependency ledger.
//! - `proposeEdit` is bound strictly in Boundary `mode: "request"` via `createControlRequester`
//!   — plugins can propose edits for owner review, NEVER mutate project files directly.
//! - `upgradePluginAsks` refuses silent permission widening (`needs-reapproval` + `ReceiptDiff`).
//! - Proposal records are attributed only through Sigil's validated `proposalRef`
//!   (`id` + `proposalDigest`); outcomes without one stay unattributed, never guessed.
//! - `stepPlugin` runs the stateful `step` export, its asks, and the state commit in one
//!   `runLocked` turn per scope, so concurrent steps on a scope never lose an update.
//! - Runner images are temporary and owned by each runner unless the caller supplies `imageDir`.
//! - `toRolldownPlugins()` adapts `transform` plugins into Rolldown plugins spliced before
//!   `superimg-input-snapshot` in `@superimg/core`'s bundler.

import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { extname, resolve } from "node:path";
import {
  admitAll,
  type Admission,
  type InteractionInstallation,
} from "@foxworth/boundary";
import {
  createControlRequester,
  digestControlRealization,
  type ControlHost,
  type ControlJournal,
  type ProposalRecord,
} from "@foxworth/boundary/control";
import {
  buildMod,
  buildSource,
  createRunner,
  verifyStateless,
  type BuiltMod,
  type Engine,
  type Json,
  type RunnerOptions,
  type TraceCall,
  type VerifyStatelessResult,
} from "@foxworth/sigil";
import {
  createPluginHostSession,
  definePluginHost,
  formatReceipt,
  type PluginHostSession,
  type PluginReceipt,
  type CommitRevisionResult,
  type RevisionApproval,
  type StagedRevision,
} from "@foxworth/sigil/host";
import { createContainedFs, ContainedFsError } from "@foxworth/sigil/host/node";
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
  /**
   * How inline `source` resolves imports. `"guest-only"` (default) builds one guest file whose only
   * imports are static `@foxworth/sigil/mod` helpers, independent of the working directory.
   * `"project"` bundles project-relative imports from `projectRoot`. `entryPath` always bundles normally.
   */
  readonly imports?: SuperImgPluginSourceImports;
  /**
   * Host modules a guest-only `source` may import, by specifier (e.g. `"../lib/shared.ts"` or a package name).
   * Values are file paths (relative paths resolve from `projectRoot`) or file URLs. A custom list replaces the
   * SDK default, so add `"@foxworth/sigil/mod": true` to keep it. Requires `imports: "guest-only"`.
   */
  readonly helpers?: SuperImgPluginHelpers;
  /** Wrap a guest-only `source` with an adapter module's named export (path resolves from `projectRoot`). */
  readonly adapter?: SuperImgPluginAdapter;
  /** Path to a plugin entry file to build & seal via Sigil. */
  readonly entryPath?: string;
  /** Pre-built sealed Sigil bundle. */
  readonly built?: BuiltMod;
  /** File extensions handled by this plugin's `transform` export (e.g. `[".custom"]`). */
  readonly extensions?: readonly string[];
  /** Export aliases realized by this plugin. */
  readonly realizedExports?: readonly SuperImgPluginExportAlias[];
  /** Selected host asks. `proposeEdit` can only be selected as a request. */
  readonly asks?: SuperImgPluginAskSelection;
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
  /** Hard byte ceiling for each scope's `step` state (Sigil default 64 KiB). */
  readonly maxStateBytes?: number;
}

export interface SuperImgPluginStepOptions {
  /** State and lock scope, e.g. a project, take, or session id. */
  readonly scope: string;
  /** JSON event passed to the plugin's `step` export. */
  readonly event: Json;
  /**
   * Decide inside the scope lock whether to commit the returned state (e.g. the host's
   * snapshot is still current). Asks already ran; returning `false` only skips the save.
   */
  readonly shouldCommit?: (output: { readonly state: Json }) => boolean;
}

export interface SuperImgPluginStepResult {
  readonly scope: string;
  /** State returned by the plugin for this step. */
  readonly state: Json;
  /** Whether `state` was committed for `scope`. */
  readonly committed: boolean;
  readonly findings: readonly CraftFinding[];
  readonly outcomes: readonly Json[];
  readonly proposals: readonly ProposalRecord[];
  readonly unattributedProposals: readonly Json[];
  readonly revision: string;
}

export type SuperImgPluginSourceImports = "guest-only" | "project";
export type SuperImgPluginHelpers = Readonly<Record<string, string | URL | true>>;
export interface SuperImgPluginAdapter {
  readonly path: string | URL;
  readonly export: string;
}



export interface SuperImgPluginAskSelection {
  readonly direct?: readonly ("readProjectFile" | "recordFinding")[];
  readonly request?: readonly "proposeEdit"[];
}

export interface SuperImgPluginInfo {
  readonly id: string;
  readonly version: string;
  readonly bundleSha256: string;
  readonly scanned: boolean;
  readonly containment?: Engine["containment"];
  readonly extensions: readonly string[];
  readonly realizedExports: readonly SuperImgPluginExportAlias[];
  readonly receipt: PluginReceipt;
  readonly formattedReceipt: string;
}

export interface SuperImgTransformResult {
  readonly filePath: string;
  readonly code: string;
  readonly loader?: "ts" | "js";
  readonly dependencies: ReadonlyArray<{ readonly path: string; readonly sha256: string }>;
  readonly findings: readonly CraftFinding[];
  /** Ordered outcomes for asks emitted by this transform, pinned to its revision. */
  readonly outcomes: readonly Json[];
  /** Host records matched by validated `proposalRef` (`id` + `proposalDigest`), in outcome order. */
  readonly proposals: readonly ProposalRecord[];
  /** Proposed outcomes that carried no `proposalRef`; their attribution is unknown. */
  readonly unattributedProposals: readonly Json[];
  readonly revision: string;
}

export interface SuperImgPluginHostOptions {
  readonly projectRoot: string;
  /** Existing writable parent for each runner's temporary image directory (defaults to the OS temp dir). Removed on close. */
  readonly imageRoot?: string;
  /** Caller-owned persistent image directory. Never removed by the host. Mutually exclusive with `imageRoot`. */
  readonly imageDir?: string;
  /** Maximum inline guest source size for `imports: "guest-only"` builds. */
  readonly maxSourceBytes?: number;
  /** `"node"` (default), or the command and transport module of a host-supplied runtime such as Bare. */
  readonly runtime?: RunnerOptions["runtime"];
  readonly admitAsks?: Admission<SuperImgPluginAskContext>;
  readonly limit?: number;
  readonly deadlineMs?: number;
}

/** Resolve `requestedPath` strictly inside `projectRoot`, rejecting traversal, dotfiles, and symlink escapes. */
export function resolveContainedProjectFile(projectRoot: string, requestedPath: string): string {
  return createContainedFs({ root: projectRoot, allowAbsolute: true }).resolve(requestedPath);
}

function selectPluginAsks(selection: SuperImgPluginAskSelection | undefined) {
  return SUPERIMG_PLUGIN_CONTRACT.askModule.select({
    direct: [...(selection?.direct ?? [])],
    request: [...(selection?.request ?? [])],
  });
}

function createHostAskInstallation(projectRoot: string): {
  readonly installation: InteractionInstallation<SuperImgPluginAskContext>;
  readonly proposals: ProposalRecord[];
  readonly proposalsById: ReadonlyMap<string, ProposalRecord>;
  readonly appliedEdits: () => number;
} {
  let applied = 0;
  let nextProposal = 0;
  const proposals: ProposalRecord[] = [];
  const proposalsById = new Map<string, ProposalRecord>();
  const journal: Pick<ControlJournal, "nextId" | "createProposal"> = {
    nextId: (_kind: string) => `superimg-proposal-${++nextProposal}`,
    createProposal: async (record) => {
      if (proposalsById.has(record.id)) throw new Error(`Duplicate SuperImg proposal id "${record.id}".`);
      proposals.push(record);
      proposalsById.set(record.id, record);
      return { kind: "created", record } as const;
    },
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

  const guestFs = createContainedFs({ root: projectRoot });

  const host = definePluginHost({
    contract: SUPERIMG_PLUGIN_CONTRACT,
    installationId: "superimg-host-asks",
    version: "1",
    direct: {
      readProjectFile: async (input: { path: string }, ctx: SuperImgPluginAskContext) => {
        const resolved = guestFs.resolve(input.path);
        const bytes = await guestFs.readFile(input.path);
        const sha256 = createHash("sha256").update(bytes).digest("hex");
        const relPath = guestFs.relative(resolved);
        ctx.dependencies.set(resolved, sha256);
        return { path: relPath, text: bytes.toString("utf8"), sha256 };
      },
      recordFinding: (input: Parameters<typeof recordFindingImplementation>[0], ctx: SuperImgPluginAskContext) => recordFindingImplementation(input, ctx),
    },
    request: {
      requester: (inspect: ControlHost<SuperImgPluginAskContext>["inspect"]) =>
        createControlRequester<string, SuperImgPluginAskContext>(
          {
            journal,
            clock: { now: () => Date.now() },
            policy: {
              identify: (actor) => actor,
              request: () => ({ allow: true }),
            },
          },
          {
            inspect,
            resolve: (target) => ({
              target,
              hook: editControl.hook,
              parseInput: (v) => v,
              parseState: (v) => v,
              parsePreview: (v) => v,
              parseOutput: (v) => v,
            }),
          },
        ),
      contributions: {
        proposeEdit: {
          interaction: SUPERIMG_PLUGIN_CONTRACT.asks.handles.proposeEdit,
          control: editControl,
          executionRealizationId: "superimg.proposeEdit:execute:1",
          actor: (ctx: SuperImgPluginAskContext) => ctx.pluginId,
        },
      },
    },
  });
  function recordFindingImplementation(input: {
    severity: "info" | "warning" | "error";
    code: string;
    message: string;
    suggestion?: string;
    atSeconds?: number;
    partId?: string;
    entity?: string;
    sourceRef?: string;
    origin?: { file: string; line?: number; column?: number; path?: string; blockId?: string };
  }, ctx: SuperImgPluginAskContext) {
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
  }

  return {
    installation: host.installation,
    proposals,
    proposalsById,
    appliedEdits: () => applied,
  };
}

interface ProposalRef {
  readonly id: string;
  readonly proposalDigest: string;
}

function readProposalRef(item: object): ProposalRef | undefined {
  if (!Object.hasOwn(item, "proposalRef")) return undefined;
  const ref = (item as { proposalRef?: unknown }).proposalRef;
  if (typeof ref !== "object" || ref === null || Array.isArray(ref)) {
    throw new Error("Sigil returned a malformed proposalRef.");
  }
  const { id, proposalDigest } = ref as Record<string, unknown>;
  if (typeof id !== "string" || typeof proposalDigest !== "string") {
    throw new Error("Sigil returned a malformed proposalRef.");
  }
  return { id, proposalDigest };
}

/**
 * Attribute proposed outcomes to host records strictly by `proposalRef.id` and verify the
 * record's `proposalDigest`. Outcomes without a reference are kept as unknown attribution.
 */
export function attributeProposals(
  items: readonly object[],
  records: ReadonlyMap<string, ProposalRecord>,
): { readonly proposals: ProposalRecord[]; readonly unattributed: Json[] } {
  const proposals: ProposalRecord[] = [];
  const unattributed: Json[] = [];
  for (const item of items) {
    const ref = readProposalRef(item);
    if (!ref) {
      unattributed.push(item as unknown as Json);
      continue;
    }
    const record = records.get(ref.id);
    if (!record) throw new Error(`Sigil proposalRef "${ref.id}" has no matching host proposal record.`);
    if (record.proposalDigest !== ref.proposalDigest) {
      throw new Error(`Sigil proposalRef "${ref.id}" digest does not match the host proposal record.`);
    }
    proposals.push(record);
  }
  return { proposals, unattributed };
}

interface RegisteredPlugin {
  readonly id: string;
  readonly version: string;
  bundleSha256: string;
  scanned: boolean;
  containment?: Engine["containment"];
  readonly extensions: readonly string[];
  readonly realizedExports: readonly SuperImgPluginExportAlias[];
  readonly session: PluginHostSession<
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
  const projectFs = createContainedFs({ root: projectRoot, allowAbsolute: true });
  const runtime = options.runtime ?? "node";
  const admitAsks = options.admitAsks ?? admitAll;
  const hostAsks = createHostAskInstallation(projectRoot);
  if (options.imageDir !== undefined && options.imageRoot !== undefined) {
    throw new TypeError("Choose either a caller-owned imageDir or a temporary imageRoot, not both.");
  }
  const images: Pick<RunnerOptions, "images" | "imageRoot" | "imageDir"> = options.imageDir !== undefined
    ? { imageDir: resolve(options.imageDir) }
    : { images: "temporary", ...(options.imageRoot !== undefined ? { imageRoot: resolve(options.imageRoot) } : {}) };
  const plugins = new Map<string, RegisteredPlugin>();
  const extensionIndex = new Map<string, string>();
  const pendingIds = new Set<string>();
  const pendingExtensions = new Map<string, string>();
  let closed = false;

  async function buildPluginBundle(
    opts: Pick<RegisterSuperImgPluginOptions, "source" | "entryPath" | "built" | "imports" | "helpers" | "adapter">,
  ): Promise<BuiltMod> {
    if (opts.built) return opts.built;
    if (opts.source !== undefined) return await buildInlineSource(opts.source, opts.imports, opts);
    if (opts.entryPath !== undefined) {
      const absEntry = resolve(projectRoot, opts.entryPath);
      return await buildMod(absEntry);
    }
    throw new TypeError("Plugin registration requires one of `source`, `entryPath`, or `built`.");
  }

  function projectFile(target: string | URL): string | URL {
    return typeof target === "string" && !target.startsWith("file:") ? resolve(projectRoot, target) : target;
  }

  async function buildInlineSource(
    source: string,
    imports: SuperImgPluginSourceImports = "guest-only",
    guest: Pick<RegisterSuperImgPluginOptions, "helpers" | "adapter"> = {},
  ): Promise<BuiltMod> {
    if (imports === "project") {
      if (guest.helpers !== undefined || guest.adapter !== undefined) {
        throw new TypeError('Plugin `helpers` and `adapter` require imports: "guest-only".');
      }
      return await buildSource(source, { loader: "ts", imports: "project", resolveDir: projectRoot });
    }
    if (imports !== "guest-only") throw new TypeError(`Unknown plugin source imports mode "${String(imports)}".`);
    let helpers: Record<string, string | URL | true> | undefined;
    if (guest.helpers !== undefined) {
      helpers = {};
      for (const [name, target] of Object.entries(guest.helpers)) helpers[name] = target === true ? true : projectFile(target);
    }
    const adapter = guest.adapter === undefined ? undefined : { path: projectFile(guest.adapter.path), export: guest.adapter.export };
    return await buildSource(source, {
      loader: "ts",
      imports: "guest-only",
      ...(options.maxSourceBytes !== undefined ? { maxSourceBytes: options.maxSourceBytes } : {}),
      ...(helpers !== undefined ? { helpers } : {}),
      ...(adapter !== undefined ? { adapter } : {}),
    });
  }

  function assertOpen(): void {
    if (closed) throw new Error("SuperImg plugin host is closed.");
  }

  function makeRunner(built: BuiltMod, limit?: number, deadlineMs?: number): Engine {
    return createRunner({
      mod: built,
      runtime,
      ...images,
      ...(limit ?? options.limit ? { limit: limit ?? options.limit } : {}),
      ...(deadlineMs ?? options.deadlineMs ? { deadlineMs: deadlineMs ?? options.deadlineMs } : {}),
    });
  }

  async function registerPlugin(opts: RegisterSuperImgPluginOptions): Promise<SuperImgPluginInfo> {
    assertOpen();
    if (plugins.has(opts.id) || pendingIds.has(opts.id)) {
      throw new Error(`Plugin "${opts.id}" is already registered.`);
    }
    const selection = selectPluginAsks(opts.asks);
    const realizedExports = opts.realizedExports ?? (["transform", "check", "describe", "inspectorView"] as const);
    const reads = opts.reads ?? [SUPERIMG_PLUGIN_FOOTPRINTS.MEDIA_SOURCE];
    const extensions = (opts.extensions ?? []).map((ext) => (ext.startsWith(".") ? ext.toLowerCase() : `.${ext.toLowerCase()}`));
    for (const ext of extensions) {
      const owner = extensionIndex.get(ext) ?? pendingExtensions.get(ext);
      if (owner !== undefined) {
        throw new Error(`Extension "${ext}" is already owned by plugin "${owner}".`);
      }
    }
    pendingIds.add(opts.id);
    for (const ext of extensions) pendingExtensions.set(ext, opts.id);
    let ownedEngine: Engine | undefined;
    try {
      const built = await buildPluginBundle(opts);
      assertOpen();
      ownedEngine = opts.engine ? undefined : makeRunner(built, opts.limit, opts.deadlineMs);
      const engine = opts.engine ?? ownedEngine!;

      const session = createPluginHostSession<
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
        selection,
        reads,
        realizedExports,
        admitAsks,
        scopeKey: (scope) => scope,
        viewFns: ["inspectorView"],
        ...(opts.data !== undefined ? { data: opts.data } : {}),
        ...(opts.maxStateBytes !== undefined ? { stateBudget: { maxBytes: opts.maxStateBytes } } : {}),
      });
      ownedEngine = undefined;
      return publishPlugin({
        id: opts.id,
        version: opts.version,
        bundleSha256: built.sha256,
        scanned: built.scanned,
        containment: engine.containment,
        extensions,
        realizedExports,
        session,
      });
    } catch (error) {
      // A runner that never reached a session still owns temporary images; release them.
      if (ownedEngine) await ownedEngine.close().catch(() => undefined);
      throw error;
    } finally {
      pendingIds.delete(opts.id);
      for (const ext of extensions) {
        if (pendingExtensions.get(ext) === opts.id) pendingExtensions.delete(ext);
      }
    }
  }

  function publishPlugin(entry: RegisteredPlugin): SuperImgPluginInfo {
    plugins.set(entry.id, entry);
    for (const ext of entry.extensions) extensionIndex.set(ext, entry.id);

    return {
      id: entry.id,
      version: entry.version,
      bundleSha256: entry.bundleSha256,
      scanned: entry.scanned,
      ...(entry.containment !== undefined ? { containment: entry.containment } : {}),
      extensions: entry.extensions,
      realizedExports: entry.realizedExports,
      receipt: entry.session.receipt,
      formattedReceipt: formatReceipt(entry.session.receipt, { title: `${entry.id}@${entry.version}`, includeFingerprints: true }),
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
    const operation = await plugin.session.run("transform", {
      context: filePath,
      askContext: askCtx,
      buildInput: ({ data }) => ({
        filePath,
        sourceText,
        ext: extname(filePath).toLowerCase(),
        projectRoot,
        ...(data !== undefined ? { data } : {}),
      }),
    });
    const result = operation.output;
    const attributed = attributeProposals(operation.proposals, hostAsks.proposalsById);

    if (result.dependencies) {
      for (const dep of result.dependencies) {
        const contained = projectFs.resolve(dep);
        if (!askCtx.dependencies.has(contained)) {
          const sha256 = createHash("sha256").update(await projectFs.readFile(contained)).digest("hex");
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
      filePath,
      code: result.code,
      ...(result.loader ? { loader: result.loader } : {}),
      dependencies: [...askCtx.dependencies.entries()].map(([path, sha256]) => ({ path, sha256 })),
      findings,
      outcomes: operation.outcomes as unknown as readonly Json[],
      proposals: attributed.proposals,
      unattributedProposals: attributed.unattributed,
      revision: operation.revision.revisionDigest,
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
          const canonicalId = (() => {
            try {
              return realpathSync(cleanId);
            } catch {
              return cleanId;
            }
          })();
          const contained = projectFs.resolve(canonicalId);
          const sourceText = await projectFs.readText(contained);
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
      const operation = await plugin.session.run("check", {
        context: sourcePath,
        askContext: askCtx,
        buildInput: ({ data }) => ({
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
        }),
      });
      const res = operation.output;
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
    return await plugin.session.callView("inspectorView", input.scopeKey, ({ data, state }) => ({
      scopeKey: input.scopeKey,
      frame: input.frame,
      seconds: input.seconds,
      state,
      ...(data !== undefined ? { data } : {}),
    }));
  }

  function toCraftFinding(f: {
    severity: "info" | "warning" | "error";
    code: string;
    message: string;
    suggestion?: string;
    atSeconds?: number;
    partId?: string;
    entity?: string;
    sourceRef?: string;
    origin?: { file: string; line?: number; column?: number; path?: string; blockId?: string };
  }): CraftFinding {
    return {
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
    };
  }

  function statefulPlugin(pluginId: string): RegisteredPlugin {
    const plugin = plugins.get(pluginId);
    if (!plugin) throw new Error(`Unknown plugin "${pluginId}"`);
    if (!plugin.realizedExports.includes("step")) {
      throw new Error(`Plugin "${pluginId}" does not realize the stateful "step" export.`);
    }
    return plugin;
  }

  /**
   * Run one stateful turn: the `step` export, the asks it returns, and the state commit
   * all hold the scope lock, so a concurrent step on the same scope sees this one's state.
   */
  async function stepPlugin(pluginId: string, step: SuperImgPluginStepOptions): Promise<SuperImgPluginStepResult> {
    const plugin = statefulPlugin(pluginId);
    return await plugin.session.runLocked(step.scope, async (turn) => {
      const askCtx: SuperImgPluginAskContext = { pluginId, dependencies: new Map(), findings: [] };
      const operation = await turn.run("step", {
        askContext: askCtx,
        buildInput: ({ scopeKey, state, data }) => ({
          scopeKey,
          state,
          event: step.event,
          ...(data !== undefined ? { data } : {}),
        }),
      });
      const output = operation.output;
      const committed = step.shouldCommit ? step.shouldCommit({ state: output.state }) : true;
      if (committed) turn.setState(output.state);
      const attributed = attributeProposals(operation.proposals, hostAsks.proposalsById);
      return {
        scope: step.scope,
        state: output.state,
        committed,
        findings: [...askCtx.findings, ...(output.findings ?? []).map(toCraftFinding)],
        outcomes: operation.outcomes as unknown as readonly Json[],
        proposals: attributed.proposals,
        unattributedProposals: attributed.unattributed,
        revision: operation.revision.revisionDigest,
      };
    });
  }

  /** Committed `step` state for a scope (`null` before the first commit). */
  function getPluginState(pluginId: string, scope: string): Json {
    return statefulPlugin(pluginId).session.getState(scope);
  }

  /** Load previously persisted state for a scope, e.g. after a restart. Budget limits apply. */
  function restorePluginState(pluginId: string, scope: string, state: Json): void {
    statefulPlugin(pluginId).session.setState(scope, state);
  }

  function clearPluginState(pluginId: string, scope: string): boolean {
    return statefulPlugin(pluginId).session.deleteState(scope);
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

  async function upgradePluginAsks(
    pluginId: string,
    upgradeOpts: {
      readonly asks: SuperImgPluginAskSelection;
      readonly reads?: readonly string[];
      /** Approval is created against the exact staged candidate review. */
      readonly approve?: (review: StagedRevision) => RevisionApproval | undefined;
    },
  ): Promise<CommitRevisionResult> {
    const plugin = plugins.get(pluginId);
    if (!plugin) throw new Error(`Unknown plugin "${pluginId}"`);
    const staged = await plugin.session.stageRevision({
      selection: selectPluginAsks(upgradeOpts.asks),
      ...(upgradeOpts.reads ? { reads: upgradeOpts.reads } : {}),
    });
    if (staged.status !== "staged") return staged;
    try {
      const approval = upgradeOpts.approve?.(staged);
      return plugin.session.commitRevision(staged, approval ? { approval } : {});
    } finally {
      await staged.dispose();
    }
  }

  async function rebindPlugin(
    pluginId: string,
    next: Pick<RegisterSuperImgPluginOptions, "source" | "entryPath" | "built" | "engine" | "imports" | "helpers" | "adapter">,
  ): Promise<{ readonly bundleSha256: string }> {
    const plugin = plugins.get(pluginId);
    if (!plugin) throw new Error(`Unknown plugin "${pluginId}"`);
    const built = await buildPluginBundle(next);
    assertOpen();
    const ownedEngine = next.engine ? undefined : makeRunner(built);
    try {
      plugin.session.rebindEngine({ engine: next.engine ?? ownedEngine!, bundleSha256: built.sha256 });
    } catch (error) {
      if (ownedEngine) await ownedEngine.close().catch(() => undefined);
      throw error;
    }
    plugin.bundleSha256 = built.sha256;
    plugin.scanned = built.scanned;
    plugin.containment = (next.engine ?? ownedEngine)?.containment;
    return { bundleSha256: built.sha256 };
  }

  /** Verify calls named as `{ fn, input }` (positional `args` remain available at the low level). */
  async function verifyPluginStateless(
    sourceOrBuilt: string | BuiltMod,
    calls: readonly TraceCall[],
    verifyOpts: Pick<RegisterSuperImgPluginOptions, "imports" | "helpers" | "adapter"> = {},
  ): Promise<VerifyStatelessResult> {
    const built = typeof sourceOrBuilt === "string"
      ? await buildInlineSource(sourceOrBuilt, verifyOpts.imports, verifyOpts)
      : sourceOrBuilt;
    return await verifyStateless(built, calls, { runtime, ...images });
  }

  function listPlugins(): readonly SuperImgPluginInfo[] {
    return [...plugins.values()].map((p) => ({
      id: p.id,
      version: p.version,
      bundleSha256: p.bundleSha256,
      scanned: p.scanned,
      ...(p.containment !== undefined ? { containment: p.containment } : {}),
      extensions: p.extensions,
      realizedExports: p.realizedExports,
      receipt: p.session.receipt,
      formattedReceipt: formatReceipt(p.session.receipt, { title: `${p.id}@${p.version}`, includeFingerprints: true }),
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
    if (closed) return;
    closed = true;
    try {
      await Promise.all([...plugins.values()].map((p) => p.session.close()));
    } finally {
      plugins.clear();
      extensionIndex.clear();
    }
  }

  return {
    projectRoot,
    registerPlugin,
    transformSource,
    toRolldownPlugins,
    runChecks,
    describeSource,
    getInspectorView,
    stepPlugin,
    getPluginState,
    restorePluginState,
    clearPluginState,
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
export { ContainedFsError };
export type { CraftCritic, BuiltMod, VerifyStatelessResult };
