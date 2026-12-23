import { profileStage } from "../utils/command-profile.js";
import { commandResult } from "../utils/command-result.js";
//! check — agent pass/fail gate over resolveMediaIR (versioned JSON).

import { dirname, relative, sep } from "node:path";
import { prepareRuntimeReport } from "@foxworth/superimg/internal/runtime-kernel";
import type { CheckReport as RuntimeCheckReport, JsonObject } from "@superimg/types";
import { MEDIA_INTERACTION_IDS, type MediaSourceDescription } from "@foxworth/superimg-interactions";
import { resolveTemplatePathOrSole } from "../utils/resolve-template.js";
import { findProjectRoot } from "../utils/find-project-root.js";
import { parseAtList } from "../utils/inspect-at.js";
import { loadDataInput } from "../utils/data-loader.js";
import {
  createCliMediaInteractionSession,
  createCliValueRuntime,
  resolveCliRasterizer,
} from "../utils/media-interactions.js";
import {
  loadCliMediaValue,
  prepareCliMediaSource,
  type LoadedCliMediaValue,
} from "../utils/runtime-source.js";

export { CHECK_SCHEMA_VERSION } from "@superimg/node/source-check";
export type { CheckPhase, CheckSample, CheckIssue, CheckReport } from "@foxworth/superimg-node/source";
// The CLI report schema constant is not part of the public operation facade.
import { CHECK_SCHEMA_VERSION } from "@superimg/node/source-check";
import { applyDestinationTarget, checkPreparedSource, runtimeAt, runtimeFindingToIssue, type CheckOptions as NodeCheckOptions, type CheckRuntimeContext } from "@foxworth/superimg-node/source/advanced";
import type { CheckReport } from "@foxworth/superimg-node/source";

export type CheckTarget = "web" | "native";
export type CheckOptions = NodeCheckOptions & {
  target?: CheckTarget;
  rasterizer?: "native" | "blitz";
  explainCoverage?: boolean;
  facts?: string;
  tolerance?: number;
};

function checkRenderer({ target, rasterizer }: CheckOptions): "web" | "native" | "blitz" {
  if (target !== undefined && rasterizer !== undefined) {
    throw Object.assign(new Error("Choose either --target or --rasterizer."), { code: "INVALID_TARGET" });
  }
  if (target === undefined) return resolveCliRasterizer(rasterizer);
  if (target === "web") return "web";
  if (target === "native") return "native";
  throw Object.assign(
    new Error(`Invalid --target ${JSON.stringify(target)}. Expected "web" or "native".`),
    { code: "INVALID_TARGET" },
  );
}

function printPretty(report: CheckReport): void {
  const { config, phases, issues, samples } = report;
  console.error(`\n  Check: ${report.template}`);
  console.error(
    `  ${config.width}×${config.height} @ ${config.fps}fps · ${config.duration}s · ${config.totalFrames} frames`,
  );
  console.error(
    `  ok=${report.ok}  mode=${report.evaluationMode}  issues=${issues.length}  samples=${samples.length}  ${report.validationTimeMs.toFixed(0)}ms\n`,
  );
  if (phases && phases.length > 0) {
    console.error("  Phases:");
    for (const p of phases) {
      console.error(
        `    ${p.name.padEnd(16)} ${p.startSec.toFixed(2)}s–${p.endSec.toFixed(2)}s`,
      );
    }
    console.error("");
  }
  if (issues.length > 0) {
    console.error("  Issues:");
    const groups = new Map<string, typeof issues[number][]>();
    for (const issue of issues) {
      const key = JSON.stringify([issue.severity,issue.code,issue.nodeId ?? issue.nodePath,issue.message,issue.suggestion]);
      const entries = groups.get(key) ?? [];
      entries.push(issue);
      groups.set(key,entries);
    }
    for (const entries of groups.values()) {
      const i = entries[0]!;
      const mark = i.severity === "error" ? "✗" : i.severity === "info" ? "i" : "⚠";
      const loc =
        i.frame !== undefined
          ? ` f${i.frame}${i.progress !== undefined ? ` @${(i.progress * 100).toFixed(0)}%` : ""}`
          : "";
      const nodeLoc = i.nodeId ? ` #${i.nodeId}` : i.nodePath ? ` ${i.nodePath}` : "";
      const frames = entries.flatMap(entry => entry.frame === undefined ? [] : [entry.frame]);
      const range = frames.length ? " f" + Math.min(...frames) + "–" + Math.max(...frames) : "";
      const summary = entries.length > 1 ? " ×" + entries.length + range : loc;
      console.error(`    ${mark} [${i.code}]${summary}${nodeLoc} ${i.message}`);
      if (i.suggestion) console.error(`      → ${i.suggestion}`);
    }
    console.error("");
  } else {
    console.error("  Issues: none\n");
  }
  if (samples.length > 0) {
    console.error("  Samples:");
    for (const s of samples) {
      if (s.error) {
        console.error(`    @${s.at}  ERROR: ${s.error.message}`);
        continue;
      }
      const phase = s.activePhase ?? "—";
      console.error(
        `    @${String(s.at).padEnd(6)} f${s.frame}  phase=${phase}  text=${s.text.slice(0, 4).join(" ") || "—"}`,
      );
    }
    console.error("");
  }
}

