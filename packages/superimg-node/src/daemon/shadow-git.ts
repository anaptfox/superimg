//! Zero-pollution Shadow-Git Snapshots & Staged Revert (`RewindCheckpoint`).
//! Uses `<projectRoot>/.superimg/shadow-git` as an isolated GIT_DIR against the
//! real working tree — never touches the repository's `.git` history or index,
//! and never copies the project directory.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export interface ShadowSnapshotRecord {
  readonly sha: string;
  readonly label: string;
  readonly createdAt: string;
  readonly visualHashes?: Readonly<Record<string, string>>;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface ShadowSnapshotDiffFile {
  readonly status: "A" | "M" | "D" | "R" | string;
  readonly path: string;
}

export interface ShadowSnapshotDiff {
  readonly fromSha: string;
  readonly toSha: string | "working-tree";
  readonly files: readonly ShadowSnapshotDiffFile[];
}

const SHADOW_EXCLUDES = [
  ".git/",
  ".superimg/",
  "node_modules/",
  "dist/",
  "dist-release/",
  ".turbo/",
  ".next/",
  "out/",
].join("\n") + "\n";

function shadowGitDir(projectRoot: string): string {
  return join(resolve(projectRoot), ".superimg", "shadow-git");
}

function shadowMetaPath(projectRoot: string): string {
  return join(resolve(projectRoot), ".superimg", "shadow-snapshots.json");
}

function runShadowGit(projectRoot: string, args: readonly string[]): string {
  const workTree = resolve(projectRoot);
  const gitDir = shadowGitDir(workTree);
  return execFileSync("git", [`--git-dir=${gitDir}`, `--work-tree=${workTree}`, ...args], {
    cwd: workTree,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "SuperImg Snapshot",
      GIT_AUTHOR_EMAIL: "snapshot@superimg.local",
      GIT_COMMITTER_NAME: "SuperImg Snapshot",
      GIT_COMMITTER_EMAIL: "snapshot@superimg.local",
    },
  }).trim();
}

function ensureShadowRepo(projectRoot: string): void {
  const workTree = resolve(projectRoot);
  const gitDir = shadowGitDir(workTree);
  if (!existsSync(join(gitDir, "HEAD"))) {
    mkdirSync(gitDir, { recursive: true });
    execFileSync("git", ["init", "--bare", gitDir], { stdio: "pipe" });
    const infoDir = join(gitDir, "info");
    mkdirSync(infoDir, { recursive: true });
    writeFileSync(join(infoDir, "exclude"), SHADOW_EXCLUDES, "utf8");
  }
}

function readMetadataLog(projectRoot: string): ShadowSnapshotRecord[] {
  const file = shadowMetaPath(projectRoot);
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8"));
    return Array.isArray(parsed) ? (parsed as ShadowSnapshotRecord[]) : [];
  } catch {
    return [];
  }
}

function writeMetadataLog(projectRoot: string, records: readonly ShadowSnapshotRecord[]): void {
  const file = shadowMetaPath(projectRoot);
  mkdirSync(join(resolve(projectRoot), ".superimg"), { recursive: true });
  writeFileSync(file, JSON.stringify(records, null, 2) + "\n", "utf8");
}

/**
 * Capture a lossless working-tree snapshot into `.superimg/shadow-git` without
 * modifying the real `.git` repository or copying project directories.
 */
export function createShadowSnapshot(
  projectRoot: string,
  options: {
    readonly label?: string;
    readonly visualHashes?: Readonly<Record<string, string>>;
    readonly metadata?: Readonly<Record<string, unknown>>;
  } = {},
): ShadowSnapshotRecord {
  const root = resolve(projectRoot);
  ensureShadowRepo(root);

  runShadowGit(root, ["add", "-A"]);
  const treeSha = runShadowGit(root, ["write-tree"]);
  const log = readMetadataLog(root);
  const parent = log.length > 0 ? log[log.length - 1]!.sha : undefined;
  const label = options.label ?? `snapshot-${log.length + 1}`;

  const commitArgs = ["commit-tree", treeSha, "-m", label];
  if (parent) commitArgs.push("-p", parent);
  const sha = runShadowGit(root, commitArgs);

  const record: ShadowSnapshotRecord = {
    sha,
    label,
    createdAt: new Date().toISOString(),
    ...(options.visualHashes ? { visualHashes: options.visualHashes } : {}),
    ...(options.metadata ? { metadata: options.metadata } : {}),
  };
  writeMetadataLog(root, [...log, record]);
  return record;
}

/** List captured shadow-git snapshots in chronological order. */
export function listShadowSnapshots(projectRoot: string): readonly ShadowSnapshotRecord[] {
  return readMetadataLog(projectRoot);
}

/** Diff a snapshot against another snapshot or the current working tree. */
export function diffShadowSnapshot(
  projectRoot: string,
  fromSha: string,
  toSha?: string,
): ShadowSnapshotDiff {
  const root = resolve(projectRoot);
  ensureShadowRepo(root);

  let raw: string;
  if (toSha) {
    raw = runShadowGit(root, ["diff", "--name-status", fromSha, toSha]);
  } else {
    runShadowGit(root, ["add", "-A"]);
    const currentTree = runShadowGit(root, ["write-tree"]);
    raw = runShadowGit(root, ["diff-tree", "-r", "--name-status", fromSha, currentTree]);
  }

  const files: ShadowSnapshotDiffFile[] = raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [status = "M", ...rest] = line.split(/\t+/);
      return { status, path: rest.join("\t") };
    });

  return {
    fromSha,
    toSha: toSha ?? "working-tree",
    files,
  };
}

/**
 * Restore the working tree (or a subset of relative paths) to a previously
 * captured shadow-git snapshot. Never touches `.git` or `.superimg`.
 */
export function revertToShadowSnapshot(
  projectRoot: string,
  sha: string,
  options: { readonly files?: readonly string[] } = {},
): { readonly revertedTo: string; readonly files: readonly string[] } {
  const root = resolve(projectRoot);
  ensureShadowRepo(root);

  const diff = diffShadowSnapshot(root, sha);
  const args = ["checkout", sha, "--"];
  if (options.files && options.files.length > 0) {
    for (const file of options.files) {
      if (file.startsWith("/") || file.includes("..") || file.startsWith(".git") || file.startsWith(".superimg")) {
        throw new Error(`Invalid shadow revert path: ${file}`);
      }
      args.push(file);
    }
  } else {
    args.push(".");
  }
  runShadowGit(root, args);
  return {
    revertedTo: sha,
    files: options.files && options.files.length > 0 ? [...options.files] : diff.files.map((f) => f.path),
  };
}
