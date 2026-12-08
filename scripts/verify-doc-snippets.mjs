#!/usr/bin/env node
/**
 * Verify TypeScript/TSX snippets across README.md, AGENTS.md, docs/, and skills/
 * against @foxworth/superimg's real package.json `exports` and current public symbols.
 *
 * Usage:
 *   node scripts/verify-doc-snippets.mjs [--json] [--strict]
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const REMOVED_ROOT_SYMBOLS = new Set([
  "compose",
  "sequence",
  "together",
  "choose",
  "time",
  "arrange",
  "ArrangeError",
]);

const LEGACY_STDLIB_PROPS = [
  "std.layers",
  "std.carousel",
  "std.stack",
  "std.reveal.",
  "std.css(",
  "std.viz.",
];

function collectMarkdownFiles(root) {
  const files = [];
  for (const top of ["README.md", "AGENTS.md"]) {
    const p = join(root, top);
    if (existsSync(p)) files.push(p);
  }
  for (const dir of ["docs", "skills"]) {
    const base = join(root, dir);
    if (!existsSync(base)) continue;
    const walk = (d) => {
      for (const entry of readdirSync(d)) {
        if (entry === "proposals" || entry === "node_modules") continue;
        const full = join(d, entry);
        const st = statSync(full);
        if (st.isDirectory()) walk(full);
        else if (entry.endsWith(".md")) files.push(full);
      }
    };
    walk(base);
  }
  return files.sort();
}

function extractTsBlocks(markdown) {
  const blocks = [];
  const lines = markdown.split(/\r?\n/);
  let inBlock = false;
  let lang = "";
  let startLine = 0;
  let buf = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!inBlock) {
      const m = line.match(/^```(ts|tsx|typescript|js|mjs)\b/);
      if (m) {
        inBlock = true;
        lang = m[1];
        startLine = i + 2;
        buf = [];
      }
    } else if (/^```\s*$/.test(line)) {
      blocks.push({ lang, startLine, code: buf.join("\n") });
      inBlock = false;
      buf = [];
    } else {
      buf.push(line);
    }
  }
  return blocks;
}

function loadExportMap(root) {
  const pkgPaths = [
    { name: "@foxworth/superimg", path: join(root, "packages/superimg/package.json") },
    { name: "@foxworth/superimg-cli", path: join(root, "packages/superimg-cli/package.json") },
    { name: "@foxworth/superimg-node", path: join(root, "packages/superimg-node-public/package.json") },
    {
      name: "@foxworth/superimg-interactions",
      path: join(root, "packages/superimg-interactions-public/package.json"),
    },
  ];
  const map = new Map();
  for (const { name, path } of pkgPaths) {
    if (!existsSync(path)) continue;
    const pkg = JSON.parse(readFileSync(path, "utf8"));
    const subpaths = new Set(Object.keys(pkg.exports ?? {}));
    map.set(name, subpaths);
  }
  return map;
}

export function verifyDocSnippets({ root = DEFAULT_ROOT } = {}) {
  const exportMap = loadExportMap(root);
  const files = collectMarkdownFiles(root);
  const issues = [];
  let snippetsChecked = 0;

  const importRe =
    /import\s+(?:type\s+)?(?:\{([^}]*)\}|[\w*,\s]+)\s+from\s+["']([^"']+)["']/g;

  for (const file of files) {
    const rel = relative(root, file);
    const md = readFileSync(file, "utf8");
    const blocks = extractTsBlocks(md);
    for (const block of blocks) {
      snippetsChecked++;
      for (const m of block.code.matchAll(importRe)) {
        const namedClause = m[1] ?? "";
        const spec = m[2];
        const offsetLines = block.code.slice(0, m.index).split("\n").length - 1;
        const line = block.startLine + offsetLines;

        // Check legacy unscoped `superimg` or `superimg/*` imports
        if (spec === "superimg" || spec.startsWith("superimg/")) {
          issues.push({
            file: rel,
            line,
            kind: "legacy-import",
            detail: `Unscoped legacy import "${spec}" — use "@foxworth/superimg${spec.slice("superimg".length)}"`,
          });
          continue;
        }

        // Check @foxworth/superimg* package exports
        for (const [pkgName, subpaths] of exportMap.entries()) {
          if (spec === pkgName || spec.startsWith(`${pkgName}/`)) {
            const sub = spec === pkgName ? "." : `./${spec.slice(pkgName.length + 1)}`;
            if (!subpaths.has(sub)) {
              issues.push({
                file: rel,
                line,
                kind: "broken-subpath",
                detail: `Import "${spec}" is not exported in ${pkgName}/package.json (missing "${sub}")`,
              });
            }
            if (pkgName === "@foxworth/superimg" && sub === "." && namedClause) {
              for (const part of namedClause.split(",")) {
                const sym = part
                  .trim()
                  .replace(/^type\s+/, "")
                  .split(/\s+as\s+/)[0]
                  .trim();
                if (REMOVED_ROOT_SYMBOLS.has(sym)) {
                  issues.push({
                    file: rel,
                    line,
                    kind: "removed-symbol",
                    detail: `Symbol "${sym}" is not exported from "@foxworth/superimg" root`,
                  });
                }
              }
            }
          }
        }
      }

      // Check legacy HTML-string stdlib calls in docs/skills
      for (const prop of LEGACY_STDLIB_PROPS) {
        const idx = block.code.indexOf(prop);
        if (idx >= 0) {
          const offsetLines = block.code.slice(0, idx).split("\n").length - 1;
          issues.push({
            file: rel,
            line: block.startLine + offsetLines,
            kind: "removed-symbol",
            detail: `Legacy HTML-string stdlib call "${prop}"`,
          });
        }
      }
    }
  }

  return { filesScanned: files.length, snippetsChecked, issues };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const asJson = args.includes("--json");
  const strict = args.includes("--strict");
  const result = verifyDocSnippets();
  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(
      `Checked ${result.snippetsChecked} code blocks across ${result.filesScanned} markdown files: ${result.issues.length} issue(s)`,
    );
    for (const issue of result.issues) {
      console.log(`  [${issue.kind}] ${issue.file}:${issue.line} — ${issue.detail}`);
    }
  }
  if (strict && result.issues.length > 0) {
    process.exitCode = 1;
  }
}
