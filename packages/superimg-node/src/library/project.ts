import {
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  readdirSync,
  statSync,
} from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

const EXCLUDED_DIRECTORIES = new Set([
  "node_modules", ".next", ".nitro", ".output", ".vinxi", ".astro",
  ".vercel", "dist", "out", "output", ".git", "build", "coverage", ".turbo",
  ".claude", ".superimg", ".superimg-drafts", ".private",
  // Author scratch. Discovery ignores it, and export does not record a take.
  "scratch",
]);

export type MediaRouteMeta = Readonly<{
  /** Public route ID with `(group)` folders stripped and bundle slugs deduped, e.g. `shorts/one-pinch`. */
  readonly routeId: string;
  /** Top-level collection directory name (first non-group segment), e.g. `episodes`, `shorts`, `promos`. */
  readonly collection?: string;
  /** Route-group folder names (stripped from `routeId`), e.g. `["season-1"]`. */
  readonly groups: readonly string[];
  /** Leaf slug without `.media.ts` (folder name for `foo/index.media.ts` or `foo/foo.media.ts`). */
  readonly slug: string;
  /** Optional dot-suffix variant for sibling entries like `index.es.media.ts` -> `"es"`. */
  readonly fileVariant?: string;
  /** Containing directory relative to projectRoot (POSIX slashes). */
  readonly dir: string;
}>;

export type DiscoverMediaConfigLike = Readonly<{
  readonly mediaDir?: string;
  readonly ignore?: readonly string[];
  readonly stateDir?: string;
  readonly outDir?: string;
}>;

export type DiscoverMediaOptions = Readonly<{
  /** Optional authored media root relative to projectRoot (e.g. `"src"`, `"films"`, `"media"`). */
  readonly mediaDir?: string;
  /** Additional directory names or glob-like patterns to ignore (e.g. `["room", "** /room/**"]`). */
  readonly ignore?: readonly string[];
  /** Ephemeral state directory name to exclude from discovery (default: `".superimg"`). */
  readonly stateDir?: string;
  /** Deliverable output directory name to exclude from discovery (default: `"output"`). */
  readonly outDir?: string;
  /** In-memory project config supplying `mediaDir`, `ignore`, `stateDir`, and `outDir` without a disk file. */
  readonly projectConfig?: DiscoverMediaConfigLike;
}>;

export type DiscoveredMediaSource = Readonly<{
  name: string;
  shortName: string;
  entrypoint: string;
  relativePath: string;
  /** Structured file-based routing metadata (collection, route groups, slug, variant). */
  route: MediaRouteMeta;
}>;

export type ResolvedMediaSource = Readonly<{
  templatePath: string;
  relativePath: string;
  sourceId: string;
  route: MediaRouteMeta;
}>;

export function isMediaSourceFile(filename: string): boolean {
  if (filename.startsWith("_")) return false;
  return filename.endsWith(".media.ts") || filename.endsWith(".media.js");
}

export function normalizeProjectRoot(projectRoot: string): string {
  const root = realpathSync(resolve(projectRoot));
  if (!statSync(root).isDirectory()) {
    throw new Error(`Media project root must be a directory: ${projectRoot}`);
  }
  return root;
}

const ROUTE_GROUP_RE = /^\(([^()]+)\)$/;

function globToRegex(pattern: string): RegExp {
  const normalized = pattern.replaceAll("\\", "/").replace(/^\/+/, "").replace(/\/+$/, "");
  const escaped = normalized
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*\//g, "\0DSLASH\0")
    .replace(/\/\*\*/g, "\0SLASHD\0")
    .replace(/\*\*/g, "\0DSTAR\0")
    .replace(/\*/g, "[^/]*")
    .replaceAll("\0DSLASH\0", "(?:.*/)?")
    .replaceAll("\0SLASHD\0", "(?:/.*)?")
    .replaceAll("\0DSTAR\0", ".*");
  return new RegExp(`^${escaped}$`);
}

function createIgnoreMatcher(patterns: readonly string[] | undefined): (relPosix: string, entryName: string) => boolean {
  if (!patterns || patterns.length === 0) return () => false;
  const exactNames = new Set<string>();
  const regexes: RegExp[] = [];
  for (const raw of patterns) {
    const trimmed = raw.trim().replaceAll("\\", "/");
    if (!trimmed) continue;
    if (!trimmed.includes("/") && !trimmed.includes("*")) {
      exactNames.add(trimmed);
    } else {
      regexes.push(globToRegex(trimmed));
      // Allow `"**/room/**"` to also match the directory path `"films/x/room"` before descending.
      if (trimmed.endsWith("/**")) {
        regexes.push(globToRegex(trimmed.slice(0, -3)));
      }
    }
  }
  return (relPosix: string, entryName: string): boolean => {
    if (exactNames.has(entryName)) return true;
    return regexes.some((re) => re.test(relPosix));
  };
}