/**
 * Build a CheckReport for a resolved template path (testable without process.exit).
 */
export async function runCheck(resolvedPath: string, options: CheckOptions = {}, context?: CheckRuntimeContext): Promise<CheckReport> {
  const renderer = checkRenderer(options);
  if (context) {
    // Interactive sources are web-first unless strict native portability is requested.
    const targeted = await checkPreparedSource(resolvedPath, options, {
      ...context,
      ...(renderer === "web" || (context.loaded.value.kind === "interactive" && options.target !== "native")
        ? {} : { nativeRenderer: renderer }),
    });
    if (options.facts === undefined) return targeted;
    const preparedReport = context.preparedReport ?? await prepareRuntimeReport(context.runtime, context.loaded.value,
      interactionCheckInput(resolvedPath, options, context.dataOverride as JsonObject | undefined));
    const { compareFacts } = await import("./facts.js");
    const drift = await compareFacts(preparedReport, options.facts, factTolerance(options));
    return drift === undefined ? targeted : {
      ...targeted,
      ok: false,
      issues: [...targeted.issues, { severity: "error", code: "FACTS_DRIFT", message: drift }],
    };
  }
  const runtime = createCliValueRuntime(undefined, renderer === "web" ? undefined : renderer, dirname(resolvedPath));
  try {
    const loaded = await loadCliMediaValue(resolvedPath);
    const dataOverride = await checkDataOverride(resolvedPath, options.data);
    const applied = applyDestinationTarget(loaded, options.for, options.edition);
    const effectiveOptions = applied.edition === undefined ? options : { ...options, edition: applied.edition };
    const preparedReport = options.facts !== undefined && applied.loaded.value.kind !== "interactive"
      ? await prepareRuntimeReport(runtime, applied.loaded.value, {
          ...interactionCheckInput(resolvedPath, effectiveOptions, dataOverride),
          providers: "skip",
        })
      : undefined;
    return await runCheck(resolvedPath, effectiveOptions, {
      runtime,
      loaded: applied.loaded,
      ...(preparedReport !== undefined ? { preparedReport } : {}),
      dataOverride,
    });
  } finally { await runtime.dispose(); }
}

function factTolerance(options: CheckOptions): number {
  const tolerance = options.tolerance ?? 0;
  if (!Number.isFinite(tolerance) || tolerance < 0) {
    throw new Error("--tolerance must be a finite non-negative number");
  }
  return tolerance;
}

