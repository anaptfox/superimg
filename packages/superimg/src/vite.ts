//! Vite SSR integration. The caller supplies its own Vite build function;
//! SuperImg does not load or own the application's compiler.
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { codeModuleSource, parseCodeQuery, pretokenizeCodeFile } from "@superimg/core/bundler";

const SUPERIMG_PKG_PREFIX = "@foxworth/superimg";

function resolveExportTarget(entry: unknown, ssr: boolean): string | null {
  if (typeof entry === "string") return entry;
  if (!entry || typeof entry !== "object") return null;
  const record = entry as Record<string, unknown>;
  const order = ssr
    ? ["node", "import", "default", "browser"]
    : ["browser", "import", "default", "node"];
  for (const key of order) {
    const value = resolveExportTarget(record[key], ssr);
    if (value) return value;
  }
  return null;
}

/**
 * Vite plugin that resolves `@foxworth/superimg` and all `@foxworth/superimg/*`
 * subpaths directly from the installed package's `exports` map without requiring
 * hosts to hand-parse `package.json`.
 */
export function superimgSubpathVite(
  options: Readonly<{ packageDir?: string; enforce?: "pre" | "post" | false }> = {},
) {
  let packageRoot: string | null = options.packageDir ? resolve(options.packageDir) : null;
  let exportsMap: Record<string, unknown> | null = null;

  function ensureLoaded(): { root: string; exports: Record<string, unknown> } | null {
    if (packageRoot && exportsMap) return { root: packageRoot, exports: exportsMap };
    try {
      const req = createRequire(import.meta.url);
      const pkgJsonPath = packageRoot
        ? join(packageRoot, "package.json")
        : req.resolve("@foxworth/superimg/package.json");
      const root = dirname(pkgJsonPath);
      const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8")) as { exports?: Record<string, unknown> };
      packageRoot = root;
      exportsMap = pkg.exports ?? {};
      return { root, exports: exportsMap };
    } catch {
      return null;
    }
  }

  return {
    name: "superimg-subpath-resolver",
    ...(options.enforce === false ? {} : { enforce: (options.enforce ?? "pre") as "pre" | "post" }),
    resolveId(id: string, _importer?: string, opts?: { ssr?: boolean }) {
      if (id !== SUPERIMG_PKG_PREFIX && !id.startsWith(`${SUPERIMG_PKG_PREFIX}/`)) return null;
      const loaded = ensureLoaded();
      if (!loaded) return null;
      const subpath = id === SUPERIMG_PKG_PREFIX ? "." : `./${id.slice(SUPERIMG_PKG_PREFIX.length + 1)}`;
      const entry = loaded.exports[subpath];
      if (!entry) return null;
      const target = resolveExportTarget(entry, opts?.ssr === true);
      if (!target) return null;
      const resolved = resolve(loaded.root, target);
      return existsSync(resolved) ? resolved : null;
    },
  };
}

/** Convenience Vite plugin array combining subpath resolution and `?superimg-code` pre-tokenization. */
export function superimgVite(options: Readonly<{ packageDir?: string }> = {}) {
  return [superimgSubpathVite(options), superimgCodeVite()];
}

const BROWSER_SAFE_SUPERIMG_SUBPATHS: readonly string[] = [
  "@foxworth/superimg",
  "@foxworth/superimg/stdlib",
  "@foxworth/superimg/compose",
  "@foxworth/superimg/scene",
  "@foxworth/superimg/charts",
  "@foxworth/superimg/code",
  "@foxworth/superimg/arrange",
  "@foxworth/superimg/transcript",
  "@foxworth/superimg/destinations",
  "@foxworth/superimg/review",
  "@foxworth/superimg/ir",
  "@foxworth/superimg/protocol",
  "@foxworth/superimg/player",
  "@foxworth/superimg/interactive",
  "@foxworth/superimg/inspection",
  "@foxworth/superimg/browser-export",
];