/**
 * Compute file-based route metadata for a media source path:
 * - Strips leading `mediaDir` when configured
 * - Strips Next.js-style `(group)` route group segments (recording them in `groups`)
 * - Deduplicates Hugo page bundles (`foo/index.media.ts` and `foo/foo.media.ts` -> `foo`)
 * - Recognizes dot-variant siblings (`foo/index.es.media.ts` -> slug `foo`, fileVariant `"es"`)
 */
export function computeMediaRoute(
  relativePathFromRoot: string,
  mediaDir?: string,
): MediaRouteMeta {
  const relPosix = relativePathFromRoot.replaceAll("\\", "/").replace(/^\/+/, "");
  const dirParts = relPosix.split("/");
  const filename = dirParts.pop() ?? "";
  const dir = dirParts.join("/");

  let routePath = relPosix;
  if (mediaDir) {
    const prefix = mediaDir.replaceAll("\\", "/").replace(/^\/+|\/+$/g, "");
    if (prefix && routePath.startsWith(`${prefix}/`)) {
      routePath = routePath.slice(prefix.length + 1);
    }
  }

  const rawParts = routePath.split("/").filter(Boolean);
  const leafFile = rawParts.pop() ?? filename;
  const stem = stripMediaExtension(leafFile);

  const groups: string[] = [];
  const publicDirs: string[] = [];
  for (const segment of rawParts) {
    const groupMatch = ROUTE_GROUP_RE.exec(segment);
    if (groupMatch?.[1]) {
      groups.push(groupMatch[1]);
    } else {
      publicDirs.push(segment);
    }
  }

  const parent = publicDirs.at(-1);
  let slug = stem;
  let fileVariant: string | undefined;

  if (parent && (stem === "index" || stem === parent)) {
    slug = parent;
    publicDirs.pop();
  } else if (parent && stem.startsWith("index.")) {
    slug = parent;
    fileVariant = stem.slice("index.".length);
    publicDirs.pop();
  } else if (parent && stem.startsWith(`${parent}.`)) {
    slug = parent;
    fileVariant = stem.slice(parent.length + 1);
    publicDirs.pop();
  }

  const routeSegments = [...publicDirs, slug].filter(Boolean);
  const routeId = routeSegments.join("/") || stem;
  const collection = publicDirs.length > 0 ? publicDirs[0] : undefined;

  return Object.freeze({
    routeId,
    ...(collection ? { collection } : {}),
    groups: Object.freeze(groups),
    slug,
    ...(fileVariant ? { fileVariant } : {}),
    dir,
  });
}

function normalizeDiscoverOptions(options: DiscoverMediaOptions = {}): {
  mediaDir?: string;
  ignore: string[];
  extraExcludedDirs: Set<string>;
} {
  const cfg = options.projectConfig;
  const mediaDir = options.mediaDir ?? cfg?.mediaDir;
  const ignore = [...(cfg?.ignore ?? []), ...(options.ignore ?? [])];
  const extraExcludedDirs = new Set<string>();
  const stateDir = options.stateDir ?? cfg?.stateDir;
  const outDir = options.outDir ?? cfg?.outDir;
  if (stateDir && !stateDir.includes("/") && !stateDir.includes("\\")) extraExcludedDirs.add(stateDir);
  if (outDir && !outDir.includes("/") && !outDir.includes("\\")) extraExcludedDirs.add(outDir);
  return { ...(mediaDir ? { mediaDir } : {}), ignore, extraExcludedDirs };
}

export function discoverMediaSources(
  projectRoot: string,
  options: DiscoverMediaOptions = {},
): DiscoveredMediaSource[] {
  const root = normalizeProjectRoot(projectRoot);
  const effective = normalizeDiscoverOptions(options);
  const scanRoot = effective.mediaDir ? resolve(root, effective.mediaDir) : root;
  if (!existsSync(scanRoot) || !statSync(scanRoot).isDirectory()) {
    return [];
  }
  const isIgnored = createIgnoreMatcher(effective.ignore);
  const sources: DiscoveredMediaSource[] = [];
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      const relPosix = relative(root, path).replaceAll(sep, "/");
      if (entry.isDirectory()) {
        if (
          entry.name.startsWith("_") ||
          EXCLUDED_DIRECTORIES.has(entry.name) ||
          effective.extraExcludedDirs.has(entry.name) ||
          isIgnored(relPosix, entry.name) ||
          existsSync(join(path, "package.json"))
        ) {
          continue;
        }
        walk(path);
        continue;
      }
      if (!entry.isFile() || !isMediaSourceFile(entry.name)) continue;
      if (isIgnored(relPosix, entry.name)) continue;
      const name = stripMediaExtension(relPosix);
      const route = computeMediaRoute(relPosix, effective.mediaDir);
      const parts = relPosix.split("/");
      const base = stripMediaExtension(parts.at(-1) ?? "");
      const parent = parts.at(-2);
      const shortName = parent && (base === parent || base === "index") ? parent : base;
      sources.push(Object.freeze({ name, shortName, entrypoint: path, relativePath: relPosix, route }));
    }
  };
  walk(scanRoot);
  return sources.sort((left, right) => left.route.routeId.localeCompare(right.route.routeId) || left.name.localeCompare(right.name));
}