export async function checkCommand(
  templateArg: string | undefined,
  options: CheckOptions = {},
): Promise<void> {
  const renderer = checkRenderer(options);
  if (options.tolerance !== undefined && options.facts === undefined) {
    throw new Error("--tolerance requires --facts");
  }
  factTolerance(options);
  const resolvedPath = resolveTemplatePathOrSole(templateArg);

  const projectRoot = findProjectRoot(dirname(resolvedPath));
  const source = relative(projectRoot, resolvedPath).split(sep).join("/");
  const session = createCliMediaInteractionSession(projectRoot, undefined, renderer === "web" ? undefined : renderer);
  let reports: CheckReport[] | undefined;
  try {
    const preparedSource = await prepareCliMediaSource(resolvedPath);
    const commandContext = { preparedSource };
    const description = await session.mount.dispatch({
      interactionId: MEDIA_INTERACTION_IDS.describe,
      input: { source },
    }, commandContext);
    const data = await checkDataOverride(resolvedPath, options.data);
    if (
      description.sourceKind === "collection" &&
      description.collectionEntries === "provider"
    ) {
      if (options.facts !== undefined) throw new Error("--facts requires a deterministic projection with available entries");
      if ((options.entry?.length ?? 0) > 0) {
        throw new Error("--entry requires an explicit frozen snapshot for provider collections");
      }
      const result = await profileStage("runtime.check", () => session.mount.dispatch({
        interactionId: MEDIA_INTERACTION_IDS.check,
        input: interactionCheckInput(source, options, data),
      }, commandContext));
      reports = [runtimeOnlyCheckReport(resolvedPath, options, description, result.report)];
      return emitCheckReports(resolvedPath, reports, options);
    }
    const loadedRaw = await loadCliMediaValue(resolvedPath, { preparedSource });
    const applied = applyDestinationTarget(loadedRaw, options.for, options.edition);
    const loaded = applied.loaded;
    const selected = applied.edition === undefined ? options : { ...options, edition: applied.edition };
    const loadedContext = { preparedSource, preparedValue: loaded };
    const requested = selected.entry ?? [];
    if (loaded.descriptor.kind !== "collection") {
      if (requested.length > 0) {
        throw new Error("--entry is only valid for deterministic collections");
      }
      const input = interactionCheckInput(source, selected, data, loaded);
      const preparedReport = await profileStage("runtime.prepare", () => prepareRuntimeReport(session.runtime, loaded.value, { ...input, providers: "skip" }));
      const result = await profileStage("runtime.check", () => session.mount.dispatch({
        interactionId: MEDIA_INTERACTION_IDS.check,
        input,
      }, { ...loadedContext, preparedReport }));
      reports = [await runCheck(resolvedPath, selected, {
        runtime: session.runtime,
        loaded,
        runtimeReport: result.report,
        preparedReport,
        dataOverride: data,
      })];
    } else {
      const snapshot = loaded.snapshot;
      if (snapshot === undefined) throw new Error("Collection provider did not produce a snapshot");
      const available = new Set(snapshot.entries.map((entry) => entry.id));
      const entryIds = requested.length > 0
        ? requested
        : snapshot.entries.map((entry) => entry.id);
      if (options.facts !== undefined && entryIds.length !== 1) {
        throw new Error("--facts requires one collection entry");
      }
      const seen = new Set<string>();
      for (const id of entryIds) {
        if (seen.has(id)) throw new Error(`Duplicate --entry ${JSON.stringify(id)}`);
        if (!available.has(id)) throw new Error(`Unknown collection entry ${JSON.stringify(id)}`);
        seen.add(id);
      }
      reports = [];
      for (const entryId of entryIds) {
        const input = interactionCheckInput(source, { ...selected, selectedEntry: entryId }, data, loaded);
        const preparedReport = await profileStage("runtime.prepare", () => prepareRuntimeReport(session.runtime, loaded.value, { ...input, providers: "skip" }));
        const result = await profileStage("runtime.check", () => session.mount.dispatch({
          interactionId: MEDIA_INTERACTION_IDS.check,
          input,
        }, { ...loadedContext, preparedReport }));
        reports.push(await runCheck(resolvedPath, {
          ...selected,
          selectedEntry: entryId,
        }, {
          runtime: session.runtime,
          loaded,
          runtimeReport: result.report,
          preparedReport,
          dataOverride: data,
        }));
      }
    }
  } finally {
    await session.dispose();
  }

  if (reports === undefined) return;

  emitCheckReports(resolvedPath, reports, options);
}

