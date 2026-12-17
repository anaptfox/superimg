import { type Command, Option } from "commander";
import { parsePixelInspection, type PixelInspectMode } from "../utils/inspect-selection.js";

const selector = "Frame selector: 50%, 0.5s, 500ms, or 15f";

function requestsSubcommand(args: string[], options: readonly Option[]): boolean {
  for (let index = 0; index < args.length; index++) {
    const token = args[index]!;
    if (token === "--") return index + 1 < args.length;
    if (token === "--help" || token === "-h" || !token.startsWith("-") || token === "-") return true;
    if (options.some(option => option.required && (option.long === token || option.short === token))) index++;
  }
  return false;
}

/** Keep the pre-subcommand grammar and its stdout protocol for one release. */
export async function normalizeInspectArgs(argv: string[], inspect: Command) {
  const next = argv[1];
  let legacyInspect = false;
  if (argv[0] === "inspect" && next !== undefined && next !== "--help" && next !== "-h" && next !== "help") {
    const command = inspect.commands.find(child => child.name() === next);
    if (!command) {
      legacyInspect = true;
    } else {
      const report = inspect.commands.find(child => child.name() === "report")!;
      if (!requestsSubcommand(argv.slice(2), [...command.options, ...report.options])) {
        const { resolveTemplatePath } = await import("@foxworth/superimg-node/project-tools");
        try {
          resolveTemplatePath(next);
          legacyInspect = true;
        } catch {
          // Without a matching template, keep the subcommand's usage diagnostics.
        }
      }
    }
  }
  return {
    legacyInspect,
    argv: legacyInspect ? ["inspect", "report", "--legacy-json", ...argv.slice(1)] : argv,
  };
}

