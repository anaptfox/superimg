#!/usr/bin/env node
/**
 * SuperImg Ergonomics Scorecard
 *
 * Measures objective SDK surface, legacy drag, version alignment, CLI complexity,
 * and doc truthfulness metrics. Supports:
 *   node scripts/ergonomics-scorecard.mjs [--json] [--write path.json] [--compare baseline.json]
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyDocSnippets } from "./verify-doc-snippets.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const PUBLIC_PACKAGES = [
  { name: "@foxworth/superimg", dir: "packages/superimg" },
  { name: "@foxworth/superimg-cli", dir: "packages/superimg-cli" },
  { name: "@foxworth/superimg-node", dir: "packages/superimg-node-public" },
  { name: "@foxworth/superimg-interactions", dir: "packages/superimg-interactions-public" },
];

const LEGACY_STDLIB_FILES = [
  "layers.ts",
  "reveal.ts",
  "carousel.ts",
  "stack.ts",
  "backgrounds.ts",
  "montage.ts",
  "css.ts",
];

const FRAMEWORK_SUBPATHS = new Set([
  "./vite",
  "./next",
  "./astro",
  "./react-router",
  "./tanstack-start",
  "./docusaurus",
]);

const DUPLICATE_SUBPATH_PAIRS = [
  ["./arrange", "./stdlib/arrange"],
  ["./code", "./stdlib/code"],
  ["./player", "./player/dom"],
  ["./interactive", "./interactive/define"],
];

function countRuntimeExportsFromSnapshot() {
  const snapPath = join(ROOT, "packages/superimg/src/__snapshots__/export-keys.test.ts.snap");
  if (!existsSync(snapPath)) return null;
  const text = readFileSync(snapPath, "utf8");
  // Deduplicate by subpath: take the first condition block per subpath.
  const seenSubpaths = new Set();
  let total = 0;
  const blockRe =
    /exports\[`published export keys > ([^\s]+) \[[^\]]+\] exports no minified names 1`\] = `\s*\[([\s\S]*?)\]\s*`;/g;
  for (const m of text.matchAll(blockRe)) {
    const subpath = m[1];
    if (seenSubpaths.has(subpath)) continue;
    seenSubpaths.add(subpath);
    const items = m[2].match(/"[^"]+"/g) ?? [];
    total += items.length;
  }
  return total;
}

function measureCliSurface() {
  const cliDir = join(ROOT, "packages/superimg-cli/src/cli");
  const indexSrc = existsSync(join(cliDir, "index.ts"))
    ? readFileSync(join(cliDir, "index.ts"), "utf8")
    : "";
  // Count .command("...") registrations across cli/index.ts and cli/commands/*.ts
  const commands = new Set();
  const walkFiles = [join(cliDir, "index.ts")];
  const commandsDir = join(cliDir, "commands");
  if (existsSync(commandsDir)) {
    for (const f of readdirSync(commandsDir)) {
      if (f.endsWith(".ts") && !f.endsWith(".test.ts")) {
        walkFiles.push(join(commandsDir, f));
      }
    }
  }
  for (const fp of walkFiles) {
    if (!existsSync(fp)) continue;
    const src = readFileSync(fp, "utf8");
    for (const m of src.matchAll(/program\s*\.\s*command\(\s*["'`]([a-z0-9-]+)(?:\s|["'`])/g)) {
      commands.add(m[1]);
    }
  }
  const countCommandFlags = (cmdName) => {
    const startRe = new RegExp(`\\.command\\(\\s*["'\`]${cmdName}(?:\\s|["'\`])`);
    const match = startRe.exec(indexSrc);
    if (!match) return 0;
    const after = indexSrc.slice(match.index + match[0].length);
    const nextCmd = after.search(/\nprogram\s*\.\s*command\(/);
    const block = nextCmd >= 0 ? after.slice(0, nextCmd) : after;
    return (block.match(/\.(?:option|requiredOption)\(/g) ?? []).length;
  };
  const exportFlagCount = countCommandFlags("export");
  const checkFlagCount = countCommandFlags("check");
  return {
    topLevelCommands: commands.size,
    exportFlagCount,
    checkFlagCount,
    hasGroupedHelp: /addHelpText|Core Authoring|Advanced/i.test(indexSrc),
  };
}

export function collectScorecard() {
  const superimgPkg = JSON.parse(readFileSync(join(ROOT, "packages/superimg/package.json"), "utf8"));
  const exportKeys = Object.keys(superimgPkg.exports ?? {});
  const jsSubpaths = exportKeys.filter((k) => !k.endsWith(".json"));
  const internalSubpaths = jsSubpaths.filter((k) => k.includes("/internal/"));
  const frameworkSubpaths = jsSubpaths.filter((k) => FRAMEWORK_SUBPATHS.has(k));
  const coreSubpaths = jsSubpaths.filter(
    (k) => !k.includes("/internal/") && !FRAMEWORK_SUBPATHS.has(k),
  );
  const duplicatePairsPresent = DUPLICATE_SUBPATH_PAIRS.filter(
    ([a, b]) => jsSubpaths.includes(a) && jsSubpaths.includes(b),
  );

  const legacyStdlibPresent = LEGACY_STDLIB_FILES.filter((f) =>
    existsSync(join(ROOT, "packages/superimg-stdlib/src", f)),
  );

  const versions = {};
  for (const p of PUBLIC_PACKAGES) {
    const pkg = JSON.parse(readFileSync(join(ROOT, p.dir, "package.json"), "utf8"));
    versions[p.name] = pkg.version;
  }
  const uniqueVersions = [...new Set(Object.values(versions))];

  const cli = measureCliSurface();
  const docs = verifyDocSnippets({ root: ROOT });

  return {
    capturedAt: new Date().toISOString(),
    sdk: {
      totalExportKeys: exportKeys.length,
      jsSubpaths: jsSubpaths.length,
      coreSubpaths: coreSubpaths.length,
      frameworkSubpaths: frameworkSubpaths.length,
      frameworkSubpathList: frameworkSubpaths,
      internalSubpaths: internalSubpaths.length,
      internalSubpathList: internalSubpaths,
      duplicateSubpathPairs: duplicatePairsPresent.length,
      duplicatePairList: duplicatePairsPresent,
      hasStdlibBarrel: jsSubpaths.includes("./stdlib"),
      runtimeExportsFromSnapshot: countRuntimeExportsFromSnapshot(),
    },
    legacy: {
      htmlStdlibModulesPresent: legacyStdlibPresent.length,
      htmlStdlibModuleList: legacyStdlibPresent,
      hasLegacyParkExamples: existsSync(join(ROOT, "examples/_park")),
      hasDuplicateInternalDocsDir: existsSync(join(ROOT, "internal-docs")),
    },
    packages: {
      versions,
      alignedCount: Object.values(versions).filter((v) => v === versions["@foxworth/superimg"]).length,
      totalPublicPackages: PUBLIC_PACKAGES.length,
      allVersionsLocked: uniqueVersions.length === 1,
    },
    cli,
    docs: {
      filesScanned: docs.filesScanned,
      snippetsChecked: docs.snippetsChecked,
      brokenImports: docs.issues.filter((i) => i.kind === "broken-subpath").length,
      legacyImports: docs.issues.filter((i) => i.kind === "legacy-import").length,
      removedSymbols: docs.issues.filter((i) => i.kind === "removed-symbol").length,
      totalIssues: docs.issues.length,
    },
  };
}

function formatTable(current, baseline = null) {
  const rows = [
    ["JS export subpaths", baseline?.sdk?.jsSubpaths, current.sdk.jsSubpaths],
    ["  Core subpaths", baseline?.sdk?.coreSubpaths, current.sdk.coreSubpaths],
    ["  Framework adapter subpaths", baseline?.sdk?.frameworkSubpaths, current.sdk.frameworkSubpaths],
    ["  Leaked ./internal/* subpaths", baseline?.sdk?.internalSubpaths, current.sdk.internalSubpaths],
    ["  Duplicate subpath pairs", baseline?.sdk?.duplicateSubpathPairs, current.sdk.duplicateSubpathPairs],
    ["Has @foxworth/superimg/stdlib barrel", baseline?.sdk?.hasStdlibBarrel, current.sdk.hasStdlibBarrel],
    ["Runtime exports (snapshot)", baseline?.sdk?.runtimeExportsFromSnapshot, current.sdk.runtimeExportsFromSnapshot],
    ["Legacy HTML stdlib modules", baseline?.legacy?.htmlStdlibModulesPresent, current.legacy.htmlStdlibModulesPresent],
    ["Public package version alignment", baseline ? `${baseline.packages.alignedCount}/${baseline.packages.totalPublicPackages}` : undefined, `${current.packages.alignedCount}/${current.packages.totalPublicPackages}`],
    ["CLI top-level commands", baseline?.cli?.topLevelCommands, current.cli.topLevelCommands],
    ["CLI export flags", baseline?.cli?.exportFlagCount, current.cli.exportFlagCount],
    ["CLI check flags", baseline?.cli?.checkFlagCount, current.cli.checkFlagCount],
    ["Doc snippet issues (total)", baseline?.docs?.totalIssues, current.docs.totalIssues],
    ["  Broken subpath imports", baseline?.docs?.brokenImports, current.docs.brokenImports],
    ["  Legacy 'superimg' imports", baseline?.docs?.legacyImports, current.docs.legacyImports],
    ["  Removed/stale symbol refs", baseline?.docs?.removedSymbols, current.docs.removedSymbols],
  ];
  const lines = [];
  if (baseline) {
    lines.push("| Metric | Baseline | Current |");
    lines.push("|---|---:|---:|");
    for (const [label, b, c] of rows) {
      lines.push(`| ${label} | ${b ?? "-"} | ${c ?? "-"} |`);
    }
  } else {
    lines.push("| Metric | Current |");
    lines.push("|---|---:|");
    for (const [label, , c] of rows) {
      lines.push(`| ${label} | ${c ?? "-"} |`);
    }
  }
  return lines.join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const asJson = args.includes("--json");
  const writeIdx = args.indexOf("--write");
  const compareIdx = args.indexOf("--compare");

  const current = collectScorecard();
  if (writeIdx >= 0 && args[writeIdx + 1]) {
    const outPath = resolve(ROOT, args[writeIdx + 1]);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(current, null, 2)}\n`);
  }
  const baseline =
    compareIdx >= 0 && args[compareIdx + 1]
      ? JSON.parse(readFileSync(resolve(ROOT, args[compareIdx + 1]), "utf8"))
      : null;

  if (asJson) {
    console.log(JSON.stringify(baseline ? { baseline, current } : current, null, 2));
  } else {
    console.log(formatTable(current, baseline));
  }
}