/**
 * Select one or many media sources by collection name (`"shorts"`), route prefix
 * (`"episodes/ep01"`), glob (`"shorts/*"`), route ID, slug, or file path.
 */
export function selectMediaSources(
  projectRoot: string,
  selector: string | undefined,
  options: DiscoverMediaOptions = {},
): DiscoveredMediaSource[] {
  const all = discoverMediaSources(projectRoot, options);
  if (!selector || !selector.trim()) return all;
  const query = selector.trim().replaceAll("\\", "/").replace(/\/+$/, "");

  // Exact single match first
  const exact = all.filter(
    (s) =>
      s.route.routeId === query ||
      s.name === query ||
      s.shortName === query ||
      s.route.slug === query ||
      s.relativePath === query,
  );
  if (exact.length > 0) return exact;

  // Collection match (e.g. `shorts` -> all entries in collection `shorts`)
  const byCollection = all.filter(
    (s) => s.route.collection === query || s.route.routeId.startsWith(`${query}/`),
  );
  if (byCollection.length > 0) return byCollection;

  // Glob match (e.g. `shorts/*`, `episodes/ep*`)
  if (query.includes("*")) {
    const re = globToRegex(query);
    return all.filter((s) => re.test(s.route.routeId) || re.test(s.relativePath) || re.test(s.name));
  }

  return [];
}

export function resolveMediaSource(
  projectRoot: string,
  requested: string,
  options: DiscoverMediaOptions = {},
): ResolvedMediaSource {
  if (!requested.trim()) throw new TypeError("Media source selector is required");
  const root = normalizeProjectRoot(projectRoot);
  const effectiveMediaDir = options.mediaDir ?? options.projectConfig?.mediaDir;
  const direct = resolve(root, requested);
  if (existsSync(direct) && statSync(direct).isFile()) return resolvedSource(root, direct, effectiveMediaDir);
  if (isAbsolute(requested)) throw new Error(`Media source does not exist: ${requested}`);
  const matches = discoverMediaSources(root, options).filter((source) =>
    source.route.routeId === requested ||
    source.name === requested ||
    source.shortName === requested ||
    source.route.slug === requested ||
    source.relativePath === requested
  );
  if (matches.length === 0) {
    throw new Error(`No media source found for ${JSON.stringify(requested)}`);
  }
  if (matches.length > 1) {
    throw new Error(
      `Media source ${JSON.stringify(requested)} is ambiguous; use its project-relative path or route ID (${matches.map((m) => m.route.routeId).join(", ")})`,
    );
  }
  return resolvedSource(root, matches[0]!.entrypoint, effectiveMediaDir);
}

export function readMediaSource(source: Pick<ResolvedMediaSource, "templatePath">): string {
  return readFileSync(source.templatePath, "utf8");
}

function resolvedSource(root: string, filename: string, mediaDir?: string): ResolvedMediaSource {
  if (!isMediaSourceFile(filename)) {
    throw new Error(`Media source must use the *.media.ts or *.media.js extension: ${filename}`);
  }
  const link = lstatSync(filename);
  if (link.isSymbolicLink() || !link.isFile()) {
    throw new Error(`Media source must be a regular non-symlink file: ${filename}`);
  }
  const realFile = realpathSync(filename);
  const back = relative(root, realFile);
  if (!back || back === ".." || back.startsWith(`..${sep}`) || isAbsolute(back)) {
    throw new Error(`Media source must be inside the project root: ${filename}`);
  }
  const relativePath = back.replaceAll(sep, "/");
  return Object.freeze({
    templatePath: realFile,
    relativePath,
    sourceId: stripMediaExtension(relativePath),
    route: computeMediaRoute(relativePath, mediaDir),
  });
}

function stripMediaExtension(path: string): string {
  return path.replace(/\.media\.(?:ts|js)$/, "");
}