export function registerInspectCommands(program: Command): Command {
  const inspect = program.command("inspect")
    .description("Inspect media frames, motion, or runtime semantics")
    .addHelpText("after", "\nUse inspect <command> --help for frame selectors and output options.");

  inspect
    .command("report")
    .option("--profile", "Emit command phase timings and invocation counts as JSON on stderr")
    .option("--trace", "Request a document host trace for --rendered-layout (off by default)")
    .option("--rendered-layout", "Measure layout in a document host after fonts load at the selected frame")
    .description("Inspect phases and semantics, compare samples, or capture an authored review packet")
    .argument("<template>", "Media name or path")
    .option("--at <list>", "Samples: explicit progress (50%), seconds/ms (17.7s, 17700ms), or frames (f:531, 531f)")
    .option("--diff <a,b>", "Semantic-diff two progresses (e.g. 0.35,0.85)")
    .option("--png", "Also write PNG stills with native rendering")
    .option("--review", "Write a compact review packet with PNG evidence and a labeled contact sheet")
    .option("--review-clips", "With --review, render opt-in short clips for authored review ranges")
    .option("--review-file <path>", "Explicit review companion (default: colocated <stem>.review.ts)")
    .option("-o, --output <dir>", "Artifact dir (default: <projectRoot>/.superimg/inspect/<route>/)")
    .option("--pretty", "Also show a phase/sample table on stderr")
    .option("--summary", "Emit config and phases without rendering HTML samples")
    .option("--data <path-or-json>", "Data override (object only)")
    .option("--entry <id>", "Collection entry ID (defaults to the first entry)")
    .option(
      "--variant <id>",
      "Use one root-level content variant",
    )
    .option("--edition <id>", "Inspect one explicit art-directed edition")
    .option("--for <target>", "Inspect for a destination ID or WIDTHxHEIGHT")
    .option("--json", "Print the full report on stdout")
    .addOption(new Option("--legacy-json").hideHelp())
    .action(async (template: string, options) => {
      if (options.legacyJson) {
        const singlePng = options.png && options.at && !options.at.includes(",") &&
          !options.review && !options.diff && !options.renderedLayout && !options.summary && !options.pretty;
        const replacement = singlePng ? "superimg inspect still <file> --at <time>" : "superimg inspect report <file>";
        console.error(`Deprecated inspect syntax. Use \`${replacement}\` instead.`);
      }
      options.json = options.json === true || options.legacyJson === true;
      if (options.at !== undefined) {
        const { parseCliAtList } = await import("../utils/inspect-at.js");
        options.at = parseCliAtList(options.at).map(sample => sample.label).join(",");
      }
      if (options.diff !== undefined) {
        const { parseDiffPair } = await import("../utils/inspect-at.js");
        try { parseDiffPair(options.diff); }
        catch (error) { throw Object.assign(error instanceof Error ? error : new Error(String(error)), { code: "INVALID_DIFF" }); }
      }
      if (template.toLowerCase().endsWith(".json")) {
        const { classifyArrangement, inspectArrangement } = await import("../utils/arrangement-input.js");
        const input = await classifyArrangement(template);
        if (input) {
          if (options.diff || options.png || options.reviewClips || options.reviewFile || options.pretty || options.summary || options.data || options.entry || options.variant || options.for || options.profile || options.trace || (options.output && !options.review)) {
            throw Object.assign(new Error("Arrangement inspection supports one --at sample, --edition, --rendered-layout and --review"), { code: "UNSUPPORTED_SELECTION" });
          }
          const report = await inspectArrangement(input, options.renderedLayout === true, options.edition, options.at, options.review === true, options.output);
          const reviewFailed = "review" in report && report.review?.technical === "fail";
          const ok = !report.findings.some(finding => finding.severity === "error") && !reviewFailed;
          if (!ok) process.exitCode = 1;
          if (options.json) {
            const { commandResult } = await import("../utils/command-result.js");
            process.stdout.write(`${JSON.stringify(commandResult(report, { ok, code: "INSPECT_FAILED", message: "Inspection completed with failed findings." }))}\n`);
          } else {
            if ("review" in report && report.review) console.log(report.review.path);
            console.log(`Arrangement inspection ${ok ? "passed" : "failed"} · ${report.findings.length} findings`);
          }
          return;
        }
      }
      const { withCommandProfile, profileStage } = await import("../utils/command-profile.js");
      await withCommandProfile("inspect", options, async () => {
        const { inspectCommand } = await profileStage("command.load", () => import("./inspect.js"));
        return inspectCommand(template, options);
      });
    });

  function pixels(mode: PixelInspectMode, description: string) {
    return inspect.command(mode).description(description)
      .argument("<template>", "Media name or path")
      .option("--data <path-or-json>", "Data override (object only)")
      .option("--entry <id>", "Static collection entry ID (defaults to the first entry)")
      .option("--variant <id>", "Use one root-level content variant")
      .option("--edition <id>", "Inspect one explicit art-directed edition")
      .option("--for <target>", "Inspect for a destination ID or WIDTHxHEIGHT")
      .option("--json", "Print the full result on stdout")
      .action(async (template: string, options) => {
        const selection = await parsePixelInspection(mode, options);
        const { inspectPixels } = await import("./inspect-pixels.js");
        await inspectPixels(template, selection, options);
      });
  }

  const output = "-o, --output <dir>";
  const outputHelp = "Artifact dir (default: <projectRoot>/.superimg/inspect/<route>/)";
  const threshold = "--threshold <n>";
  const thresholdHelp = "Ignore RGBA channel deltas at or below this value, 0–255 (default: 0)";
  pixels("still", "Capture one PNG, optionally cropped")
    .requiredOption("--at <time>", selector)
    .option("--crop <x,y,w,h>", "Crop in source pixels")
    .option(output, outputHelp);
  pixels("strip", "Lay out frames in a labeled PNG grid or multi-scale + greyscale QA strip")
    .option("--from <time>", selector)
    .option("--to <time>", selector)
    .option("--step <frames>", "Frame stride for uniform ranges (default: 1)")
    .option("--cols <n>", "Grid columns (default: 4, or 2 with --qa)")
    .option("--qa", "Render 540px color + 180px color + 180px greyscale QA panels and cold-read f:0 check")
    .option("--sample <mode>", "Beat sampling mode: auto | cues | phases | uniform (default: auto when --from/--to omitted)")
    .option("--max-beats <n>", "Maximum auto-sampled beats (default: 16)")
    .option("--safe-zone", "Draw resolved safeArea guide overlay on QA panels")
    .option(output, outputHelp);
  inspect
    .command("loudness")
    .description("Measure ITU-R BS.1770-4 / EBU R128 loudness, true peak, and silence on an encoded media file")
    .argument("<file>", "Encoded MP4, WebM, WAV, or audio file")
    .option("--target-lufs <n>", "Target integrated loudness in LUFS (default: -16)")
    .option("--true-peak-max <n>", "Maximum true peak ceiling in dBTP (default: -1.0)")
    .option("--json", "Print machine-readable JSON on stdout")
    .action(async (file: string, options: { targetLufs?: string; truePeakMax?: string; json?: boolean }) => {
      const { resolve } = await import("node:path");
      const { measureEncodedAudioLoudness, evaluateAudioLoudness } = await import("@foxworth/superimg-node/review/advanced");
      const { commandResult } = await import("../utils/command-result.js");
      const filePath = resolve(file);
      const metrics = await measureEncodedAudioLoudness(filePath);
      if (!metrics) {
        const msg = `No decodable audio track found in ${filePath}`;
        if (options.json) {
          process.stdout.write(`${JSON.stringify(commandResult({ file: filePath, metrics: null, findings: [] }, { ok: false, code: "NO_AUDIO_TRACK", message: msg }))}\n`);
        } else {
          console.error(msg);
        }
        process.exitCode = 1;
        return;
      }
      const targetLufs = options.targetLufs !== undefined ? Number(options.targetLufs) : undefined;
      const truePeakMaxDb = options.truePeakMax !== undefined ? Number(options.truePeakMax) : undefined;
      const findings = evaluateAudioLoudness(metrics, {
        ...(targetLufs !== undefined && Number.isFinite(targetLufs) ? { targetLufs } : {}),
        ...(truePeakMaxDb !== undefined && Number.isFinite(truePeakMaxDb) ? { truePeakMaxDb } : {}),
      });
      const ok = !findings.some((f) => f.severity === "error");
      if (!ok) process.exitCode = 1;
      if (options.json) {
        process.stdout.write(`${JSON.stringify(commandResult({ file: filePath, metrics, findings }, { ok }))}\n`);
      } else {
        console.log(`${filePath}`);
        console.log(`  integrated: ${metrics.integratedLufs ?? "silent"} LUFS · true peak: ${metrics.truePeakDbtp ?? "silent"} dBTP · LRA: ${metrics.loudnessRangeLu ?? "n/a"} LU · clipped: ${metrics.clippedSamples}`);
        for (const f of findings) {
          console.log(`  [${f.severity}] ${f.code}: ${f.message}`);
        }
      }
    });
  pixels("onion", "Overlay earlier poses behind the current frame")
    .requiredOption("--at <time>", selector)
    .option("--ghosts <n>", "Number of previous frames (default: 3)")
    .option(output, outputHelp);
  pixels("changed", "Highlight changed pixels in red against a faint current frame")
    .requiredOption("--at <time>", selector)
    .option(threshold, thresholdHelp)
    .option(output, outputHelp);
  pixels("motion", "Measure pixel changes at full resolution, frame by frame")
    .option("--from <time>", selector)
    .option("--to <time>", selector)
    .option(threshold, thresholdHelp)
    .option("--bg <color>", "Background color (default: most frequent color in each frame)")
    .option("--region <x,y,w,h>", "Measure a region in source pixels (repeatable)", (value: string, regions: string[]) => [...regions, value], [])
    .option("--csv", "Print one row per frame and region on stdout");
  return inspect;
}
