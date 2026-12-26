//! Progressive 7-op Harness, `superimgd` Daemon, MCP, Sigil Plugin/Pack, and
//! Float surface CLI commands — thin wrappers over `@foxworth/superimg-node/{daemon,plugins,config}`
//! and `@foxworth/boundary/{harness/node,mcp}`.

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Command } from "commander";

function writeJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

/**
 * Execute `superimg plugin list|check|inspect` programmatically or from CLI.
 */
export async function runPluginCommand(
  subcommand: "list" | "check" | "inspect",
  target: string | undefined,
  options: { readonly dir?: string; readonly json?: boolean } = {},
): Promise<{ readonly exitCode: number; readonly output: unknown }> {
  const root = resolve(options.dir ?? process.cwd());
  const { prepareProjectExtensions } = await import("@foxworth/superimg-node/config");
  const { buildMod } = await import("@foxworth/sigil");

  if (subcommand === "check") {
    if (!target) throw new Error("superimg plugin check requires a plugin entry path.");
    const absEntry = resolve(root, target);
    const built = await buildMod(absEntry);
    const output = {
      ok: true,
      entry: absEntry,
      sha256: built.sha256,
      scanned: built.scanned,
      budgeted: built.budgeted,
      bytes: built.bytes,
      points: built.points,
    };
    if (options.json) writeJson(output);
    else process.stdout.write(`✓ Sealed plugin ${target} (sha256=${built.sha256.slice(0, 12)}, loops=${built.points.loops}, fns=${built.points.functions})\n`);
    return { exitCode: 0, output };
  }

  const ext = await prepareProjectExtensions(root);
  try {
    const plugins = ext.pluginHost.listPlugins();
    if (subcommand === "list") {
      const output = {
        projectRoot: root,
        configPath: ext.loaded.configPath,
        plugins: plugins.map((p) => ({
          id: p.id,
          version: p.version,
          bundleSha256: p.bundleSha256,
          extensions: p.extensions,
          realizedExports: p.realizedExports,
          sees: p.receipt.sees,
          does: p.receipt.does,
          receipt: p.receipt,
        })),
      };
      if (options.json) writeJson(output);
      else if (plugins.length === 0) process.stdout.write("No Sigil plugins configured in superimg.config.*\n");
      else {
        for (const p of plugins) {
          process.stdout.write(`${p.formattedReceipt}\n\n`);
        }
      }
      return { exitCode: 0, output };
    }

    const found = plugins.find((p) => p.id === target);
    if (!found) {
      const err = { ok: false, error: `Plugin "${target ?? ""}" not found` };
      if (options.json) writeJson(err);
      else process.stderr.write(`${err.error}\n`);
      return { exitCode: 1, output: err };
    }
    if (options.json) writeJson(found);
    else process.stdout.write(`${found.formattedReceipt}\n`);
    return { exitCode: 0, output: found };
  } finally {
    await ext.dispose();
  }
}

/**
 * Execute `superimg pack check|release|list` programmatically or from CLI.
 */
export async function runPackCommand(
  subcommand: "check" | "release" | "list",
  target: string | undefined,
  options: { readonly dir?: string; readonly output?: string; readonly json?: boolean } = {},
): Promise<{ readonly exitCode: number; readonly output: unknown }> {
  const root = resolve(options.dir ?? process.cwd());
  const {
    createRelease,
    createSuperImgPackHost,
    formatPackProblems,
    SUPERIMG_DATA_PACK_KINDS,
    SUPERIMG_PACK_FORMAT,
  } = await import("@foxworth/superimg-node/plugins");

  if (subcommand === "list") {
    const { prepareProjectExtensions } = await import("@foxworth/superimg-node/config");
    const ext = await prepareProjectExtensions(root);
    try {
      const report = ext.packRegistry.report;
      if (options.json) writeJson(report);
      else if (report.packs.length === 0) process.stdout.write("No Sigil packs configured in superimg.config.*\n");
      else {
        for (const p of report.packs) {
          process.stdout.write(`${p.ok ? "✓" : "✗"} ${p.id}@${p.version} (${p.contributions.length} contributions)\n`);
        }
      }
      return { exitCode: report.ok ? 0 : 1, output: report };
    } finally {
      await ext.dispose();
    }
  }

  if (!target) throw new Error(`superimg pack ${subcommand} requires a pack JSON file path.`);
  const rawText = readFileSync(resolve(root, target), "utf8");
  const packHost = createSuperImgPackHost();

  if (subcommand === "check") {
    const result = packHost.check(rawText);
    if (options.json) writeJson(result);
    else if (result.ok) process.stdout.write(`✓ Pack ${target} is valid (${SUPERIMG_PACK_FORMAT})\n`);
    else process.stderr.write(`${formatPackProblems(result.problems)}\n`);
    return { exitCode: result.ok ? 0 : 2, output: result };
  }

  const parsed = packHost.read(rawText);
  const release = createRelease(parsed, {}, {
    format: SUPERIMG_PACK_FORMAT,
    kinds: SUPERIMG_DATA_PACK_KINDS,
  });
  if (options.output) {
    const outPath = resolve(root, options.output);
    writeFileSync(outPath, `${JSON.stringify(release, null, 2)}\n`, "utf8");
  }
  if (options.json) writeJson(release);
  else process.stdout.write(`✓ Built data-only release ${release.pack.id}@${release.pack.version} (sha256=${release.sha256})\n`);
  return { exitCode: 0, output: release };
}

