//! Fast OXC-based source dependency graph hashing & optional check disk cache.
//! Computes deterministic per-source SHA-256 digests over entry + transitive
//! local imports in milliseconds without invoking Rolldown.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { parseSync } from "oxc-parser";
import { codeImportCacheIdentity, parseCodeQuery } from "@superimg/core/bundler";
import { normalizeProjectRoot, resolveMediaSource } from "./project.js";

const GRAPH_HASH_DOMAIN = Buffer.from("superimg.source-graph/v1\0");
const ENGINE_ABI_STAMP = "superimg-check-abi/v2";
const SOURCE_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json"] as const;
const PARSEABLE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);

export interface SourceGraphHashEntry {
  readonly relativePath: string;
  readonly graphHash: string;
  readonly files: readonly string[];
  /** False when a code projection may depend on TypeScript inputs outside this graph. */
  readonly cacheable?: false;
}

export interface HashSourceGraphOptions {
  /** Additional host salt folded into every graph digest (e.g. lockfile or policy version). */
  readonly salt?: string;
}

function stripQueryAndHash(specifier: string): string {
  const q = specifier.indexOf("?");
  const h = specifier.indexOf("#");
  let end = specifier.length;
  if (q >= 0 && q < end) end = q;
  if (h >= 0 && h < end) end = h;
  return specifier.slice(0, end);
}

function resolveLocalSpecifier(fromFile: string, specifier: string): string | undefined {
  const clean = stripQueryAndHash(specifier);
  if (!clean.startsWith(".") && !clean.startsWith("/")) return undefined;
  const base = resolve(dirname(fromFile), clean);

  // Exact file match
  try {
    if (statSync(base).isFile()) return base;
  } catch {
    // Fall through to extension resolution.
  }

  // TypeScript ESM convention: import "./foo.js" -> "./foo.ts" / "./foo.tsx"
  const ext = extname(base);
  if (ext === ".js" || ext === ".jsx" || ext === ".mjs" || ext === ".cjs") {
    const stem = base.slice(0, -ext.length);
    const candidates = ext === ".mjs"
      ? [`${stem}.mts`, `${stem}.ts`]
      : ext === ".cjs"
        ? [`${stem}.cts`, `${stem}.ts`]
        : [`${stem}.ts`, `${stem}.tsx`, `${stem}.mts`];
    for (const candidate of candidates) {
      try {
        if (statSync(candidate).isFile()) return candidate;
      } catch {
        // continue
      }
    }
  }

  // Extensionless file
  for (const candidateExt of SOURCE_EXTENSIONS) {
    const candidate = `${base}${candidateExt}`;
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // continue
    }
  }

  // Directory index
  for (const candidateExt of SOURCE_EXTENSIONS) {
    const candidate = join(base, `index${candidateExt}`);
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // continue
    }
  }

  return undefined;
}

export function collectSpecifiersFromSource(filePath: string, content: string): string[] {
  const ext = extname(filePath);
  if (!PARSEABLE_EXTENSIONS.has(ext)) return [];
  const parsed = parseSync(filePath, content, { sourceType: "module" });
  const specifiers: string[] = [];
  for (const imp of parsed.module.staticImports) {
    specifiers.push(imp.moduleRequest.value);
  }
  for (const exp of parsed.module.staticExports) {
    for (const entry of exp.entries) {
      if (entry.moduleRequest) specifiers.push(entry.moduleRequest.value);
    }
  }
  for (const dyn of parsed.module.dynamicImports) {
    const raw = content.slice(dyn.moduleRequest.start, dyn.moduleRequest.end).trim();
    if (
      (raw.startsWith('"') && raw.endsWith('"')) ||
      (raw.startsWith("'") && raw.endsWith("'")) ||
      (raw.startsWith("`") && raw.endsWith("`") && !raw.includes("${"))
    ) {
      specifiers.push(raw.slice(1, -1));
    }
  }
  return specifiers;
}

function u64(value: number): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(value));
  return buf;
}

/**
 * Compute per-source SHA-256 digests over each entry file and its transitive
 * local imports using `oxc-parser`, without invoking Rolldown.
 */