function printCoverageExplanation(report: CheckReport): void {
  const cov = report.coverage ?? report.runtime?.coverage;
  if (!cov) {
    console.error(`\n  Coverage (${report.template}): unavailable`);
    return;
  }
  console.error(`\n  Coverage: ${report.template}`);
  console.error(`    samples: ${cov.samples.length}, checks: ${cov.checks.map((c) => c.id).join(", ") || "none"}`);
  console.error(
    `    geometry: sourceEstimated=${cov.geometry.sourceEstimatedNodes}, fontMeasured=${cov.geometry.fontMeasuredNodes}, browserMeasured=${cov.geometry.browserMeasuredNodes}, opaqueRegions=${cov.geometry.opaqueRegions}`,
  );
  if (cov.approximateFonts && cov.approximateFonts.length > 0) {
    console.error(`    approximateFonts: ${cov.approximateFonts.join(", ")}`);
  }
  if ((cov.unverifiedTextPaintNodes ?? 0) > 0) {
    console.error(`    unverifiedTextPaintNodes: ${cov.unverifiedTextPaintNodes}`);
  }
  if (cov.unsupported.length > 0) {
    console.error(`    unsupported: ${cov.unsupported.join(", ")}`);
  }
}

function emitCheckReports(
  resolvedPath: string,
  reports: CheckReport[],
  options: CheckOptions,
): void {
  if (options.pretty || (!options.json && process.stderr.isTTY)) reports.forEach(printPretty);
  if (options.explainCoverage) reports.forEach(printCoverageExplanation);
  const ok = reports.every((report) => report.ok);
  if (reports.length > 1 || reports[0]?.coordinates.entryId !== undefined) {
    console.log(JSON.stringify(commandResult({
      schemaVersion: CHECK_SCHEMA_VERSION,
      ok,
      source: resolvedPath,
      reports,
    }, { ok }), null, 2));
  } else {
    console.log(JSON.stringify(commandResult(reports[0]!, { ok }), null, 2));
  }

  if (!ok) process.exitCode = 1;
}

async function checkDataOverride(
  resolvedPath: string,
  value: string | undefined,
): Promise<JsonObject | undefined> {
  if (value === undefined) return undefined;
  const loaded = await loadDataInput(value, dirname(resolvedPath));
  if (!loaded || typeof loaded !== "object" || Array.isArray(loaded)) {
    throw new Error("--data for check must be a single object (not an array)");
  }
  return loaded as JsonObject;
}

function interactionCheckInput(
  source: string,
  options: CheckOptions,
  data: JsonObject | undefined,
  loaded?: LoadedCliMediaValue,
) {
  const firstAt = parseAtList(options.at)[0];
  return {
    source,
    ...(data === undefined ? {} : { data }),
    ...(options.selectedEntry === undefined ? {} : { entryId: options.selectedEntry }),
    ...(options.variant === undefined ? {} : { variantId: options.variant }),
    ...(options.edition === undefined ? {} : { editionId: options.edition }),
    ...(firstAt === undefined || loaded === undefined
      ? {}
      : { at: runtimeAt(firstAt, loaded) }),
    ...(options.renderedLayout ? { renderedLayout: true } : {}),
    ...(options.craft || options.craftStrict ? { craft: true } : {}),
  };
}

function runtimeOnlyCheckReport(
  resolvedPath: string,
  options: CheckOptions,
  description: MediaSourceDescription,
  runtime: RuntimeCheckReport,
): CheckReport {
  const issues = runtime.findings.map((finding) =>
    runtimeFindingToIssue(finding, options.craftStrict === true)
  );
  return {
    schemaVersion: CHECK_SCHEMA_VERSION,
    ok: runtime.ok,
    template: resolvedPath,
    evaluationMode: "runtime",
    config: {
      width: description.canvas.width,
      height: description.canvas.height,
      fps: description.fps,
      duration: description.duration,
      totalFrames: description.totalFrames,
    },
    phases: description.phases.length === 0
      ? null
      : description.phases.map((phase) => ({
          name: phase.name,
          start: phase.start,
          end: phase.end,
          startSec: phase.startSeconds,
          endSec: phase.endSeconds,
          startFrame: Math.floor(phase.startSeconds * description.fps),
          endFrame: Math.ceil(phase.endSeconds * description.fps),
        })),
    issues,
    samples: [],
    validationTimeMs: 0,
    coordinates: {
      variantId: options.variant ?? "default",
      editionId: options.edition ?? "default",
    },
    runtime,
  };
}
