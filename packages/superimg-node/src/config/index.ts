//! Unified project configuration loader (`superimg.config.{ts,mts,js,mjs,json}`).
//! Connects project-declared Media Libs, Sigil plugins, trusted Rolldown/Vite
//! bundler plugins, data-only packs, file-based routing paths, defaults, and
//! workspace resolution into SuperImg's compile, check, inspect, dev, and export pipelines.

import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { rolldown, type Plugin as RolldownPlugin } from "rolldown";
import type { CraftCritic } from "@superimg/core";
import type { MediaAuthoringFacadeModules } from "@superimg/core/bundler";
import type { ProjectMotionConfig } from "@superimg/types";
import type {
  MediaLibDescriptor,
  Pack,
  RegisterSuperImgPluginOptions,
  SuperImgPluginHost,
} from "../plugins/index.js";

export type SuperImgPluginConfigEntry = Omit<RegisterSuperImgPluginOptions, "engine">;

export interface SuperImgSafeAreaDefaults {
  readonly left?: number;
  readonly top?: number;
  readonly right?: number;
  readonly bottom?: number;
}

export interface SuperImgAudioDefaults {
  /** Target integrated loudness in LUFS (e.g. -16 for mobile/web, -14 for YouTube). */
  readonly targetLufs?: number;
  /** Maximum permitted true peak in dBTP (e.g. -1.5). */
  readonly truePeakMaxDb?: number;
  /** Tolerance around targetLufs in LU before warning (default: 4). */
  readonly toleranceLu?: number;
}

export interface SuperImgProjectDefaults {
  readonly width?: number;
  readonly height?: number;
  readonly size?: Readonly<{ readonly width: number; readonly height: number }>;
  readonly fps?: number;
  /** Default export destinations when `--for` is omitted on the CLI (e.g. `["1080x1920"]`). */
  readonly destinations?: readonly string[];
  /** Default safe area insets inherited by layouts and QA overlays. */
  readonly safeArea?: SuperImgSafeAreaDefaults;
  /** Default audio loudness verification targets. */
  readonly audio?: SuperImgAudioDefaults;
}

export interface SuperImgResolveConfig {
  /**
   * Bare package prefixes always resolved from the consuming project root first
   * so linked workspace packages share one copy (defaults to `["@foxworth/superimg"]`).
   */
  readonly dedupe?: readonly string[];
  /** Resolve `.js` -> `.ts` and extensionless TypeScript imports in linked packages (default: true). */
  readonly tsExtensions?: boolean;
}

export interface SuperImgReviewStripConfig {
  /** Color panel widths in px for `--qa` review strips (default: `[540, 180]`). */
  readonly scales?: readonly number[];
  /** Greyscale panel width in px for value/silhouette inspection, or `false` to omit (default: `180`). */
  readonly greyscale?: number | false;
  /** Draw resolved `safeArea` reticle overlay on QA strip panels (default: true when safeArea is set). */
  readonly safeZoneOverlay?: boolean;
  /** Cold-read opener frame index checked by craft QA (default: 0). */
  readonly coldReadFrame?: number;
}

export interface SuperImgReviewConfig {
  readonly strip?: SuperImgReviewStripConfig;
}

export interface SuperImgProjectConfig {
  /** Authored media root directory relative to projectRoot (e.g. `"src"`, `"films"`, `"media"`). Unset scans from root. */
  readonly mediaDir?: string;
  /** Deliverable output directory relative to projectRoot (default: `"output"`). */
  readonly outDir?: string;
  /** Ephemeral state/cache/inspect/takes/locks directory relative to projectRoot (default: `".superimg"`). */
  readonly stateDir?: string;
  /** Static public asset directory (or directories) relative to projectRoot (alias/companion to `assetsDir`). */
  readonly publicDir?: string | readonly string[];
  /** Shared asset directory (or directories) relative to projectRoot (searched after co-located `assets/`). */
  readonly assetsDir?: string | readonly string[];
  /** Directory names or glob-like patterns excluded from media discovery (e.g. `["room", "** /room/**"]`). */
  readonly ignore?: readonly string[];
  /** First-class Media Lib descriptors (`defineMediaLib(...)`) registering plugins, bundlerPlugins, packs, and critics. */
  readonly libs?: readonly MediaLibDescriptor[];
  /** Sealed Sigil plugin entries OR trusted Rolldown/Vite-compatible bundler plugins. */
  readonly plugins?: readonly (SuperImgPluginConfigEntry | RolldownPlugin)[];
  /** Explicit trusted Rolldown/Vite-compatible bundler plugins spliced ahead of SuperImg's input snapshot plugin. */
  readonly bundlerPlugins?: readonly RolldownPlugin[];
  /** Data-only Sigil packs (inline objects or paths relative to projectRoot). */
  readonly packs?: readonly (Pack | string)[];
  /** Bare facade specifiers mapped to absolute browser-safe authoring modules. */
  readonly authoringFacades?: MediaAuthoringFacadeModules;
  /** Project-wide motion taste tokens and craft rule severity overrides. */
  readonly motion?: ProjectMotionConfig;
  /** Workspace / linked-package resolution policy. */
  readonly resolve?: SuperImgResolveConfig;
  /** Project-wide defaults inherited across CLI commands, layouts, and QA gates. */
  readonly defaults?: SuperImgProjectDefaults;
  /** Visual QA & review strip defaults. */
  readonly review?: SuperImgReviewConfig;
}