function isReactInstalled(): boolean {
  try {
    const req = createRequire(import.meta.url);
    req.resolve("react/package.json");
    return true;
  } catch {
    return false;
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Load `*.svg?superimg-svg` files as raw `Uint8Array` bytes for `svgDocument(bytes)`. */
export function superimgSvgVite() {
  const prefix = "\0superimg-vite-svg:";
  const suffix = "?superimg-svg";
  return {
    name: "superimg-svg-source",
    enforce: "pre" as const,
    resolveId(id: string, importer?: string) {
      if (!id.endsWith(suffix)) return null;
      if (!importer || !id.startsWith(".")) {
        throw new TypeError("SVG artwork imports must use a relative file path");
      }
      const filePath = resolve(dirname(importer), id.slice(0, -suffix.length));
      return prefix + filePath;
    },
    load(this: { addWatchFile(path: string): void }, id: string) {
      if (!id.startsWith(prefix)) return null;
      const filePath = id.slice(prefix.length);
      this.addWatchFile(filePath);
      const bytes = readFileSync(filePath);
      const b64 = Buffer.from(bytes).toString("base64");
      return `const raw = atob(${JSON.stringify(b64)});\nconst out = new Uint8Array(raw.length);\nfor (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);\nexport default out;\n`;
    },
  };
}

export interface SuperImgHostViteOptions {
  /** Explicit path to the `@foxworth/superimg` package directory (optional; auto-resolved by default). */
  readonly packageDir?: string;
  /** Additional filesystem roots to allow in Vite's dev server (`server.fs.allow`). */
  readonly fsAllow?: readonly string[];
  /** Include `@foxworth/superimg/react` in `optimizeDeps` & aliases (defaults to auto-detecting whether `react` is installed). */
  readonly react?: boolean;
  /** Explicit browser-safe `@foxworth/superimg/*` subpaths to optimize and alias (overrides default list). */
  readonly includeSubpaths?: readonly string[];
  /** Optional Vite `build` function to enable `?superimg-surface` SSR compilation. */
  readonly nativeSurface?: Readonly<{
    build: (...args: never[]) => Promise<unknown>;
    world?: Readonly<{ resolve?: object; plugins?: readonly unknown[] }>;
  }>;
}

/**
 * Turnkey Vite plugin bundle for downstream browser / Electron / studio hosts.
 * Auto-configures `@foxworth/superimg/*` subpath aliases (for zero-`node_modules`
 * roots), `optimizeDeps.include`, `server.fs.allow`, `?superimg-code`,
 * `?superimg-svg`, and optional `?superimg-surface`.
 */
export function superimgHostVite(options: SuperImgHostViteOptions = {}) {
  let resolvedPackageRoot: string | null = options.packageDir ? resolve(options.packageDir) : null;
  if (!resolvedPackageRoot) {
    try {
      const req = createRequire(import.meta.url);
      resolvedPackageRoot = dirname(req.resolve("@foxworth/superimg/package.json"));
    } catch {
      resolvedPackageRoot = null;
    }
  }

  const subpathPlugin = superimgSubpathVite({
    ...(options.packageDir ? { packageDir: options.packageDir } : {}),
    // Omit `enforce: "pre"` in host mode so Vite's `optimizeDeps` and `resolve.alias`
    // run first (especially in zero-`node_modules` temp shell roots), leaving this
    // plugin as a fallback for any remaining `@foxworth/superimg/*` subpath.
    enforce: false,
  });

  const includeReact = options.react ?? isReactInstalled();
  const baseSubpaths = options.includeSubpaths
    ? [...options.includeSubpaths]
    : [
        ...BROWSER_SAFE_SUPERIMG_SUBPATHS,
        ...(includeReact ? ["@foxworth/superimg/react"] : []),
      ];

  const configPlugin = {
    name: "superimg-host-config",
    enforce: "pre" as const,
    config() {
      const fsAllow: string[] = [];
      if (resolvedPackageRoot) fsAllow.push(resolvedPackageRoot);
      if (options.fsAllow) {
        for (const entry of options.fsAllow) fsAllow.push(resolve(entry));
      }
      const alias: Array<{ find: RegExp; replacement: string }> = [];
      const include: string[] = [];
      for (const spec of baseSubpaths) {
        const target = subpathPlugin.resolveId(spec);
        if (target) {
          alias.push({ find: new RegExp(`^${escapeRegExp(spec)}$`), replacement: target });
          include.push(spec);
        }
      }
      return {
        ...(alias.length > 0 ? { resolve: { alias } } : {}),
        optimizeDeps: {
          include: include.length > 0 ? include : baseSubpaths,
          exclude: ["@foxworth/superimg/vite", "@foxworth/superimg-node", "@foxworth/superimg-interactions"],
        },
        ...(fsAllow.length > 0 ? { server: { fs: { allow: fsAllow } } } : {}),
      };
    },
  };

  const plugins: unknown[] = [
    configPlugin,
    subpathPlugin,
    superimgCodeVite(),
    superimgSvgVite(),
  ];
  if (options.nativeSurface) {
    plugins.push(nativeSurfaceVite(options.nativeSurface));
  }
  return plugins;
}
/** Pre-tokenize snippets in Vite for browser and SSR consumers. */
export function superimgCodeVite() {
  let root = process.cwd();
  const sources = new Map<string, NonNullable<ReturnType<typeof parseCodeQuery>>>();
  return {
    name: "superimg-code-source",
    enforce: "pre" as const,
    configResolved(config: { root: string }) {
      root = config.root;
    },
    resolveId(id: string, importer?: string) {
      if (sources.has(id)) return id;
      const query = parseCodeQuery(id);
      if (!query) return null;
      if (!importer || !query.path.startsWith(".")) throw new TypeError("Code imports must use a relative file path");
      const path = resolve(dirname(importer), query.path);
      const key = Buffer.from(JSON.stringify([path, id.slice(query.path.length)])).toString("base64url");
      const virtual = `\0superimg-vite-code:${key}.js`;
      sources.set(virtual, { ...query, path });
      return virtual;
    },
    async load(this: { addWatchFile(path: string): void }, id: string) {
      const query = sources.get(id);
      if (!query) return null;
      this.addWatchFile(query.path);
      return codeModuleSource(await pretokenizeCodeFile(query.path, {
        ...query,
        cacheDir: join(root, ".superimg", "cache", "code"),
      }));
    },
  };
}

interface EmittedChunk {
  readonly type: "chunk";
  readonly fileName: string;
  readonly code: string;
  readonly isEntry: boolean;
  readonly moduleIds: readonly string[];
  readonly imports?: readonly string[];
  readonly dynamicImports?: readonly string[];
}
interface EmittedAsset {
  readonly type: "asset";
  readonly fileName: string;
  readonly source: string | Uint8Array;
}

/** Compile trusted surface imports with the host's Vite, for Node SSR only. */
export function nativeSurfaceVite(options: Readonly<{
  build: (...args: never[]) => Promise<unknown>;
  world?: Readonly<{ resolve?: object; plugins?: readonly unknown[] }>;
}>) {
  const build = options.build as unknown as (config: object) => Promise<unknown>;
  const prefix = "\0superimg-vite-surface:";
  const suffix = "?superimg-surface";
  const imports = new Map<string, { entry: string; importers: Set<string>; dependencies: Set<string>; failed: boolean; generation: number; pending: number }>();
  type ViteHost = {
    watcher: { add(path: string): unknown; on(event: "add" | "change" | "unlink", callback: (path: string) => void): unknown };
    moduleGraph: { getModuleById(id: string): unknown; invalidateModule: (...args: never[]) => unknown };
  };
  let host: ViteHost | undefined;
  return {
    name: "superimg-native-surface",
    enforce: "pre" as const,
    configureServer(server: ViteHost) {
      host = server;
      const changed = (path: string) => {
        for (const [id, item] of imports) {
          if (!item.failed && item.pending === 0) continue;
          const within = relative(dirname(item.entry), path);
          if ((within === ".." || within.startsWith(`..${sep}`) || isAbsolute(within)) && !item.dependencies.has(path)) continue;
          item.generation++;
          for (const affected of [id, ...item.importers]) {
            const module = server.moduleGraph.getModuleById(affected);
            if (module) (server.moduleGraph.invalidateModule as (value: unknown) => unknown)(module);
          }
        }
      };
      server.watcher.on("add", changed);
      server.watcher.on("change", changed);
      server.watcher.on("unlink", changed);
    },
    resolveId(id: string, importer?: string) {
      if (!id.endsWith(suffix)) return null;
      if (!importer || !id.startsWith(".")) throw new TypeError("Native surface imports must use a relative file path");
      const entry = resolve(dirname(importer), id.slice(0, -suffix.length));
      const virtual = prefix + entry;
      let item = imports.get(virtual);
      if (!item) { item = { entry, importers: new Set(), dependencies: new Set(), failed: false, generation: 0, pending: 0 }; imports.set(virtual, item); }
      item.importers.add(importer);
      return virtual;
    },
    async load(this: { addWatchFile(path: string): void }, id: string, context?: { ssr?: boolean }) {
      if (!id.startsWith(prefix)) return null;
      if (!context?.ssr) throw new TypeError("Native surface Vite imports require a Node SSR host");
      const entry = id.slice(prefix.length);
      this.addWatchFile(entry);
      host?.watcher.add(dirname(entry));
      const item = imports.get(id);
      const watchInput = (id: string) => {
        const path = id.split("?", 1)[0]!;
        if (!isAbsolute(path)) return;
        item?.dependencies.add(path);
        this.addWatchFile(path);
        if (!existsSync(path)) host?.watcher.add(dirname(path));
      };
      let result: unknown;
      let stable = false;
      for (let attempt = 0; attempt < 3; attempt++) {
        const generation = item?.generation;
        if (item) item.pending++;
        try {
          const observeInputs = { name: "superimg-observe-world-inputs", enforce: "pre", load(sourceId: string) { watchInput(sourceId); return null; } };
          result = await build({ configFile: false, logLevel: "silent", ...(options.world?.resolve === undefined ? {} : { resolve: options.world.resolve }), plugins: [observeInputs, ...(options.world?.plugins ?? [])], build: { write: false, sourcemap: true, minify: false, lib: { entry, formats: ["es"], fileName: () => "world.js" } } });
        } catch (error) {
          if (item && item.generation !== generation) continue;
          if (item) item.failed = true;
          throw error;
        } finally {
          if (item) item.pending--;
        }
        if (!item || item.generation === generation) { stable = true; break; }
      }
      if (!stable) { if (item) item.failed = true; throw new Error("Native surface kept changing during compilation; retry the current Vite module"); }
      if (item) item.failed = false;
      const results = Array.isArray(result) ? result : [result];
      const files: Record<string, string | Uint8Array> = {};
      let surfaceEntry: string | undefined;
      for (const group of results) {
        if (!group || typeof group !== "object" || !Array.isArray((group as { output?: unknown }).output)) throw new TypeError("Vite did not return emitted surface files");
        for (const file of (group as { output: (EmittedChunk | EmittedAsset)[] }).output) {
          if (Object.hasOwn(files, file.fileName)) throw new TypeError(`Duplicate native surface output: ${file.fileName}`);
          if (file.type === "chunk") {
            files[file.fileName] = file.code;
            for (const dependency of file.moduleIds) {
              const path = dependency.split("?", 1)[0]!;
              if (isAbsolute(path)) watchInput(path);
            }
            if (file.isEntry) {
              if (surfaceEntry) throw new TypeError("Vite emitted multiple native surface entries");
              surfaceEntry = file.fileName;
            }
          } else if (file.type === "asset") files[file.fileName] = file.source;
          else throw new TypeError("Unknown native surface output");
        }
      }
      if (!surfaceEntry) throw new TypeError("Vite did not emit a native surface entry");
      for (const group of results) {
        for (const file of (group as { output: (EmittedChunk | EmittedAsset)[] }).output) {
          if (file.type !== "chunk") continue;
          for (const dependency of [...(file.imports ?? []), ...(file.dynamicImports ?? [])]) {
            if (!Object.hasOwn(files, dependency)) throw new TypeError(`Unresolved native surface import: ${dependency}`);
          }
        }
      }
      const serializedFiles = Object.entries(files).map(([name, value]) => `${JSON.stringify(name)}: ${typeof value === "string" ? JSON.stringify(value) : `new Uint8Array(Buffer.from(${JSON.stringify(Buffer.from(value).toString("base64"))}, "base64"))`}`).join(",\n");
      return `import { prepareNativeSurface } from "@foxworth/superimg/runtime";\nconst prepared = await prepareNativeSurface({ entry: ${JSON.stringify(surfaceEntry)}, files: {${serializedFiles}} });\nexport default { ...prepared.module, outputs: prepared.nativeModuleSets[0].outputs };`;
    },
  };
}
