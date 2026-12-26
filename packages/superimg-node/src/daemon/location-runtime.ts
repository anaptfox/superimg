//! Multi-project warm location manager & symlink-safe file watcher for `superimgd`.
//! Compiles each media entry once per edit (no triple Rolldown builds, zero
//! directory copying) and publishes delta-deduped observations to Boundary's bus.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { JsonValue } from "@foxworth/boundary/program";
import type { ObservationBus } from "@foxworth/boundary/harness";
import { createFieldDeltaTracker } from "@foxworth/boundary/harness";
import { compileTemplate, extractOutlineParts } from "@superimg/core";
import { bundleTemplateWithMap, type MediaAuthoringFacadeModules } from "@superimg/core/bundler";
import type { AnyTemplateModule, OutlinePart } from "@superimg/types";
import { prepareProjectExtensions } from "../config/index.js";

export interface CachedMediaCompilation {
  readonly entryPath: string;
  readonly sourceHash: string;
  readonly compiledAt: string;
  readonly code: string;
  readonly module: AnyTemplateModule;
  readonly outline: readonly OutlinePart[];
  readonly revision: number;
  readonly dependencies: readonly string[];
  readonly dependencyDirectories: readonly string[];
  readonly dependencyHashes: ReadonlyMap<string, string>;
}

export interface ProjectLocationRuntime {
  readonly projectRoot: string;
  readonly extensions: Awaited<ReturnType<typeof prepareProjectExtensions>>;
  readonly compiled: Map<string, CachedMediaCompilation>;
  readonly watchedFiles: Set<string>;
  compileEntry(entryPath: string): Promise<CachedMediaCompilation>;
  invalidate(filePath?: string): void;
  close(): Promise<void>;
}

interface ChokidarWatcherLike {
  on(event: string, listener: (path: string) => void): ChokidarWatcherLike;
  close(): Promise<void>;
}

function canonicalDir(dir: string): string {
  const abs = resolve(dir);
  try {
    return realpathSync(abs);
  } catch {
    return abs;
  }
}

function dependenciesAreFresh(hashes: ReadonlyMap<string, string>): boolean {
  for (const [file, expected] of hashes) {
    try {
      const actual = createHash("sha256").update(readFileSync(file)).digest("hex");
      if (actual !== expected) return false;
    } catch {
      return false;
    }
  }
  return true;
}

function resolveFallbackAuthoringFacades(projectRoot: string): MediaAuthoringFacadeModules | undefined {
  if (existsSync(join(projectRoot, "node_modules", "@foxworth", "superimg"))) {
    return undefined;
  }
  const req = createRequire(import.meta.url);
  const candidates = [
    () => req.resolve("@foxworth/superimg"),
    () => resolve(dirname(req.resolve("@superimg/types/package.json")), "..", "superimg", "dist", "index.js"),
  ];
  for (const probe of candidates) {
    try {
      const target = probe();
      if (target && existsSync(target)) {
        return { "@foxworth/superimg": target, superimg: target };
      }
    } catch {
      // Try next candidate.
    }
  }
  return undefined;
}