export interface LoadedProjectConfig {
  readonly projectRoot: string;
  readonly configPath: string | null;
  readonly config: SuperImgProjectConfig;
}

const CONFIG_CANDIDATES = [
  "superimg.config.ts",
  "superimg.config.mts",
  "superimg.config.js",
  "superimg.config.mjs",
  "superimg.config.json",
] as const;

const VALID_MOTION_RULE_SEVERITIES = new Set<string>([
  "error",
  "warning",
  "info",
  "off",
]);

const configCache = new Map<string, { mtimeMs: number; loaded: LoadedProjectConfig }>();

export function validateProjectMotionConfig(motion: unknown, sourceLabel: string): void {
  if (motion === undefined) return;
  if (!motion || typeof motion !== "object" || Array.isArray(motion)) {
    throw new TypeError(`${sourceLabel}: "motion" must be a plain object`);
  }
  const record = motion as { tone?: unknown; rules?: unknown };
  if (record.tone !== undefined) {
    if (typeof record.tone !== "string" || record.tone.trim().length === 0) {
      throw new TypeError(`${sourceLabel}: "motion.tone" must be a non-empty string`);
    }
  }
  if (record.rules !== undefined) {
    if (!record.rules || typeof record.rules !== "object" || Array.isArray(record.rules)) {
      throw new TypeError(`${sourceLabel}: "motion.rules" must be a plain object`);
    }
    for (const [rule, severity] of Object.entries(record.rules)) {
      if (typeof severity !== "string" || !VALID_MOTION_RULE_SEVERITIES.has(severity)) {
        throw new TypeError(
          `${sourceLabel}: motion.rules["${rule}"] must be "error" | "warning" | "info" | "off"`,
        );
      }
    }
  }
}

/** Type guard distinguishing a trusted Rolldown/Vite plugin from a Sigil plugin config entry. */
export function isRolldownPluginEntry(
  entry: SuperImgPluginConfigEntry | RolldownPlugin,
): entry is RolldownPlugin {
  if (!entry || typeof entry !== "object") return false;
  if ("id" in entry && "version" in entry && ("source" in entry || "entryPath" in entry || "built" in entry)) {
    return false;
  }
  return (
    "resolveId" in entry ||
    "load" in entry ||
    "transform" in entry ||
    "buildStart" in entry ||
    "name" in entry
  );
}

/** Built-in Vite-compatible `?raw` text loader for `.md?raw`, `.txt?raw`, `.svg?raw`, `.toml?raw`, etc. */
export function createRawQueryPlugin(): RolldownPlugin {
  return {
    name: "superimg-raw-query",
    async resolveId(source, importer) {
      if (!source.endsWith("?raw")) return null;
      const clean = source.slice(0, -4);
      const resolved = await this.resolve(clean, importer, { skipSelf: true });
      if (!resolved) return null;
      return `${resolved.id}?raw`;
    },
    async load(id) {
      if (!id.endsWith("?raw")) return null;
      const clean = id.slice(0, -4);
      if (!isAbsolute(clean)) return null;
      this.addWatchFile?.(clean);
      const source = await readFile(clean, "utf8");
      return { code: `export default ${JSON.stringify(source)};`, moduleType: "js" };
    },
  };
}

/** Typed helper for authoring `superimg.config.ts`. */
export function defineConfig(config: SuperImgProjectConfig): SuperImgProjectConfig {
  validateProjectMotionConfig(config.motion, "defineConfig");
  return config;
}

