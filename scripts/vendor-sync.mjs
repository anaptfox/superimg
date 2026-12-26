#!/usr/bin/env node
//! Fetch, build, and pack private/sibling `@foxworth/*` repos declared in `vendor.lock.json`
//! into the gitignored `vendor/` directory, then link them via `pnpm install`.
//!
//! Usage:
//!   node scripts/vendor-sync.mjs                      # populate any missing tarballs at pinned refs
//!   node scripts/vendor-sync.mjs --force              # re-pull and rebuild all pinned packages
//!   node scripts/vendor-sync.mjs --update             # pull latest `main`, update vendor.lock.json
//!   node scripts/vendor-sync.mjs --package @foxworth/boundary --ref main
//!   node scripts/vendor-sync.mjs --package @foxworth/sigil --ref main
//!
//! Clones with `gh repo clone` (falling back to SSH), so the author needs read access to each repo.
//! Sidecars packed next to the archive (`<tgz>.receipt.json`, `.manifest.json`, `.qualification.json`)
//! are copied alongside it, and a receipt's tarball digest must match the packed bytes.
//!   node scripts/vendor-sync.mjs --check              # fail if any tarball is missing from vendor/

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const lockPath = join(root, "vendor.lock.json");

function parseArgs(argv) {
  const opts = {
    packageFilter: null,
    refOverride: null,
    repoOverride: null,
    force: false,
    update: false,
    checkOnly: false,
    noInstall: false,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--force" || arg === "-f") opts.force = true;
    else if (arg === "--update" || arg === "-u") {
      opts.update = true;
      opts.force = true;
    } else if (arg === "--check") opts.checkOnly = true;
    else if (arg === "--no-install") opts.noInstall = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--package" && argv[i + 1]) opts.packageFilter = argv[++i];
    else if (arg === "--ref" && argv[i + 1]) {
      opts.refOverride = argv[++i];
      opts.force = true;
    } else if (arg === "--repo" && argv[i + 1]) {
      opts.repoOverride = argv[++i];
      opts.force = true;
    }
  }
  return opts;
}

function run(cmd, args, cwd = root, stdio = "inherit") {
  return execFileSync(cmd, args, { cwd, stdio, encoding: "utf8" });
}

function cloneRepo(repo, targetDir) {
  const isFullUrl = /^(?:https?:\/\/|ssh:\/\/|git@|file:\/\/)/i.test(repo);
  if (!isFullUrl && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    try {
      run("gh", ["repo", "clone", repo, targetDir]);
      return `https://github.com/${repo}`;
    } catch {
      try {
        run("git", ["clone", `git@github.com:${repo}.git`, targetDir]);
      } catch {
        console.error(`\nCould not clone ${repo}. Building SuperImg needs read access to that GitHub repo.\nRun \`gh auth login\` with an account that has access, then \`just vendor\`.`);
        process.exit(1);
      }
      return `https://github.com/${repo}`;
    }
  }
  run("git", ["clone", repo, targetDir]);
  return repo.replace(/\.git$/, "");
}

function sha256File(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

function updateWorkspaceOverride(pkgName, tarballRelPath) {
  const wsPath = join(root, "pnpm-workspace.yaml");
  const ws = readFileSync(wsPath, "utf8");
  const escaped = pkgName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`("${escaped}":\\s*)file:[^\\s]+`, "u");
  const nextSpec = `file:${tarballRelPath}`;
  if (!pattern.test(ws)) {
    throw new Error(`Could not locate "${pkgName}" override in pnpm-workspace.yaml`);
  }
  const updated = ws.replace(pattern, `$1${nextSpec}`);
  if (updated !== ws) {
    writeFileSync(wsPath, updated, "utf8");
  }
}

const opts = parseArgs(process.argv.slice(2));
const lock = JSON.parse(readFileSync(lockPath, "utf8"));
const entries = Object.entries(lock.packages ?? {}).filter(([name]) =>
  opts.packageFilter ? name === opts.packageFilter || name.endsWith(`/${opts.packageFilter}`) : true,
);

if (entries.length === 0) {
  throw new Error(`No matching package in vendor.lock.json for filter "${opts.packageFilter}"`);
}

if (opts.checkOnly) {
  const missing = [];
  for (const [name, entry] of entries) {
    const abs = join(root, entry.tarball);
    if (!existsSync(abs)) missing.push(`${name} (${entry.tarball})`);
  }
  if (missing.length > 0) {
    console.error(`Missing vendored packages:\n  - ${missing.join("\n  - ")}\nRun \`just vendor\` to pull them.`);
    process.exit(1);
  }
  console.log(`✓ All ${entries.length} vendored package(s) present under vendor/`);
  process.exit(0);
}

let pulledAny = false;
let lockMutated = false;