/**
 * Execute a progressive Boundary Harness CLI invocation (`superimg harness ...`)
 * against the running warm `superimgd` daemon or an ephemeral embedded instance.
 */
export async function runSuperImgHarnessCli(
  argv: readonly string[],
  options: {
    readonly dir?: string;
    readonly serviceFilePath?: string;
    readonly stdout?: Pick<NodeJS.WritableStream, "write">;
    readonly stderr?: Pick<NodeJS.WritableStream, "write">;
  } = {},
): Promise<number> {
  const location = resolve(options.dir ?? process.cwd());
  const { connectSuperImgDaemon, createSuperImgDaemon } = await import("@foxworth/superimg-node/daemon");
  const { runHarnessCli } = await import("@foxworth/boundary/harness/node");

  const existing = await connectSuperImgDaemon({
    location,
    ...(options.serviceFilePath ? { serviceFilePath: options.serviceFilePath } : {}),
  });

  if (existing) {
    const res = await runHarnessCli(argv, {
      client: existing.client,
      defaultLocation: location,
      ...(options.stdout ? { stdout: options.stdout } : {}),
      ...(options.stderr ? { stderr: options.stderr } : {}),
    });
    return res.exitCode;
  }

  const embedded = await createSuperImgDaemon({
    defaultLocation: location,
    watch: false,
  });
  try {
    const client = embedded.createOwnerClient(location);
    const res = await runHarnessCli(argv, {
      client,
      defaultLocation: location,
      ...(options.stdout ? { stdout: options.stdout } : {}),
      ...(options.stderr ? { stderr: options.stderr } : {}),
    });
    return res.exitCode;
  } finally {
    await embedded.close();
  }
}

