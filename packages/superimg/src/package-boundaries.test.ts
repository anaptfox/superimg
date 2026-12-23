/**
 * Package-boundary structural tests for runtime/player/ir vs operations.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = join(here, "..");
const repoRoot = join(pkgRoot, "../..");

function extractEsmImports(source: string): string[] {
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const specs: string[] = [];
  for (const m of stripped.matchAll(
    /(?:^|[\n;])\s*(?:import|export)\s+(?:[^"';\n]*?\s+from\s+)?["']([^"']+)["']/g,
  )) {
    if (m[1]) specs.push(m[1]);
  }
  for (const m of stripped.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)) {
    if (m[1]) specs.push(m[1]);
  }
  return specs;
}

function listFilesRecursive(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRecursive(abs));
    else if (entry.isFile()) out.push(abs);
  }
  return out;
}

const FORBIDDEN = [
  "playwright",
  "@mediabunny/server",
  "sharp",
  "ffmpeg",
  "better-sqlite3",
  "node:child_process",
];

function packageJson(): { exports: Record<string, unknown>; bin?: unknown } {
  return JSON.parse(readFileSync(join(pkgRoot, "package.json"), "utf8")) as {
    exports: Record<string, unknown>;
    bin?: unknown;
  };
}

describe("superimg package boundaries", () => {
  it("exposes runtime, player, and ir without operations or a bin", () => {
    const pkg = packageJson();
    const exports = pkg.exports;
    expect(exports["./stdlib"]).toBeTruthy();
    for (const pack of ["rough", "date", "code", "viz", "katex", "mermaid", "lottie"]) expect(exports[`./stdlib/${pack}`]).toBeTruthy();
    expect(exports["./compose"]).toBeTruthy();
    expect(exports["./scene"]).toBeTruthy();
    expect(exports["./interactive"]).toBeTruthy();
    expect(exports["./runtime"]).toBeTruthy();
    expect(exports["./runtime/html"]).toBeTruthy();
    expect(exports["./ir"]).toBeTruthy();
    expect(exports["./player"]).toBeTruthy();
    expect(exports["./next"]).toBeTruthy();
    expect(exports["./astro"]).toBeTruthy();
    expect(exports["./react-router"]).toBeTruthy();
    expect(exports["./tanstack-start"]).toBeTruthy();
    expect(exports["./docusaurus"]).toBeTruthy();
    expect(exports["./player/deck"]).toBeUndefined();
    expect(exports["./player/dom"]).toBeUndefined();
    expect(exports["./player/program"]).toBeUndefined();
    expect(exports["./composition/prepare"]).toBeUndefined();
    expect(exports["./stdlib/math"]).toBeUndefined();
    expect(exports["./stdlib/easing"]).toBeUndefined();
    expect(exports["./stdlib/arrange"]).toBeUndefined();

    expect(exports["./interactive/define"]).toBeUndefined();
    expect(exports["./interactive/player"]).toBeUndefined();
    expect(exports["./react/player"]).toBeUndefined();
    expect(exports["./react/interactive"]).toBeUndefined();
    expect(exports["./react/session"]).toBeUndefined();
    expect(exports["./runtime/describe"]).toBeUndefined();
    expect(exports["./protocol"]).toBeDefined();
    expect(exports["./takes"]).toBeUndefined();
    expect(exports["./review"]).toBeDefined();
    expect(exports["./operations"]).toBeUndefined();
    expect(pkg.bin).toBeUndefined();
    expect(exports["./media"]).toBeUndefined();
    expect(exports["./render-client"]).toBeUndefined();
    for (const removed of [
      "./define",
      "./node",
      "./browser",
      "./edge",
      "./server",
      "./adapters",
      "./bundler",
      "./compile",
    ]) {
      expect(exports[removed]).toBeUndefined();
    }
    expect(exports["./ir/schema/media-ir.json"]).toBeTruthy();
    expect(exports["./ir/schema/media-ir-v1.json"]).toBeUndefined();
  });

  it("client entry sources avoid forbidden server imports", () => {
    for (const rel of [
      "src/runtime.browser.ts",
      "src/runtime.edge.ts",
      "src/runtime.html.ts",
      "src/index.player.ts",
      "src/index.compose.ts",
      "src/index.stdlib.ts",
      "src/index.ir.ts",
    ]) {
      const text = readFileSync(join(pkgRoot, rel), "utf8");
      // Strip comments so "no FFmpeg" docs do not false-positive
      const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      for (const bad of FORBIDDEN) {
        expect(
          code,
          `${rel} must not import ${bad}`,
        ).not.toMatch(
          new RegExp(
            `from\\s+["'][^"']*${bad.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^"']*["']`,
          ),
        );
      }
      expect(code).not.toMatch(/compileMediaArtifact|from ["']@superimg\/core\/ir-node/);
    }
  });

  it("draft schema asset is media-ir.json not v1", () => {
    const schemaSrc = join(
      pkgRoot,
      "../superimg-core/src/ir/pure/media-ir.schema.json",
    );
    expect(existsSync(schemaSrc)).toBe(true);
    const schema = readFileSync(schemaSrc, "utf8");
    expect(schema).toContain('"const": 0');
    expect(schema).not.toContain("media-ir-v1");
  });

  it("protocol dist graph stays zero-dep and compact (<= 12 KB)", () => {
    const distEntry = "packages/superimg/dist/protocol.js";
    if (!existsSync(join(repoRoot, distEntry))) return;
    const visited = new Set<string>();
    let totalBytes = 0;
    const walk = (relPath: string) => {
      const normalized = posix.normalize(relPath);
      const abs = join(repoRoot, normalized);
      if (visited.has(normalized) || !existsSync(abs)) return;
      visited.add(normalized);
      const src = readFileSync(abs, "utf8");
      totalBytes += Buffer.byteLength(src, "utf8");
      for (const spec of extractEsmImports(src)) {
        expect(spec.startsWith("."), `${normalized} must not import external "${spec}"`).toBe(true);
        const next = posix.join(posix.dirname(normalized), spec);
        expect(
          /(?:layout|primitives|plan|viz|charts|render)/u.test(posix.basename(next)),
          `${normalized} must not pull rendering/layout chunk ${next}`,
        ).toBe(false);
        walk(next);
      }
    };
    walk(distEntry);
    expect(totalBytes).toBeLessThanOrEqual(12_288);
  });

  it("passive player dist graph carries zero interactive weight and client dist graphs leak no server modules", () => {
    const forbiddenDist = [...FORBIDDEN, "child_process", "node:fs", "fs"];
    const walkDist = (entryRel: string, banInteractive: boolean) => {
      const visited = new Set<string>();
      const walk = (relPath: string) => {
        const normalized = posix.normalize(relPath);
        const abs = join(repoRoot, normalized);
        if (visited.has(normalized) || !existsSync(abs)) return;
        visited.add(normalized);
        if (banInteractive) {
          expect(posix.basename(normalized).includes("interactive"), normalized).toBe(false);
        }
        for (const spec of extractEsmImports(readFileSync(abs, "utf8"))) {
          if (banInteractive) {
            expect(spec.includes("interactive"), `${normalized} imports ${spec}`).toBe(false);
          }
          if (spec.startsWith(".")) {
            walk(posix.join(posix.dirname(normalized), spec));
          } else {
            for (const bad of forbiddenDist) {
              expect(
                spec === bad || spec.startsWith(`${bad}/`),
                `${normalized} must not import forbidden server module ${bad}`,
              ).toBe(false);
            }
          }
        }
      };
      walk(entryRel);
    };

    walkDist("packages/superimg/dist/player.js", true);
    for (const entry of [
      "packages/superimg/dist/runtime/html.js",
      "packages/superimg/dist/index.js",
      "packages/superimg/dist/stdlib.js",
      "packages/superimg/dist/ir.js",
    ]) {
      walkDist(entry, false);
    }
  });

  it("enforces security rails: no --no-sandbox, no CI npm publish, and clean public dependency boundaries", () => {
    for (const dir of ["packages/superimg-encode/src", "packages/superimg-cli/src"]) {
      for (const abs of listFilesRecursive(join(repoRoot, dir))) {
        if (!/\.(?:[cm]?[jt]sx?)$/u.test(abs) || /\.test\./u.test(abs)) continue;
        const code = readFileSync(abs, "utf8")
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .replace(/\/\/.*$/gm, "");
        expect(code, `${abs} must not pass --no-sandbox`).not.toMatch(/--no-sandbox\b/u);
      }
    }

    for (const abs of listFilesRecursive(join(repoRoot, ".github/workflows"))) {
      if (!/\.ya?ml$/u.test(abs)) continue;
      const yaml = readFileSync(abs, "utf8").replace(/^\s*#.*$/gm, "");
      expect(yaml, `${abs} must not run npm/pnpm publish`).not.toMatch(/\b(?:npm|pnpm)\s+publish\b/i);
      expect(yaml, `${abs} must not reference npm publish tokens`).not.toMatch(/\b(?:NPM_TOKEN|NODE_AUTH_TOKEN)\b/);
      expect(yaml, `${abs} must not grant id-token: write`).not.toMatch(/^\s*id-token\s*:\s*write\b/m);
    }

    const typesPkg = JSON.parse(
      readFileSync(join(repoRoot, "packages/superimg-types/package.json"), "utf8"),
    ) as { dependencies?: Record<string, string> };
    expect(Object.keys(typesPkg.dependencies ?? {})).toEqual([]);

    for (const dir of [
      "packages/superimg",
      "packages/superimg-cli",
      "packages/superimg-node-public",
      "packages/superimg-interactions-public",
    ]) {
      const manifest = JSON.parse(
        readFileSync(join(repoRoot, dir, "package.json"), "utf8"),
      ) as { dependencies?: Record<string, string> };
      const leaked = Object.keys(manifest.dependencies ?? {}).filter((d) =>
        d.startsWith("@superimg/"),
      );
      expect(leaked, `${dir} must not leak @superimg/* runtime deps`).toEqual([]);
    }
  });
});
