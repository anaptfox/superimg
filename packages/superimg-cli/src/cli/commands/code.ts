//! code — turn repository history into data a code scene can import. A snapshot
//! is taken once and committed beside the media, so a render never runs git.

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Option, type Command } from "commander";
import { commandResult } from "../utils/command-result.js";

export interface CodeDiffSnapshot {
  schemaVersion: 1;
  range: string;
  /** The `--file` path as requested; null when the whole range was diffed. */
  file: string | null;
  /** Repository path of the file in the diff. */
  filename: string | null;
  diff: string;
  /** The old and new side of the diff hunks, not of the whole file. */
  before: string;
  after: string;
  /** 1-based lines of `after`. */
  addedLines: number[];
  /** 1-based lines of `before`. */
  removedLines: number[];
}

export interface SnapshotDiffOptions {
  file?: string;
  cwd?: string;
}

class CodeSnapshotError extends Error {
  constructor(readonly code: "INVALID_DIFF" | "GIT_FAILED", message: string) {
    super(message);
    this.name = "CodeSnapshotError";
  }
}

/** Pin what user and repository git config could otherwise change in the output. */
const STABLE_DIFF_FLAGS = [
  "--no-ext-diff",
  "--no-textconv",
  "--full-index",
  "--src-prefix=a/",
  "--dst-prefix=b/",
  "--diff-algorithm=myers",
  "--inter-hunk-context=0",
  "--find-renames",
];

function gitDiff(range: string, { file, cwd }: SnapshotDiffOptions): string {
  // No shell runs, but git would still read a leading dash as an option.
  if (range === "" || range.startsWith("-")) {
    throw new CodeSnapshotError("INVALID_DIFF", `Not a revision range: ${JSON.stringify(range)}`);
  }
  const args = [
    "-c", "core.quotepath=false",
    "diff", "--no-color", "-U3", ...STABLE_DIFF_FLAGS,
    // The separator keeps a mistyped range from being read as a path.
    range, "--", ...(file ? [file] : []),
  ];
  try {
    return execFileSync("git", args, {
      cwd: resolve(cwd ?? process.cwd()),
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    const failure = error as { stderr?: string; message: string };
    throw new CodeSnapshotError("GIT_FAILED", `git diff failed: ${failure.stderr?.trim() || failure.message}`);
  }
}

export async function createDiffSnapshot(range: string, options: SnapshotDiffOptions = {}): Promise<CodeDiffSnapshot> {
  const diff = gitDiff(range, options);
  const target = options.file ? `${range} for ${options.file}` : range;
  if (diff.trim() === "") throw new CodeSnapshotError("INVALID_DIFF", `No changes in ${target}.`);
  const files = [...diff.matchAll(/^diff --git (.+)$/gm)].map((match) => match[1]!);
  if (files.length > 1) {
    throw new CodeSnapshotError(
      "INVALID_DIFF",
      `A snapshot holds one file, but ${target} changes ${files.length}. Pass --file <path> to choose one:\n  ${files.join("\n  ")}`,
    );
  }
  // Loaded on use so other commands start without the code engine.
  const { parseUnifiedDiff } = await import("@foxworth/superimg/code");
  let parsed: ReturnType<typeof parseUnifiedDiff>;
  try {
    parsed = parseUnifiedDiff(diff);
  } catch (error) {
    throw new CodeSnapshotError(
      "INVALID_DIFF",
      `No text changes to snapshot in ${target} (binary, rename-only, or mode-only change): ${(error as Error).message}`,
    );
  }
  return {
    schemaVersion: 1,
    range,
    file: options.file ?? null,
    filename: parsed.filename ?? null,
    diff,
    before: parsed.before,
    after: parsed.after,
    addedLines: parsed.addedLines,
    removedLines: parsed.removedLines,
  };
}

export type SnapshotFormat = "json" | "ts";

export function formatDiffSnapshot(snapshot: CodeDiffSnapshot, format: SnapshotFormat): string {
  const json = JSON.stringify(snapshot, null, 2);
  if (format === "json") return `${json}\n`;
  return `export const diff = ${JSON.stringify(snapshot.diff)};\n\nexport const snapshot = ${json} as const;\n`;
}

export async function codeSnapshotDiffCommand(
  range: string,
  options: SnapshotDiffOptions & { out?: string; format?: SnapshotFormat; json?: boolean },
): Promise<void> {
  const format = options.format ?? "json";
  const snapshot = await createDiffSnapshot(range, options);
  const content = formatDiffSnapshot(snapshot, format);
  let out: string | undefined;
  if (options.out) {
    out = resolve(options.cwd ?? process.cwd(), options.out);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, content);
  }
  if (options.json) {
    console.log(JSON.stringify(commandResult({
      ...snapshot,
      ...(out ? { out } : format === "ts" ? { source: content } : {}),
    })));
    return;
  }
  if (out) console.log(out);
  else process.stdout.write(content);
}

export function registerCodeCommands(program: Command): void {
  const code = program
    .command("code")
    .description("Prepare source code and history for code scenes");

  code
    .command("snapshot-diff")
    .description("Freeze a one-file git diff as data a scene can import")
    .argument("<range>", "Git revision or range, such as HEAD~1..HEAD")
    .option("--file <path>", "Diff only this file. Required when the range changes several.")
    .option("--out <path>", "Write the snapshot here instead of stdout. Relative to --cwd.")
    .addOption(new Option("--format <format>", "Snapshot format").choices(["json", "ts"]).default("json"))
    .option("--cwd <dir>", "Repository directory. Defaults to the working directory.")
    .option("--json", "Machine-readable JSON on stdout")
    .action(async (range: string, options) => codeSnapshotDiffCommand(range, options));
}
