//! Native codec worker mode resolution and Electron-safe subprocess execution.

import { execFile } from "node:child_process";

export type CodecWorkerMode = "auto" | "inline" | "subprocess";
export type ResolvedCodecWorkerMode = "inline" | "subprocess";

/**
 * Determine whether native codecs should run inline or in a clean child Node
 * process. Under `"auto"`, Electron hosts (`process.versions.electron`) automatically
 * isolate native codec execution to avoid Electron V8/ABI mismatches.
 */
export function resolveCodecWorkerMode(
  mode: CodecWorkerMode = "auto",
  versions: Readonly<Record<string, string | undefined>> = process.versions,
): ResolvedCodecWorkerMode {
  if (mode === "inline" || mode === "subprocess") return mode;
  return typeof versions.electron === "string" && versions.electron.length > 0
    ? "subprocess"
    : "inline";
}

/**
 * Build child-process environment for a clean Node subprocess even when invoked
 * from an Electron host (`ELECTRON_RUN_AS_NODE=1`).
 */
export function buildCodecSubprocessEnv(
  env: NodeJS.ProcessEnv = process.env,
  versions: Readonly<Record<string, string | undefined>> = process.versions,
): NodeJS.ProcessEnv {
  const next: NodeJS.ProcessEnv = { ...env };
  if (typeof versions.electron === "string" && versions.electron.length > 0) {
    next.ELECTRON_RUN_AS_NODE = "1";
  }
  return next;
}

/**
 * Run a short ESM script inside an isolated Node subprocess (with
 * `ELECTRON_RUN_AS_NODE=1` when running under Electron) and return parsed JSON.
 */
export function runCodecSubprocessEval<TResult = unknown>(
  script: string,
  options: Readonly<{
    signal?: AbortSignal;
    timeoutMs?: number;
    execPath?: string;
    env?: NodeJS.ProcessEnv;
  }> = {},
): Promise<TResult> {
  return new Promise<TResult>((resolvePromise, rejectPromise) => {
    const child = execFile(
      options.execPath ?? process.execPath,
      ["--input-type=module", "--eval", script],
      {
        env: buildCodecSubprocessEnv(options.env),
        timeout: options.timeoutMs ?? 60_000,
        maxBuffer: 16 * 1024 * 1024,
        ...(options.signal ? { signal: options.signal } : {}),
      },
      (error, stdout, stderr) => {
        if (error) {
          const detail = stderr.trim();
          rejectPromise(
            new Error(detail ? `Codec subprocess failed: ${detail}` : `Codec subprocess failed: ${error.message}`),
          );
          return;
        }
        try {
          const lines = stdout.trim().split("\n");
          const last = lines[lines.length - 1] ?? "null";
          resolvePromise(JSON.parse(last) as TResult);
        } catch (parseError) {
          rejectPromise(
            new Error(`Codec subprocess emitted invalid JSON: ${parseError instanceof Error ? parseError.message : String(parseError)}`),
          );
        }
      },
    );
    child.stdin?.end();
  });
}
