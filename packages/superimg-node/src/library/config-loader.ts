//! Load and merge cascading _config.ts files from video path up to project root

import { rolldown } from "rolldown";
import { dirname, join } from "node:path";
import { existsSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { bundlerOnLog } from "@superimg/core/bundler";
import { createSuperimgPlugin } from "@superimg/core/bundler-plugin";
import type { ProjectConfig } from "@superimg/types";
import { mergeBaseConfig } from "./merge-base-config.js";

const LAYOUT_FILENAMES = ["_layout.ts", "_layout.mjs", "_layout.js"] as const;
const CASCADING_CONFIG_FILENAMES = ["_collection.ts", "_config.ts"] as const;

/**
 * Walk up from `videoPath`'s directory to `projectRoot`, returning all ancestor
 * `_layout.{ts,mjs,js}` paths ordered outermost -> innermost (root first, nearest last).
 */
export function discoverAncestorLayouts(
  videoPath: string,
  projectRoot: string,
): string[] {
  const layouts: string[] = [];
  let dir = dirname(videoPath);
  const root = join(projectRoot);

  while (dir && (dir.length >= root.length || dir === root)) {
    for (const filename of LAYOUT_FILENAMES) {
      const candidate = join(dir, filename);
      if (existsSync(candidate)) {
        layouts.push(candidate);
        break;
      }
    }
    if (dir === root) break;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  return layouts.reverse();
}

/**
 * Walks up from the video file's directory to the project root,
 * collecting and merging `_collection.ts` and `_config.ts` files.
 *
 * Merge strategy:
 * - Scalar fields (width, height, fps, duration, destinations, safeArea, audioTargets): nearest wins
 * - Arrays (fonts, inlineCss, stylesheets): concatenate root first, then more specific
 * - outputs: nearest wins (object merge could be complex, keep simple)
 */
export async function loadCascadingConfig(
  videoPath: string,
  projectRoot: string
): Promise<ProjectConfig> {
  const configs: string[] = [];
  let dir = dirname(videoPath);
  const root = join(projectRoot);

  while (dir && (dir.length >= root.length || dir === root)) {
    // Collect `_config.ts` then `_collection.ts` so after reverse(), `_collection.ts`
    // acts as base and `_config.ts` in the same folder overrides it.
    for (let i = CASCADING_CONFIG_FILENAMES.length - 1; i >= 0; i--) {
      const configPath = join(dir, CASCADING_CONFIG_FILENAMES[i]!);
      if (existsSync(configPath)) {
        configs.push(configPath);
      }
    }
    if (dir === root) break;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  if (configs.length === 0) {
    return {};
  }

  // configs: [nearest to video, ..., root] - reverse to get [root, ..., nearest]
  // Merge so root first, then child, so nearest wins for scalars
  configs.reverse();

  const loaded: ProjectConfig[] = [];
  for (const configPath of configs) {
    const config = await loadSingleConfig(configPath);
    if (config && Object.keys(config).length > 0) {
      loaded.push(config);
    }
  }

  return mergeConfigs(loaded);
}

async function loadSingleConfig(configPath: string): Promise<ProjectConfig | null> {
  try {
    const bundle = await rolldown({
      input: configPath,
      plugins: [createSuperimgPlugin()],
      onLog: bundlerOnLog,
    });

    let code: string;
    try {
      const { output } = await bundle.generate({
        format: "es",
      });
      code = output[0]!.code;
    } finally {
      await bundle.close();
    }

    if (!code) return null;

    const tmpDir = mkdtempSync(join(tmpdir(), "superimg-config-"));
    const tmpFile = join(tmpDir, "config.mjs");
    writeFileSync(tmpFile, code);

    try {
      const mod = await import(pathToFileURL(tmpFile).href);
      const raw = mod.default ?? mod;
      if (!raw || typeof raw !== "object") {
        throw new Error(
          `Invalid _config.ts at ${configPath}: expected an object, got ${typeof raw}`
        );
      }
      return raw as ProjectConfig;
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  } catch (err) {
    // Rethrow validation errors so they surface to the user
    if (err instanceof Error && err.message.includes("Invalid _config.ts")) {
      throw err;
    }
    return null;
  }
}

function mergeConfigs(configs: ProjectConfig[]): ProjectConfig {
  return configs.reduce<ProjectConfig>(
    (acc, curr) => mergeBaseConfig<ProjectConfig>(acc, curr),
    {}
  );
}
