//! List command — CLI projections of discovery and source-description receipts.

import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { formatError } from "@superimg/core/errors";
import { loadProjectConfig } from "@foxworth/superimg-node/config";
import { computeMediaRoute, discoverMediaSources, type MediaRouteMeta } from "@foxworth/superimg-node/project";
import type { MediaSourceDescription } from "@foxworth/superimg-interactions";
import { findProjectRoot } from "../utils/find-project-root.js";
import { extractShortName } from "../utils/discover-videos.js";
import type { CliMediaInteractionSession } from "../utils/media-interactions.js";

interface ListedMedia {
  readonly name: string;
  readonly shortName: string;
  readonly routeId: string;
  readonly collection?: string;
  readonly groups: readonly string[];
  readonly slug: string;
  readonly fileVariant?: string;
  readonly relativePath: string;
  readonly entrypoint: string;
  readonly hasLocalConfig: boolean;
  readonly medium: "html" | "svg";
  readonly animated: boolean;
  readonly kind: "video" | "loop" | "image" | "svg" | "interactive";
  readonly temporal?: "once" | "loop";
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly duration: number;
  readonly config: string;
  readonly collectionKind?: { readonly entries: "static" | "provider" };
  readonly variants?: readonly { readonly id: string }[];
  readonly editions?: readonly {
    readonly id: string;
    readonly width: number;
    readonly height: number;
  }[];
  readonly fonts?: readonly string[];
}

export async function listCommand(
  options: { json?: boolean; shallow?: boolean; filter?: string } = {},
): Promise<void> {
  let projectRoot: string;
  let videos: Awaited<ReturnType<typeof describeProjectMedia>>;
  let mediaDir: string | undefined;
  try {
    projectRoot = findProjectRoot();
    const loadedConfig = await loadProjectConfig(projectRoot);
    mediaDir = loadedConfig.config.mediaDir;
    const filterQuery = options.filter?.trim().replaceAll("\\", "/").replace(/\/+$/, "");
    if (options.shallow) {
      // The path-only projection needs the same configured discovery filters,
      // but no source analysis or interaction mount.
      const sources = discoverMediaSources(projectRoot, {
        ...(mediaDir ? { mediaDir } : {}),
        ...(loadedConfig.config.ignore ? { ignore: loadedConfig.config.ignore } : {}),
      });
      const paths = sources
        .filter((source) => !filterQuery || matchesFilter(source.relativePath, filterQuery, mediaDir))
        .map((source) => source.relativePath);
      console.log(options.json ? JSON.stringify(paths, null, 2) : paths.join("\n"));
      return;
    }
    const [{ createCliMediaInteractionSession }, { MEDIA_INTERACTION_IDS }] = await Promise.all([
      import("../utils/media-interactions.js"),
      import("@foxworth/superimg-interactions"),
    ]);
    const session = createCliMediaInteractionSession(projectRoot);
    try {
      const discovery = await session.mount.dispatch({
        interactionId: MEDIA_INTERACTION_IDS.discover,
        input: {},
      }, {});
      const filteredSources = filterQuery
        ? discovery.sources.filter(source => matchesFilter(source.relativePath, filterQuery, mediaDir))
        : discovery.sources;
      videos = await describeProjectMedia(
        projectRoot,
        session.mount,
        filteredSources,
        MEDIA_INTERACTION_IDS.describe,
        mediaDir,
      );
    } finally {
      await session.dispose();
    }
  } catch (err) {
    const formatted = formatError(err);
    if (options.json) {
      console.log(JSON.stringify({ error: formatted.json }));
      process.exit(1);
    }
    console.error(`\n  Error: ${formatted.plain}\n`);
    process.exit(1);
  }

  if (options.json) {
    console.log(JSON.stringify({ schemaVersion: 0, media: videos }, null, 2));
    return;
  }

  if (videos.length === 0) {
    console.log("\n  No templates found.");
    console.log(
      "  Create a *.media.ts file, or copy one from monorepo examples/ (superimg init --example hello-world).\n",
    );
    return;
  }

  console.log("\n  Templates found:\n");

  // Short human label from the two axes (medium × animated).
  const typeLabel = (medium: string, animated: boolean): string =>
    medium === "svg" ? (animated ? "svg·anim" : "svg") : animated ? "video" : "image";

  const rows = videos.map((v) => ({
    collection: v.collection ?? "",
    routeId: v.fileVariant ? `${v.routeId} [${v.fileVariant}]` : v.routeId,
    shortName: v.shortName,
    type: v.collectionKind
      ? `collection·${typeLabel(v.medium, v.animated)}`
      : v.kind === "interactive" ? "interactive" : typeLabel(v.medium, v.animated),
    config: v.config ?? "—",
    path: v.relativePath,
  }));

  const hasCollections = rows.some((r) => r.collection.length > 0);
  const maxName = Math.max(5, ...rows.map((r) => (hasCollections ? r.routeId : r.shortName).length));
  const maxType = Math.max(4, ...rows.map((r) => r.type.length));
  const maxConfig = Math.max(6, ...rows.map((r) => r.config.length));
  const pad = (s: string, n: number) => s.padEnd(n);

  if (!hasCollections) {
    console.log(`  ${pad("Name", maxName)}  ${pad("Type", maxType)}  ${pad("Config", maxConfig)}  Path`);
    console.log(`  ${"-".repeat(maxName)}  ${"-".repeat(maxType)}  ${"-".repeat(maxConfig)}  ${"-".repeat(40)}`);
    for (const row of rows) {
      console.log(`  ${pad(row.shortName, maxName)}  ${pad(row.type, maxType)}  ${pad(row.config, maxConfig)}  ${row.path}`);
    }
  } else {
    const groups = new Map<string, typeof rows>();
    for (const row of rows) {
      const key = row.collection || "(root)";
      const bucket = groups.get(key) ?? [];
      bucket.push(row);
      groups.set(key, bucket);
    }
    for (const [groupName, groupRows] of groups) {
      console.log(`  [${groupName}]`);
      console.log(`  ${pad("Route", maxName)}  ${pad("Type", maxType)}  ${pad("Config", maxConfig)}  Path`);
      console.log(`  ${"-".repeat(maxName)}  ${"-".repeat(maxType)}  ${"-".repeat(maxConfig)}  ${"-".repeat(40)}`);
      for (const row of groupRows) {
        console.log(`  ${pad(row.routeId, maxName)}  ${pad(row.type, maxType)}  ${pad(row.config, maxConfig)}  ${row.path}`);
      }
      console.log("");
    }
  }

  console.log("\n");
}