export function registerHarnessCommands(program: Command): void {
  // ── superimg daemon ───────────────────────────────────────────────────────
  const daemonCmd = program
    .command("daemon")
    .description("Manage the warm multi-project superimgd media daemon");

  daemonCmd
    .command("start")
    .description("Start the warm local superimgd daemon (XDG service.json + semver eviction)")
    .option("--transport <kind>", "Transport: unix | tcp", "tcp")
    .option("--port <port>", "Loopback TCP port (0 = ephemeral)")
    .option("--state-dir <dir>", "Override XDG state directory")
    .option("--no-watch", "Disable chokidar working-tree watchers")
    .option("--json", "Machine-readable JSON startup record")
    .action(async (opts: { transport?: string; port?: string; stateDir?: string; watch?: boolean; json?: boolean }) => {
      const { startSuperImgDaemon } = await import("@foxworth/superimg-node/daemon");
      const transport = opts.transport === "unix" ? "unix" : "tcp";
      const port = opts.port !== undefined ? Number(opts.port) : undefined;
      const running = await startSuperImgDaemon({
        transport,
        ...(port !== undefined && Number.isFinite(port) ? { port } : {}),
        ...(opts.stateDir ? { stateDir: opts.stateDir } : {}),
        ...(opts.watch === false ? { watch: false } : {}),
      });
      if (opts.json) {
        writeJson({
          status: running.started.status,
          serviceFilePath: running.started.serviceFilePath,
          baseUrl: running.started.baseUrl,
          record: { ...running.started.record, token: undefined },
        });
      } else {
        process.stdout.write(
          running.started.status === "started"
            ? `superimgd started at ${running.started.baseUrl} (${running.started.serviceFilePath})\n`
            : `superimgd already running at ${running.started.baseUrl} (${running.started.decision.reason})\n`,
        );
      }
      if (running.started.status === "started") {
        await new Promise<void>((resolveStop) => {
          const shutdown = () => {
            void running.close().finally(() => resolveStop());
          };
          process.once("SIGINT", shutdown);
          process.once("SIGTERM", shutdown);
        });
      }
    });

  daemonCmd
    .command("status")
    .description("Inspect the running local superimgd daemon")
    .option("--json", "Machine-readable JSON status")
    .action(async (opts: { json?: boolean }) => {
      const { connectSuperImgDaemon } = await import("@foxworth/superimg-node/daemon");
      const conn = await connectSuperImgDaemon();
      if (!conn) {
        const payload = { running: false };
        if (opts.json) writeJson(payload);
        else process.stdout.write("superimgd is not running.\n");
        process.exitCode = 1;
        return;
      }
      const health = await conn.client.health();
      if (opts.json) writeJson({ running: true, baseUrl: conn.baseUrl, health });
      else process.stdout.write(`superimgd v${health.version} running at ${conn.baseUrl} (epoch ${health.epoch})\n`);
    });

  // ── superimg harness ──────────────────────────────────────────────────────
  program
    .command("harness")
    .description("Invoke the progressive 7-op Boundary Harness (ops, search, describe, events, status, inspect, snapshot, frame, check, edit, export)")
    .allowUnknownOption(true)
    .argument("[args...]", "Harness subcommand and flags")
    .action(async (args: string[]) => {
      process.exitCode = await runSuperImgHarnessCli(args);
    });

  // ── superimg mcp ──────────────────────────────────────────────────────────
  program
    .command("mcp")
    .description("Run the progressive 7-op SuperImg MCP server over stdio (stdout is protocol only)")
    .option("--dir <path>", "Default project root")
    .action(async (opts: { dir?: string }) => {
      const location = resolve(opts.dir ?? process.cwd());
      const { createSuperImgDaemon } = await import("@foxworth/superimg-node/daemon");
      const { StdioServerTransport } = await import("@modelcontextprotocol/server/stdio");
      const daemon = await createSuperImgDaemon({ defaultLocation: location, watch: true });
      const mcpServer = await daemon.createMcpServer({ location });
      const transport = new StdioServerTransport();
      await mcpServer.connect(transport);
      process.once("SIGINT", () => void daemon.close());
      process.once("SIGTERM", () => void daemon.close());
    });

  // ── superimg plugin ───────────────────────────────────────────────────────
  const pluginCmd = program
    .command("plugin")
    .description("Inspect and check sealed Sigil plugins & Media Libs");

  pluginCmd
    .command("list")
    .description("List configured Sigil plugins and their plain-English permission receipts")
    .option("--dir <path>", "Project root")
    .option("--json", "Machine-readable JSON")
    .action(async (opts: { dir?: string; json?: boolean }) => {
      const res = await runPluginCommand("list", undefined, opts);
      process.exitCode = res.exitCode;
    });

  pluginCmd
    .command("check <entry>")
    .description("Bundle, scan, and step-budget a Sigil plugin source file")
    .option("--dir <path>", "Project root")
    .option("--json", "Machine-readable JSON")
    .action(async (entry: string, opts: { dir?: string; json?: boolean }) => {
      const res = await runPluginCommand("check", entry, opts);
      process.exitCode = res.exitCode;
    });

  pluginCmd
    .command("inspect <id>")
    .description("Show the mechanical Boundary receipt for a configured Sigil plugin")
    .option("--dir <path>", "Project root")
    .option("--json", "Machine-readable JSON")
    .action(async (id: string, opts: { dir?: string; json?: boolean }) => {
      const res = await runPluginCommand("inspect", id, opts);
      process.exitCode = res.exitCode;
    });

  // ── superimg pack ─────────────────────────────────────────────────────────
  const packCmd = program
    .command("pack")
    .description("Validate, list, and package data-only Sigil packs (superimg.pack.v1)");

  packCmd
    .command("list")
    .description("List configured project data packs")
    .option("--dir <path>", "Project root")
    .option("--json", "Machine-readable JSON")
    .action(async (opts: { dir?: string; json?: boolean }) => {
      const res = await runPackCommand("list", undefined, opts);
      process.exitCode = res.exitCode;
    });

  packCmd
    .command("check <file>")
    .description("Validate a data-only Sigil pack manifest or release JSON")
    .option("--dir <path>", "Project root")
    .option("--json", "Machine-readable JSON")
    .action(async (file: string, opts: { dir?: string; json?: boolean }) => {
      const res = await runPackCommand("check", file, opts);
      process.exitCode = res.exitCode;
    });

  packCmd
    .command("release <file>")
    .description("Build a canonical SHA-256 data-only release envelope (refuses executable kinds)")
    .option("--dir <path>", "Project root")
    .option("-o, --output <path>", "Write release JSON to path")
    .option("--json", "Machine-readable JSON")
    .action(async (file: string, opts: { dir?: string; output?: string; json?: boolean }) => {
      const res = await runPackCommand("release", file, opts);
      process.exitCode = res.exitCode;
    });

  // ── superimg float ────────────────────────────────────────────────────────
  const floatCmd = program
    .command("float")
    .description("Control a live floating preview surface via superimgd CAS state");

  floatCmd
    .command("state")
    .description("Read current live float surface state and revision")
    .option("--json", "Machine-readable JSON")
    .action(async (opts: { json?: boolean }) => {
      const { connectSuperImgDaemon } = await import("@foxworth/superimg-node/daemon");
      const { exitCodeForEnvelope } = await import("@foxworth/boundary/harness/node");
      const conn = await connectSuperImgDaemon();
      if (!conn) {
        process.stderr.write("superimgd is not running. Start it with `superimg daemon start`.\n");
        process.exitCode = 1;
        return;
      }
      const env = await conn.client.surfaceState();
      if (opts.json) writeJson(env);
      else process.stdout.write(`${JSON.stringify(env, null, 2)}\n`);
      process.exitCode = exitCodeForEnvelope(env);
    });

  floatCmd
    .command("wait")
    .description("Wait for the live float surface revision to advance")
    .option("--after-revision <n>", "Wait until revision > n")
    .option("--timeout <ms>", "Timeout in milliseconds", "10000")
    .option("--json", "Machine-readable JSON")
    .action(async (opts: { afterRevision?: string; timeout?: string; json?: boolean }) => {
      const { connectSuperImgDaemon } = await import("@foxworth/superimg-node/daemon");
      const { exitCodeForEnvelope } = await import("@foxworth/boundary/harness/node");
      const conn = await connectSuperImgDaemon();
      if (!conn) {
        process.stderr.write("superimgd is not running.\n");
        process.exitCode = 1;
        return;
      }
      const env = await conn.client.surfaceWait({
        ...(opts.afterRevision !== undefined ? { afterRevision: Number(opts.afterRevision) } : {}),
        timeoutMs: Number(opts.timeout ?? "10000"),
      });
      if (opts.json) writeJson(env);
      else process.stdout.write(`${JSON.stringify(env, null, 2)}\n`);
      process.exitCode = exitCodeForEnvelope(env);
    });

  floatCmd
    .command("seek <seconds>")
    .description("Seek the live float surface playhead to a timestamp in seconds")
    .option("--expected-revision <n>", "CAS expected revision")
    .option("--json", "Machine-readable JSON")
    .action(async (seconds: string, opts: { expectedRevision?: string; json?: boolean }) => {
      const { connectSuperImgDaemon } = await import("@foxworth/superimg-node/daemon");
      const { exitCodeForEnvelope } = await import("@foxworth/boundary/harness/node");
      const conn = await connectSuperImgDaemon();
      if (!conn) {
        process.stderr.write("superimgd is not running.\n");
        process.exitCode = 1;
        return;
      }
      const env = await conn.client.invoke("media.surface.update", {
        ...(opts.expectedRevision !== undefined ? { expectedRevision: Number(opts.expectedRevision) } : {}),
        patch: { seconds: Number(seconds) },
      });
      if (opts.json) writeJson(env);
      else process.stdout.write(`${JSON.stringify(env, null, 2)}\n`);
      process.exitCode = exitCodeForEnvelope(env);
    });

  floatCmd
    .command("go <partId>")
    .description("Navigate the live float surface to a named OutlinePart")
    .option("--expected-revision <n>", "CAS expected revision")
    .option("--json", "Machine-readable JSON")
    .action(async (partId: string, opts: { expectedRevision?: string; json?: boolean }) => {
      const { connectSuperImgDaemon } = await import("@foxworth/superimg-node/daemon");
      const { exitCodeForEnvelope } = await import("@foxworth/boundary/harness/node");
      const conn = await connectSuperImgDaemon();
      if (!conn) {
        process.stderr.write("superimgd is not running.\n");
        process.exitCode = 1;
        return;
      }
      const env = await conn.client.invoke("media.surface.update", {
        ...(opts.expectedRevision !== undefined ? { expectedRevision: Number(opts.expectedRevision) } : {}),
        patch: { partId },
      });
      if (opts.json) writeJson(env);
      else process.stdout.write(`${JSON.stringify(env, null, 2)}\n`);
      process.exitCode = exitCodeForEnvelope(env);
    });
}