for (const [pkgName, entry] of entries) {
  const targetAbs = join(root, entry.tarball);
  if (!opts.force && existsSync(targetAbs)) {
    console.log(`✓ ${pkgName}@${entry.version} already present at ${entry.tarball}`);
    continue;
  }

  const repo = opts.repoOverride ?? entry.repo;
  const ref = opts.refOverride ?? (opts.update ? "main" : entry.ref);
  const scratch = mkdtempSync(join(tmpdir(), `superimg-vendor-${basename(pkgName)}-`));
  try {
    const checkoutDir = join(scratch, "repo");
    console.log(`→ Pulling ${pkgName} from ${repo} @ ${ref}...`);
    const repoUrl = cloneRepo(repo, checkoutDir);

    try {
      run("git", ["checkout", "--detach", ref], checkoutDir);
    } catch {
      run("git", ["fetch", "--tags", "origin", ref], checkoutDir);
      run("git", ["checkout", "--detach", "FETCH_HEAD"], checkoutDir);
    }

    const commit = run("git", ["rev-parse", "HEAD"], checkoutDir, "pipe").trim();
    const dirty = run("git", ["status", "--porcelain"], checkoutDir, "pipe").trim().length > 0;

    for (const [cmd, ...args] of entry.buildSteps) {
      run(cmd, args, checkoutDir);
    }

    const repoPkg = JSON.parse(readFileSync(join(checkoutDir, entry.packageManifest ?? "package.json"), "utf8"));
    const version = repoPkg.version ?? entry.version;
    const packedRel = entry.packedTarball.replaceAll("{version}", version);
    const packedAbs = join(checkoutDir, packedRel);
    if (!existsSync(packedAbs)) {
      throw new Error(`Expected packed archive at ${packedAbs}`);
    }

    const digest = sha256File(packedAbs);
    const receiptAbs = `${packedAbs}.receipt.json`;
    const receipt = existsSync(receiptAbs) ? JSON.parse(readFileSync(receiptAbs, "utf8")) : null;
    if (receipt?.tarball?.sha256 && receipt.tarball.sha256 !== `sha256:${digest}`) {
      throw new Error(`${pkgName} receipt digest ${receipt.tarball.sha256} does not match packed sha256:${digest}`);
    }
    const targetRel = entry.tarball
      .replace(/\/[0-9a-f]{64}\//u, `/${digest}/`)
      .replace(entry.version, version);
    const destAbs = join(root, targetRel);
    const destDir = dirname(destAbs);
    const sourceJsonDir = /^[0-9a-f]{64}$/u.test(basename(destDir)) ? dirname(destDir) : destDir;

    console.log(`→ Packed ${pkgName}@${version} (${commit.slice(0, 7)}) sha256:${digest}`);
    if (opts.dryRun) {
      console.log("  (--dry-run: skipping write)");
      continue;
    }

    mkdirSync(destDir, { recursive: true });
    cpSync(packedAbs, destAbs);

    if (entry.packedReceipt) {
      const receiptSrc = join(checkoutDir, entry.packedReceipt.replaceAll("{version}", version));
      if (existsSync(receiptSrc)) {
        cpSync(receiptSrc, `${destAbs}.receipt.json`);
      }
    }
    const packedName = basename(packedAbs);
    for (const sidecar of readdirSync(dirname(packedAbs))) {
      if (sidecar.startsWith(`${packedName}.`) && sidecar.endsWith(".json")) {
        cpSync(join(dirname(packedAbs), sidecar), join(destDir, `${basename(destAbs)}${sidecar.slice(packedName.length)}`));
      }
    }

    writeFileSync(
      join(sourceJsonDir, "source.json"),
      JSON.stringify(
        {
          package: pkgName,
          version,
          repository: repoUrl,
          sourceCommit: commit,
          sourceWorktreeDirty: dirty,
          archiveSha256: `sha256:${digest}`,
          capturedAt: new Date().toISOString(),
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );

    const contentDigest = receipt?.contentDigest;
    if (
      entry.ref !== commit || entry.version !== version || entry.tarball !== targetRel || entry.repo !== repo ||
      entry.archiveSha256 !== `sha256:${digest}` || entry.contentDigest !== contentDigest || entry.sourceWorktreeDirty !== dirty
    ) {
      entry.repo = repo;
      entry.ref = commit;
      entry.version = version;
      entry.tarball = targetRel;
      entry.archiveSha256 = `sha256:${digest}`;
      if (contentDigest) entry.contentDigest = contentDigest;
      else delete entry.contentDigest;
      entry.sourceWorktreeDirty = dirty;
      lockMutated = true;
    }

    updateWorkspaceOverride(pkgName, targetRel);
    pulledAny = true;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (lockMutated && !opts.dryRun) {
  writeFileSync(lockPath, JSON.stringify(lock, null, 2) + "\n", "utf8");
  console.log("→ Updated vendor.lock.json");
}

if (pulledAny && !opts.noInstall && !opts.dryRun) {
  console.log("→ Running pnpm install...");
  run("pnpm", ["install"], root);
}

console.log("✓ Vendor sync complete.");
