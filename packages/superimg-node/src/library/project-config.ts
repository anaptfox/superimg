//! Compatibility facade over unified `config/index.ts` (`superimg.config.{ts,mts,js,mjs,json}`).

import { resolve } from "node:path";
import {
  defineConfig,
  loadProjectConfig as loadUnifiedProjectConfig,
  resolveConfiguredAssetDirs,
  type SuperImgProjectConfig,
  type SuperImgProjectDefaults,
} from "../config/index.js";

export type SuperimgProjectDefaults = SuperImgProjectDefaults;
export type SuperimgMotionRuleSeverity = "error" | "warning" | "info" | "off";

export interface SuperimgMotionConfig {
  readonly tone?: string;
  readonly rules?: Readonly<Record<string, SuperimgMotionRuleSeverity>>;
}

export type SuperimgProjectConfig = SuperImgProjectConfig;

export interface LoadedProjectConfig {
  readonly path: string;
  readonly config: SuperimgProjectConfig;
}

/** Identity helper providing strict typing for `superimg.config.ts` files. */
export function defineSuperimgConfig(
  config: SuperimgProjectConfig,
): SuperimgProjectConfig {
  return defineConfig(config);
}

/** Resolve normalized asset directories declared in a project config (`publicDir` + `assetsDir`). */
export function resolveProjectAssetDirs(
  projectRoot: string,
  assetsDir: string | readonly string[] | undefined,
  publicDir?: string | readonly string[],
): readonly string[] {
  if (!assetsDir && !publicDir) return [];
  const merged = resolveConfiguredAssetDirs(projectRoot, {
    ...(assetsDir !== undefined ? { assetsDir } : {}),
    ...(publicDir !== undefined ? { publicDir } : {}),
  });
  return merged.map((entry) => resolve(projectRoot, entry));
}

/**
 * Load an optional `superimg.config.{ts,mts,js,mjs,json}` from `projectRoot`.
 * Returns `null` when no config file exists. Cached per path and mtime.
 */
export async function loadProjectConfig(
  projectRoot: string,
): Promise<LoadedProjectConfig | null> {
  const loaded = await loadUnifiedProjectConfig(projectRoot);
  if (!loaded.configPath) return null;
  return Object.freeze({ path: loaded.configPath, config: loaded.config });
}
