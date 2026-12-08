//! Folder-level layout & typed collection entry primitives (`_layout.ts`).
//! Pure & browser-safe — works identically in Node, browser dev preview, edge, and native bundles.

import type { MediaDefinition } from "./define.js";
import type { ProjectConfig } from "./types.js";

export const MEDIA_LAYOUT_SYMBOL = "@foxworth/superimg/layout" as const;
export const MEDIA_LAYOUT_ENTRY_SYMBOL = "@foxworth/superimg/layout-entry" as const;

export interface ProjectSafeArea {
  readonly left?: number;
  readonly top?: number;
  readonly right?: number;
  readonly bottom?: number;
}

export interface ProjectAudioTargets {
  readonly targetLufs?: number;
  readonly truePeakMaxDb?: number;
  readonly toleranceLu?: number;
}

export interface FolderLayoutRouteContext {
  readonly routeId: string;
  readonly collection?: string;
  readonly groups: readonly string[];
  readonly slug: string;
  readonly fileVariant?: string;
  readonly dir: string;
  readonly relativePath: string;
}

export interface FolderLayoutContext {
  /** Merged project defaults + ancestor `_config.ts` cascade. */
  readonly config: ProjectConfig;
  /** File-based route metadata for the child media file. */
  readonly route: FolderLayoutRouteContext;
  /** Absolute project root when compiled on a Node host (optional in browser-only contexts). */
  readonly projectRoot?: string;
}

export interface FolderLayoutSpec<TEntry = never, TMedia = MediaDefinition> {
  /** Optional declarative defaults merged into the ancestor `_config.ts` layer. */
  readonly defaults?: ProjectConfig;
  /**
   * Automatic ancestor wrapper applied to child `video()` / `image()` / `svg()`
   * modules under this directory (applied innermost -> outermost).
   */
  readonly compose?: (media: TMedia, ctx: FolderLayoutContext) => TMedia;
  /**
   * Typed entry factory powering `layout.defineEntry(entry)`.
   * Lets sibling files author only unique fields while inheriting shared folder plumbing.
   */
  readonly create?: (entry: TEntry, ctx: FolderLayoutContext) => TMedia;
}

export interface FolderLayoutEntry<TEntry = unknown, TMedia = MediaDefinition> {
  readonly $$typeof: typeof MEDIA_LAYOUT_ENTRY_SYMBOL;
  readonly layout: FolderLayout<TEntry, TMedia>;
  readonly entry: TEntry;
  readonly fallbackContext?: Partial<FolderLayoutContext>;
}

export interface FolderLayout<TEntry = never, TMedia = MediaDefinition> {
  readonly $$typeof: typeof MEDIA_LAYOUT_SYMBOL;
  readonly defaults?: ProjectConfig;
  readonly compose?: (media: TMedia, ctx: FolderLayoutContext) => TMedia;
  readonly create?: (entry: TEntry, ctx: FolderLayoutContext) => TMedia;
  /**
   * Create a child media entry using this layout's `create(entry, ctx)` factory.
   * When compiled by SuperImg, the bundler injects the child's resolved `_config.ts`
   * and `route` metadata before invoking `create(entry, ctx)`.
   */
  defineEntry(entry: TEntry, fallbackContext?: Partial<FolderLayoutContext>): FolderLayoutEntry<TEntry, TMedia>;
}

export function isFolderLayout(value: unknown): value is FolderLayout<unknown, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    (value as { $$typeof?: unknown }).$$typeof === MEDIA_LAYOUT_SYMBOL
  );
}

export function isFolderLayoutEntry(value: unknown): value is FolderLayoutEntry<unknown, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    (value as { $$typeof?: unknown }).$$typeof === MEDIA_LAYOUT_ENTRY_SYMBOL
  );
}

/**
 * Define a folder-level `_layout.ts` in SuperImg.
 *
 * Supports two complementary patterns:
 * 1. Automatic ancestor wrapping (`compose(media, ctx)`) for standard `video()` / `image()` / `svg()` files.
 * 2. Explicit typed entry factories (`create(entry, ctx)` + exported `defineEntry`) for collections
 *    like episodes or weekday shorts where siblings share identical plumbing.
 */
export function defineLayout<TEntry = never, TMedia = MediaDefinition>(
  spec: FolderLayoutSpec<TEntry, TMedia>,
): FolderLayout<TEntry, TMedia> {
  const layout: FolderLayout<TEntry, TMedia> = Object.freeze({
    $$typeof: MEDIA_LAYOUT_SYMBOL,
    ...(spec.defaults ? { defaults: spec.defaults } : {}),
    ...(spec.compose ? { compose: spec.compose } : {}),
    ...(spec.create ? { create: spec.create } : {}),
    defineEntry(entry: TEntry, fallbackContext?: Partial<FolderLayoutContext>): FolderLayoutEntry<TEntry, TMedia> {
      if (typeof spec.create !== "function") {
        throw new TypeError("defineEntry() requires this layout to define a `create(entry, ctx)` factory");
      }
      return Object.freeze({
        $$typeof: MEDIA_LAYOUT_ENTRY_SYMBOL,
        layout,
        entry,
        ...(fallbackContext ? { fallbackContext } : {}),
      });
    },
  });
  return layout;
}