export async function hashSourceGraphDetailed(
  projectRoot: string,
  relativePaths: readonly string[],
  options: HashSourceGraphOptions = {},
): Promise<ReadonlyMap<string, SourceGraphHashEntry>> {
  const root = normalizeProjectRoot(projectRoot);
  const fileCache = new Map<string, { bytes: Buffer; imports?: readonly string[] }>();

  const loadFile = (absPath: string): { bytes: Buffer; imports?: readonly string[] } => {
    const cached = fileCache.get(absPath);
    if (cached) return cached;
    const entry = { bytes: readFileSync(absPath) };
    fileCache.set(absPath, entry);
    return entry;
  };

  const results = new Map<string, SourceGraphHashEntry>();
  for (const requested of relativePaths) {
    const resolved = resolveMediaSource(root, requested);
    const visited = new Set<string>();
    const snippets = new Set<string>();
    const snippetInputs = new Set<string>();
    let cacheable = true;
    const queue = [resolved.templatePath];
    while (queue.length > 0) {
      const current = queue.pop()!;
      if (visited.has(current)) continue;
      visited.add(current);
      if (!existsSync(current)) continue;
      const loaded = loadFile(current);
      const imports = loaded.imports ??= collectSpecifiersFromSource(current, loaded.bytes.toString("utf8"));
      for (const spec of imports) {
        const snippet = parseCodeQuery(spec);
        if (snippet) {
          if (!snippet.path.startsWith(".")) continue;
          const path = resolve(dirname(current), snippet.path);
          snippets.add(path);
          const identity = codeImportCacheIdentity(path, snippet);
          if (identity === null) cacheable = false;
          snippetInputs.add(JSON.stringify([relative(root, path).replaceAll("\\", "/"), existsSync(path), identity]));
          continue;
        }
        const target = resolveLocalSpecifier(current, spec);
        if (target && !visited.has(target)) queue.push(target);
      }
    }

    const sortedFiles = [...new Set([...visited, ...snippets])]
      .map((abs) => ({ abs, rel: relative(root, abs).replaceAll("\\", "/") }))
      .sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));

    const hash = createHash("sha256")
      .update(GRAPH_HASH_DOMAIN)
      .update(ENGINE_ABI_STAMP)
      .update("\0")
      .update(options.salt ?? "")
      .update("\0");

    for (const file of sortedFiles) {
      const nameBytes = Buffer.from(file.rel);
      const dataBytes = existsSync(file.abs) ? loadFile(file.abs).bytes : Buffer.alloc(0);
      hash.update(u64(nameBytes.length)).update(nameBytes).update(u64(dataBytes.length)).update(dataBytes);
    }
    const inputs = Buffer.from(JSON.stringify([...snippetInputs].sort()));
    if (snippetInputs.size > 0) hash.update(u64(inputs.length)).update(inputs);

    const graphHash = `sha256:${hash.digest("hex")}`;
    results.set(requested, Object.freeze({
      relativePath: resolved.relativePath,
      graphHash,
      files: Object.freeze(sortedFiles.map((f) => f.rel)),
      ...(cacheable ? {} : { cacheable: false as const }),
    }));
  }

  return results;
}

/**
 * Convenience map `{ [relativePath]: "sha256:..." }` for incremental
 * media-check and rendered-layout caches.
 */
export async function hashSourceGraph(
  projectRoot: string,
  relativePaths: readonly string[],
  options: HashSourceGraphOptions = {},
): Promise<Record<string, string>> {
  const detailed = await hashSourceGraphDetailed(projectRoot, relativePaths, options);
  const out: Record<string, string> = {};
  for (const [key, entry] of detailed) {
    out[key] = entry.graphHash;
  }
  return out;
}

export const DEFAULT_CHECK_CACHE_RELATIVE_PATH = ".superimg/check-cache.json";

export interface CheckDiskCacheFile<TResult = unknown> {
  readonly version: 1;
  readonly entries: Record<string, { readonly graphHash: string; readonly result: TResult }>;
}

export function loadCheckDiskCache<TResult>(cachePath: string): CheckDiskCacheFile<TResult> {
  try {
    if (!existsSync(cachePath)) return { version: 1, entries: {} };
    const parsed = JSON.parse(readFileSync(cachePath, "utf8")) as Partial<CheckDiskCacheFile<TResult>>;
    if (parsed?.version === 1 && parsed.entries && typeof parsed.entries === "object") {
      return { version: 1, entries: { ...parsed.entries } };
    }
  } catch {
    // Corrupt or stale cache is safely ignored.
  }
  return { version: 1, entries: {} };
}

export function saveCheckDiskCache<TResult>(cachePath: string, cache: CheckDiskCacheFile<TResult>): void {
  try {
    mkdirSync(dirname(cachePath), { recursive: true });
    writeFileSync(cachePath, `${JSON.stringify(cache, null, 2)}\n`);
  } catch {
    // Disk cache persistence is best-effort and never breaks a check.
  }
}