export function findProjectConfigPath(projectRoot: string): string | null {
  const root = resolve(projectRoot);
  for (const name of CONFIG_CANDIDATES) {
    const candidate = join(root, name);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

async function importConfigModule(configPath: string): Promise<SuperImgProjectConfig> {
  if (configPath.endsWith(".json")) {
    return JSON.parse(readFileSync(configPath, "utf8")) as SuperImgProjectConfig;
  }
  if (configPath.endsWith(".ts") || configPath.endsWith(".mts")) {
    const bundle = await rolldown({
      input: configPath,
      platform: "node",
      resolve: {
        extensionAlias: {
          ".js": [".ts", ".tsx", ".js"],
          ".mjs": [".mts", ".mjs"],
        },
      },
      external: (id) => !id.startsWith(".") && !id.startsWith("/") && id !== configPath,
    });
    const output = await bundle.generate({ format: "esm" });
    await bundle.close();
    const code = output.output[0]?.code ?? "";
    const tempFile = join(
      dirname(configPath),
      `.superimg-config-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.mjs`,
    );
    writeFileSync(tempFile, code, "utf8");
    try {
      const mod = (await import(pathToFileURL(tempFile).href)) as {
        default?: unknown;
      };
      const raw = mod.default ?? mod;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        throw new TypeError(`SuperImg config at ${configPath} must export a config object as default`);
      }
      return raw as SuperImgProjectConfig;
    } finally {
      try {
        unlinkSync(tempFile);
      } catch {
        // Ignore cleanup failures if already removed
      }
    }
  }
  const mod = (await import(`${pathToFileURL(configPath).href}?t=${Date.now()}`)) as {
    default?: unknown;
  };
  const raw = mod.default ?? mod;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new TypeError(`SuperImg config at ${configPath} must export a config object as default`);
  }
  return raw as SuperImgProjectConfig;
}

/** Load `superimg.config.*` from `projectRoot` if present, or return an empty config. Cached by path + mtime. */
export async function loadProjectConfig(projectRoot: string): Promise<LoadedProjectConfig> {
  const root = resolve(projectRoot);
  const configPath = findProjectConfigPath(root);
  if (!configPath) {
    return { projectRoot: root, configPath: null, config: {} };
  }
  const mtimeMs = statSync(configPath).mtimeMs;
  const cached = configCache.get(configPath);
  if (cached && cached.mtimeMs === mtimeMs) {
    return cached.loaded;
  }
  const config = await importConfigModule(configPath);
  validateProjectMotionConfig(config.motion, `SuperImg config at ${configPath}`);
  const loaded: LoadedProjectConfig = Object.freeze({ projectRoot: root, configPath, config });
  configCache.set(configPath, { mtimeMs, loaded });
  return loaded;
}

/** Collect all trusted Rolldown/Vite bundler plugins contributed by `libs`, `bundlerPlugins`, and `plugins`. */
export function collectProjectBundlerPlugins(
  config: SuperImgProjectConfig,
  options: { readonly includeRawQuery?: boolean } = {},
): RolldownPlugin[] {
  const result: RolldownPlugin[] = [];
  if (options.includeRawQuery !== false) {
    result.push(createRawQueryPlugin());
  }
  for (const lib of config.libs ?? []) {
    if (typeof lib.toBundlerPlugins === "function") {
      result.push(...lib.toBundlerPlugins());
    } else if (Array.isArray(lib.bundlerPlugins)) {
      result.push(...lib.bundlerPlugins);
    }
  }
  for (const plugin of config.bundlerPlugins ?? []) {
    result.push(plugin);
  }
  for (const entry of config.plugins ?? []) {
    if (isRolldownPluginEntry(entry)) {
      result.push(entry);
    }
  }
  return result;
}

/** Resolve all configured static/shared asset directories (`publicDir` + `assetsDir`). */
export function resolveConfiguredAssetDirs(
  projectRoot: string,
  config: Pick<SuperImgProjectConfig, "publicDir" | "assetsDir"> | undefined,
): readonly string[] {
  if (!config) return [];
  const rawList: string[] = [];
  for (const field of [config.publicDir, config.assetsDir]) {
    if (!field) continue;
    if (typeof field === "string") rawList.push(field);
    else rawList.push(...field);
  }
  const seen = new Set<string>();
  const dirs: string[] = [];
  for (const entry of rawList) {
    if (typeof entry !== "string" || entry.trim().length === 0) continue;
    const abs = resolve(projectRoot, entry);
    if (!seen.has(abs)) {
      seen.add(abs);
      dirs.push(abs);
    }
  }
  return dirs;
}

