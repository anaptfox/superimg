import { createHash } from "node:crypto";
import { readFile, realpath, lstat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { previewDependencies, previewImports, previewResources } from "./preview.js";
import { bundleMediaProgramPair, bundleMediaProgram, prepareMediaProgram } from "@superimg/core/bundler";
import { compileTemplate, normalizeSourceId, validateMediaIR } from "@superimg/core";
import type { MediaIR } from "@superimg/types";
import { normalizeProjectRoot, resolveMediaSource } from "./project.js";
import { evaluatePreparedSourceIR } from "./source-evaluate.js";
import { loadNodeMediaValue } from "./source.js";
import { loadProjectConfig } from "./project-config.js";
import {
  collectProjectBundlerPlugins,
  createRawQueryPlugin,
  isRolldownPluginEntry,
  prepareProjectExtensionsFromConfig,
  type SuperImgProjectConfig,
} from "../config/index.js";
import { discoverAncestorLayouts, loadCascadingConfig } from "./config-loader.js";
import { mergeBaseConfig } from "./merge-base-config.js";
import { computeMediaRoute } from "./project.js";
import type { FolderLayoutContext, ProjectConfig } from "@superimg/types";

export interface PrepareSourceOptions {
  readonly kind: "singular";
  readonly preview?: boolean;
  /** Existing project-relative JavaScript/TypeScript files and their replacement text. */
  readonly overrides?: Readonly<Record<string, string>>;
  /** Optional in-memory project config (skips reading `superimg.config.*` from disk). */
  readonly projectConfig?: SuperImgProjectConfig;
  readonly signal?: AbortSignal;
}
export interface PreparedSource {
  readonly ir: MediaIR;
  /** SHA-256 of exact effective source bytes, keyed by project-relative path. */
  readonly sourceHashes: Readonly<Record<string, string>>;
}

export interface PreparedPreview extends PreparedSource {
  readonly browserBundleCode: string;
  readonly dependencies: ReturnType<typeof previewDependencies>;
  readonly resources: ReturnType<typeof previewResources>;
}

export function prepareSource(projectRoot: string, requested: string, options: PrepareSourceOptions & { preview: true }): Promise<PreparedPreview>;
export function prepareSource(projectRoot: string, requested: string, options: PrepareSourceOptions): Promise<PreparedSource>;
/** Compile a singular source without executing providers or encoding media. */
export async function prepareSource(projectRoot: string, requested: string, options: PrepareSourceOptions): Promise<PreparedSource> {
  if (options.kind !== "singular") throw new TypeError("prepareSource requires kind: singular");
  options.signal?.throwIfAborted();
  const root = normalizeProjectRoot(projectRoot);
  const projectConfig = options.projectConfig !== undefined
    ? { path: null as string | null, config: options.projectConfig }
    : await loadProjectConfig(root);
  const source = resolveMediaSource(root, requested, projectConfig ? { projectConfig: projectConfig.config } : {});
  const overrides: Record<string, string> = {};
  for (const [key, value] of Object.entries(options.overrides ?? {})) {
    if (isAbsolute(key) || key.includes("\\") || key.split("/").some(part => !part || part === "." || part === "..") || !/\.[cm]?[jt]sx?$/.test(key) || typeof value !== "string") throw new TypeError(`Invalid project-relative source override: ${key}`);
    const path = resolve(root, key);
    const stat = await lstat(path);
    const actual = await realpath(path);
    if (stat.isSymbolicLink() || !stat.isFile() || actual !== path || relative(root, actual).startsWith(`..${sep}`)) throw new Error(`Override must name a regular project file: ${key}`);
    overrides[path] = value;
  }
  const hasSigilPlugins = Boolean(
    projectConfig?.config.libs?.some((lib) => lib.hasPlugin) ||
    projectConfig?.config.plugins?.some((entry) => !isRolldownPluginEntry(entry)),
  );
  const preparedExtensions = hasSigilPlugins && projectConfig
    ? await prepareProjectExtensionsFromConfig(root, projectConfig.config, projectConfig.path)
    : undefined;
  try {
    const plugins = preparedExtensions
      ? [createRawQueryPlugin(), ...preparedExtensions.rolldownPlugins]
      : projectConfig
        ? collectProjectBundlerPlugins(projectConfig.config)
        : collectProjectBundlerPlugins({});
    const ancestorLayouts = discoverAncestorLayouts(source.templatePath, root);
    const cascading = await loadCascadingConfig(source.templatePath, root);
    const projDefaults = projectConfig?.config.defaults;
    const projectBaseConfig: ProjectConfig = {
      ...(projDefaults?.width !== undefined ? { width: projDefaults.width } : projDefaults?.size?.width !== undefined ? { width: projDefaults.size.width } : {}),
      ...(projDefaults?.height !== undefined ? { height: projDefaults.height } : projDefaults?.size?.height !== undefined ? { height: projDefaults.size.height } : {}),
      ...(projDefaults?.fps !== undefined ? { fps: projDefaults.fps } : {}),
      ...(projDefaults?.destinations ? { destinations: projDefaults.destinations } : {}),
      ...(projDefaults?.safeArea ? { safeArea: projDefaults.safeArea } : {}),
      ...(projDefaults?.audio ? { audioTargets: projDefaults.audio } : {}),
    };
    const mergedCascading = mergeBaseConfig<ProjectConfig>(projectBaseConfig, cascading);
    const route = computeMediaRoute(source.relativePath, projectConfig?.config.mediaDir);
    const layoutContext: FolderLayoutContext | undefined =
      ancestorLayouts.length > 0 || Object.keys(mergedCascading).length > 0
        ? Object.freeze({ config: mergedCascading, route: Object.freeze({ ...route, relativePath: source.relativePath }), projectRoot: root })
        : undefined;
    const consumed = new Map<string, string>();
    const compilerOptions = {
      projectRoot: root,
      sourceOverrides: overrides,
      onSourceRead: (file: string, text: string) => consumed.set(file, text),
      ...(options.preview ? { plugins: [previewImports(root), ...plugins] } : plugins.length ? { plugins } : {}),
      ...(projectConfig?.config.authoringFacades ? { authoringFacades: projectConfig.config.authoringFacades } : {}),
      ...(projectConfig?.config.resolve ? { resolve: projectConfig.config.resolve } : {}),
      ...(ancestorLayouts.length ? { ancestorLayouts } : {}),
      ...(layoutContext ? { layoutContext } : {}),
    };
    const prepared = await prepareMediaProgram(source.templatePath, compilerOptions);
    if (prepared.descriptor.kind !== "media") throw new Error("prepareSource requires a singular deterministic media source");
    const pair = options.preview ? await bundleMediaProgramPair(source.templatePath, { ...compilerOptions, prepared }) : undefined;
    if (pair && pair.esm.outputs?.some(item => item.type === "chunk" ? !item.isEntry : !item.fileName.endsWith(".map"))) {
      throw new Error("Browser preview requires a self-contained ESM bundle");
    }
    const bundle = pair?.iife ?? await bundleMediaProgram(source.templatePath, { ...compilerOptions, prepared });
    options.signal?.throwIfAborted();
    const files = new Set([source.templatePath, ...(bundle.dependencies ?? []), ...(pair?.esm.dependencies ?? [])]);
    for (const path of Object.keys(overrides)) if (!files.has(path)) throw new Error(`Override is not an input of this source: ${relative(root, path)}`);
    const hashes: Record<string, string> = {};
    for (const path of [...files].sort()) {
      const rel = relative(root, path);
      if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel) || rel.split(sep).includes("node_modules")) continue;
      const bytes = consumed.get(path) ?? overrides[path] ?? await readFile(path);
      hashes[rel.split(sep).join("/")] = createHash("sha256").update(bytes).digest("hex");
    }
    const compiled = compileTemplate(bundle);
    if (compiled.error) throw compiled.error;
    if (!compiled.media || compiled.interactive) throw new Error("prepareSource requires a singular deterministic media source");
    const signal = options.signal === undefined ? {} : { signal: options.signal };
    const loaded = await loadNodeMediaValue(root, source, {
      ...signal,
      ...(options.projectConfig !== undefined ? { projectConfig: options.projectConfig } : {}),
      preparedSource: { source, descriptor: prepared.descriptor, bundle, compiled, sourceText: prepared.sourceText },
    });
    const evaluated = await evaluatePreparedSourceIR({ ...signal, loaded, sourceId: normalizeSourceId(source.sourceId) });
    if (!evaluated.ir) throw new Error(`Source has no canonical IR: ${evaluated.fallbackReason ?? evaluated.mode}`);
    for (const [file, hash] of Object.entries(hashes)) {
      options.signal?.throwIfAborted();
      const path = resolve(root, file);
      if (overrides[path] !== undefined) continue;
      if (createHash("sha256").update(await readFile(path)).digest("hex") !== hash) {
        throw new Error(`Source changed during preparation: ${file}`);
      }
    }
    const result = { ir: validateMediaIR(evaluated.ir), sourceHashes: Object.freeze(hashes) };
    if (!pair) return Object.freeze(result);
    if (loaded.value.kind !== "media") throw new Error("Preview requires deterministic media");
    const dependencies = previewDependencies(root, consumed);
    await dependencies.verify();
    options.signal?.throwIfAborted();
    // No adjacent map is served when this string is installed as a blob URL.
    const browserBundleCode = pair.esm.code.replace(/\n\/\/# sourceMappingURL=[^\n]+\.map\s*$/, "\n");
    return Object.freeze({ ...result, browserBundleCode, dependencies, resources: previewResources(loaded.value) });
  } finally {
    await preparedExtensions?.dispose();
  }
}