export function createLocationManager(options: {
  readonly observations: ObservationBus;
  readonly watch?: boolean;
}) {
  const locations = new Map<string, Promise<ProjectLocationRuntime>>();
  const enableWatch = options.watch ?? true;

  async function openLocation(rawProjectRoot: string): Promise<ProjectLocationRuntime> {
    const projectRoot = canonicalDir(rawProjectRoot);
    const extensions = await prepareProjectExtensions(projectRoot);
    const compiled = new Map<string, CachedMediaCompilation>();
    const watchedFiles = new Set<string>();
    const statusDelta = createFieldDeltaTracker();
    let revision = 0;
    let fullInvalidationRevision = 0;
    const pendingInvalidations = new Set<Set<string>>();
    let watcher: ChokidarWatcherLike | null = null;

    const invalidate = (filePath?: string) => {
      if (!filePath) {
        fullInvalidationRevision += 1;
        compiled.clear();
        return;
      }
      const abs = resolve(projectRoot, filePath);
      for (const changes of pendingInvalidations) changes.add(abs);
      for (const [entry, cached] of compiled) {
        if (entry === abs || cached.dependencies.includes(abs)) {
          compiled.delete(entry);
        }
      }
    };

    if (enableWatch && existsSync(projectRoot)) {
      try {
        const chokidarMod = await import("chokidar").catch(() => null);
        if (chokidarMod && typeof chokidarMod.watch === "function") {
          watcher = chokidarMod.watch(projectRoot, {
            ignoreInitial: true,
            followSymlinks: false,
            ignored: [
              "**/node_modules/**",
              "**/.git/**",
              "**/.superimg/**",
              "**/dist/**",
              "**/dist-release/**",
              "**/out/**",
            ],
          }) as unknown as ChokidarWatcherLike;
          const handleChange = (changedPath: string) => {
            const rel = relative(projectRoot, changedPath).split(sep).join("/");
            watchedFiles.add(rel);
            invalidate(changedPath);
            revision += 1;
            const delta = statusDelta.diff({ lastChanged: rel, revision });
            if (delta) {
              options.observations.publish(
                "media.fs.changed",
                JSON.parse(JSON.stringify(delta)) as JsonValue,
                { location: projectRoot },
              );
            }
          };
          watcher.on("change", handleChange).on("add", handleChange).on("unlink", handleChange);
        }
      } catch {
        // Watching is best-effort; daemon remains functional without chokidar.
      }
    }

    async function compileEntry(rawEntry: string): Promise<CachedMediaCompilation> {
      const entryPath = resolve(projectRoot, rawEntry);
      for (let attempt = 0; attempt < 3; attempt += 1) {
        if (!existsSync(entryPath)) throw new Error(`Media entry not found: ${entryPath}`);
        const existing = compiled.get(entryPath);
        if (existing && dependenciesAreFresh(existing.dependencyHashes)) return existing;
        if (existing) compiled.delete(entryPath);

        const compileEpoch = fullInvalidationRevision;
        const sourceSnapshots = new Map<string, string>();
        const dependencyDirectories = new Set<string>();
        const authoringFacades = resolveFallbackAuthoringFacades(projectRoot);
        const changes = new Set<string>();
        pendingInvalidations.add(changes);
        const bundled = await bundleTemplateWithMap(entryPath, {
          projectRoot,
          ...(authoringFacades ? { authoringFacades } : {}),
          ...(extensions.rolldownPlugins.length > 0 ? { plugins: extensions.rolldownPlugins as never } : {}),
          onSourceRead(file, source) {
            sourceSnapshots.set(resolve(file), createHash("sha256").update(source).digest("hex"));
          },
          onDependencies(inputs) {
            for (const directory of inputs.directories) dependencyDirectories.add(resolve(directory));
          },
        }).finally(() => pendingInvalidations.delete(changes));
        const dependencies = [...new Set([entryPath, ...(bundled.dependencies ?? []).map((file) => resolve(file))])];
        const affectedDuringCompile = [...changes].some((changed) => {
          return dependencies.includes(changed) || [...dependencyDirectories].some((directory) => {
            const rel = relative(directory, changed);
            return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`));
          });
        });
        const dependencyHashes = new Map<string, string>();
        let inputsCurrent = compileEpoch === fullInvalidationRevision && !affectedDuringCompile;
        for (const file of dependencies) {
          try {
            const consumedHash = sourceSnapshots.get(file);
            const currentHash = createHash("sha256").update(readFileSync(file)).digest("hex");
            if (consumedHash !== undefined && consumedHash !== currentHash) inputsCurrent = false;
            dependencyHashes.set(file, currentHash);
          } catch {
            inputsCurrent = false;
          }
        }
        if (!inputsCurrent) continue;

        // A concurrent newer compile may already have published the current
        // dependency snapshot while this one was bundling.
        const concurrent = compiled.get(entryPath);
        if (concurrent && dependenciesAreFresh(concurrent.dependencyHashes)) return concurrent;

        const sourceHash = dependencyHashes.get(entryPath)!;
        const evaluated = compileTemplate(bundled.code);
        if (evaluated.error || !evaluated.media) {
          throw evaluated.error ?? new Error(`Media entry "${rawEntry}" did not export a default SuperImg media definition.`);
        }
        const mod = evaluated.media;
        const outline = extractOutlineParts(mod);
        revision += 1;
        const result: CachedMediaCompilation = {
          entryPath, sourceHash, compiledAt: new Date().toISOString(), code: bundled.code,
          module: mod, outline, revision, dependencies: Object.freeze(dependencies),
          dependencyDirectories: Object.freeze([...dependencyDirectories]),
          dependencyHashes,
        };
        compiled.set(entryPath, result);
        options.observations.publish(
          "media.compile.updated",
          { entry: relative(projectRoot, entryPath).split(sep).join("/"), sourceHash, revision, partCount: outline.length },
          { location: projectRoot },
        );
        return result;
      }
      throw new Error(`Media inputs changed repeatedly while compiling "${rawEntry}"; retry the request.`);
    }

    return {
      projectRoot,
      extensions,
      compiled,
      watchedFiles,
      compileEntry,
      invalidate,
      async close() {
        if (watcher) {
          await watcher.close().catch(() => undefined);
          watcher = null;
        }
        await extensions.dispose();
        compiled.clear();
      },
    };
  }

  function getOrOpen(projectRoot: string): Promise<ProjectLocationRuntime> {
    const key = canonicalDir(projectRoot);
    let existing = locations.get(key);
    if (!existing) {
      existing = openLocation(key).catch((error) => {
        locations.delete(key);
        throw error;
      });
      locations.set(key, existing);
    }
    return existing;
  }

  function listLocations(): readonly string[] {
    return [...locations.keys()];
  }

  async function closeAll(): Promise<void> {
    const opened = await Promise.all([...locations.values()].map((p) => p.catch(() => null)));
    locations.clear();
    await Promise.all(opened.filter((loc): loc is ProjectLocationRuntime => loc !== null).map((loc) => loc.close()));
  }

  return {
    getOrOpen,
    listLocations,
    closeAll,
  };
}

export type LocationManager = ReturnType<typeof createLocationManager>;