/**
 * Instantiate data-only packs, sealed Sigil plugins, and trusted bundler plugins
 * from an already-resolved or in-memory `SuperImgProjectConfig` without reading
 * `superimg.config.*` from disk.
 */
export async function prepareProjectExtensionsFromConfig(
  projectRoot: string,
  config: SuperImgProjectConfig,
  configPath: string | null = null,
): Promise<{
  readonly loaded: LoadedProjectConfig;
  readonly pluginHost: SuperImgPluginHost;
  readonly packRegistry: ReturnType<typeof import("@foxworth/sigil/packs").createRegistry>;
  readonly critics: readonly CraftCritic[];
  readonly rolldownPlugins: readonly RolldownPlugin[];
  readonly dispose: () => Promise<void>;
}> {
  const root = resolve(projectRoot);
  validateProjectMotionConfig(config.motion, configPath ? `SuperImg config at ${configPath}` : "In-memory SuperImgProjectConfig");
  const loaded: LoadedProjectConfig = Object.freeze({ projectRoot: root, configPath, config });
  const { createRegistry, createSuperImgPackHost, createSuperImgPluginHost, SUPERIMG_DATA_PACK_KINDS } = await import("../plugins/index.js");
  const packHost = createSuperImgPackHost();
  const resolvedPacks: Pack[] = [];
  const critics: CraftCritic[] = [];

  for (const lib of config.libs ?? []) {
    for (const pack of lib.packs) {
      const check = packHost.check(pack);
      if (!check.ok) {
        const msg = check.problems.map((p) => `${p.path}: ${p.message}`).join("; ");
        throw new Error(`Invalid SuperImg data pack "${pack.id}" from Media Lib "${lib.id}": ${msg}`);
      }
      resolvedPacks.push(pack);
    }
    const critic = lib.toCraftCritic();
    if (critic) critics.push(critic);
  }

  for (const entry of config.packs ?? []) {
    if (typeof entry === "string") {
      const absPack = resolve(root, entry);
      const raw = readFileSync(absPack, "utf8");
      resolvedPacks.push(packHost.read(raw));
    } else {
      const check = packHost.check(entry);
      if (!check.ok) {
        const msg = check.problems.map((p) => `${p.path}: ${p.message}`).join("; ");
        throw new Error(`Invalid SuperImg data pack "${entry.id}": ${msg}`);
      }
      resolvedPacks.push(entry);
    }
  }

  const packRegistry = createRegistry(SUPERIMG_DATA_PACK_KINDS, resolvedPacks);
  const pluginHost = createSuperImgPluginHost({ projectRoot: root });

  try {
    for (const lib of config.libs ?? []) {
      const reg = lib.toPluginRegistration();
      if (reg) await pluginHost.registerPlugin(reg);
    }

    for (const pluginEntry of config.plugins ?? []) {
      if (!isRolldownPluginEntry(pluginEntry)) {
        await pluginHost.registerPlugin(pluginEntry);
      }
    }
  } catch (error) {
    // Release every runner (and its temporary images) registered before the failure.
    await pluginHost.close();
    throw error;
  }

  const bundlerPlugins = collectProjectBundlerPlugins(config, { includeRawQuery: false });
  const sigilPlugins = pluginHost.toRolldownPlugins();

  return {
    loaded,
    pluginHost,
    packRegistry,
    critics,
    rolldownPlugins: [...bundlerPlugins, ...sigilPlugins],
    dispose: () => pluginHost.close(),
  };
}

/**
 * Load `superimg.config.*`, validate all declared data-only packs via Sigil,
 * instantiate sealed plugins in `SuperImgPluginHost`, collect trusted bundler
 * plugins from `libs` + `bundlerPlugins` + `plugins`, and return ready-to-wire
 * Rolldown plugins + plugin host + pack registry.
 */
export async function prepareProjectExtensions(projectRoot: string): Promise<{
  readonly loaded: LoadedProjectConfig;
  readonly pluginHost: SuperImgPluginHost;
  readonly packRegistry: ReturnType<typeof import("@foxworth/sigil/packs").createRegistry>;
  readonly critics: readonly CraftCritic[];
  readonly rolldownPlugins: readonly RolldownPlugin[];
  readonly dispose: () => Promise<void>;
}> {
  const loaded = await loadProjectConfig(projectRoot);
  return prepareProjectExtensionsFromConfig(loaded.projectRoot, loaded.config, loaded.configPath);
}