function matchesFilter(relativePath: string, filterQuery: string, mediaDir?: string): boolean {
  const route = computeMediaRoute(relativePath, mediaDir);
  return (
    route.collection === filterQuery ||
    route.routeId === filterQuery ||
    route.routeId.startsWith(`${filterQuery}/`) ||
    route.slug === filterQuery ||
    relativePath === filterQuery
  );
}

async function describeProjectMedia(
  projectRoot: string,
  mount: CliMediaInteractionSession["mount"],
  sources: readonly {
    sourceId: string;
    relativePath: string;
    sourceKind: "media-module" | "collection";
  }[],
  interactionId: typeof import("@foxworth/superimg-interactions").MEDIA_INTERACTION_IDS.describe,
  mediaDir?: string,
): Promise<ListedMedia[]> {
  return Promise.all(sources.map(async (source) => {
    const route = computeMediaRoute(source.relativePath, mediaDir);
    try {
      const description = await mount.dispatch({
        interactionId,
        input: { source: source.relativePath },
      }, {});
      return projectDescription(projectRoot, description, route);
    } catch {
      return failedDescription(projectRoot, source, route);
    }
  }));
}

function projectDescription(
  projectRoot: string,
  description: MediaSourceDescription,
  route: MediaRouteMeta,
): ListedMedia {
  const entrypoint = join(projectRoot, description.relativePath);
  const directory = dirname(entrypoint);
  const base = {
    name: description.sourceId,
    shortName: extractShortName(description.relativePath),
    routeId: route.routeId,
    ...(route.collection ? { collection: route.collection } : {}),
    groups: route.groups,
    slug: route.slug,
    ...(route.fileVariant ? { fileVariant: route.fileVariant } : {}),
    relativePath: description.relativePath,
    entrypoint,
    hasLocalConfig: existsSync(join(directory, "_config.ts")),
  };
  const kind = description.sourceKind === "interactive"
    ? "interactive" as const
    : description.media === "svg"
      ? "svg" as const
      : !description.animated
        ? "image" as const
        : description.temporal === "loop"
          ? "loop" as const
          : "video" as const;
  return {
    ...base,
    medium: description.medium ?? "html" as const,
    animated: description.animated,
    kind,
    ...((description.temporal === "once" || description.temporal === "loop")
      ? { temporal: description.temporal }
      : {}),
    width: description.canvas.width,
    height: description.canvas.height,
    fps: description.fps,
    duration: description.duration,
    config: description.sourceKind === "interactive"
      ? "interactive"
      : `${description.canvas.width}x${description.canvas.height}${description.animated ? ` ${description.fps}fps` : ""}`,
    ...(description.sourceKind === "collection"
      ? { collectionKind: { entries: description.collectionEntries ?? "provider" } }
      : {}),
    ...(description.variantIds.length
      ? { variants: description.variantIds.map((id) => ({ id })) }
      : {}),
    ...(description.editions.length
      ? { editions: description.editions.map((edition) => ({ ...edition })) }
      : {}),
    ...(description.fonts.length ? { fonts: [...description.fonts] } : {}),
  };
}

function failedDescription(
  projectRoot: string,
  source: {
    sourceId: string;
    relativePath: string;
    sourceKind: "media-module" | "collection";
  },
  route: MediaRouteMeta,
): ListedMedia {
  const entrypoint = join(projectRoot, source.relativePath);
  const directory = dirname(entrypoint);
  return {
    name: source.sourceId,
    shortName: extractShortName(source.relativePath),
    routeId: route.routeId,
    ...(route.collection ? { collection: route.collection } : {}),
    groups: route.groups,
    slug: route.slug,
    ...(route.fileVariant ? { fileVariant: route.fileVariant } : {}),
    relativePath: source.relativePath,
    entrypoint,
    hasLocalConfig: existsSync(join(directory, "_config.ts")),
    medium: "html" as const,
    animated: false,
    kind: "image" as const,
    width: 1920,
    height: 1080,
    fps: 1,
    duration: 1,
    config: "⚠ parse failed",
  };
}
