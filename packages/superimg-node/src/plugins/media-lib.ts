//! First-class `defineMediaLib()` builder for authoring genre compilers
//! (Media Libs) cleanly above the SuperImg kernel with zero boilerplate.

import type { BuiltMod, Json } from "@foxworth/sigil";
import type { CraftCritic } from "@superimg/core";
import type { Plugin as RolldownPlugin } from "rolldown";
import { SUPERIMG_PLUGIN_FOOTPRINTS, type SuperImgPluginExportAlias } from "./contract.js";
import type {
  RegisterSuperImgPluginOptions,
  SuperImgPluginHost,
  SuperImgPluginInfo,
  SuperImgPluginAskSelection,
  SuperImgPluginSourceImports,
  SuperImgPluginHelpers,
  SuperImgPluginAdapter,
} from "./host.js";
import type { Pack, PackHost } from "./packs.js";

export interface MediaLibDefinition {
  readonly id: string;
  readonly version: string;
  /** Human-readable description of the genre/domain this Media Lib compiles. */
  readonly description?: string;
  /** Custom file extensions handled by the sealed Sigil `transform` plugin (e.g. `[".story.md", ".slides.json"]`). */
  readonly extensions?: readonly string[];
  /** Inline TypeScript/JavaScript source for the sealed Sigil plugin. */
  readonly source?: string;
  /** Import resolution for inline `source` (default `"guest-only"`; `"project"` bundles project-relative imports). */
  readonly imports?: SuperImgPluginSourceImports;
  /** Host modules a guest-only `source` may import (see `RegisterSuperImgPluginOptions.helpers`). */
  readonly helpers?: SuperImgPluginHelpers;
  /** Adapter wrapping a guest-only `source` (see `RegisterSuperImgPluginOptions.adapter`). */
  readonly adapter?: SuperImgPluginAdapter;
  /** Entry path for the sealed Sigil plugin. */
  readonly entryPath?: string;
  /** Pre-built sealed Sigil bundle. */
  readonly built?: BuiltMod;
  /** Realized Sigil exports (defaults to all 4 when plugin source/entry/built is supplied). */
  readonly realizedExports?: readonly SuperImgPluginExportAlias[];
  /** Selected host asks. `proposeEdit` can only be selected as a request. */
  readonly asks?: SuperImgPluginAskSelection;
  /** Read footprints declared for the plugin receipt. */
  readonly reads?: readonly string[];
  /** Optional initial JSON config/pack data passed into plugin invocations. */
  readonly data?: Json;
  /** Bundled Layer-1 data-only Sigil packs (motion-taste, theme-tokens, destination, review-preset). */
  readonly packs?: readonly Pack[];
  /** Optional trusted Rolldown/Vite-compatible bundler plugins (e.g. `.toml` and `?raw` loaders). */
  readonly bundlerPlugins?: readonly RolldownPlugin[];
  /** Optional in-process pure `CraftCritic` usable directly in `verify()` / `checkCraft()`. */
  readonly critic?: CraftCritic;
  readonly limit?: number;
  readonly deadlineMs?: number;
  /** Hard byte ceiling for each scope's `step` state. */
  readonly maxStateBytes?: number;
}

export interface MediaLibRegistrationResult {
  readonly id: string;
  readonly version: string;
  readonly plugin?: SuperImgPluginInfo;
  readonly registeredPackIds: readonly string[];
}

export interface MediaLibDescriptor {
  readonly kind: "superimg.media-lib";
  readonly id: string;
  readonly version: string;
  readonly description?: string;
  readonly extensions: readonly string[];
  readonly packs: readonly Pack[];
  readonly bundlerPlugins: readonly RolldownPlugin[];
  readonly hasPlugin: boolean;
  readonly critic?: CraftCritic;
  /** Build a `RegisterSuperImgPluginOptions` payload for `SuperImgPluginHost.registerPlugin()`. */
  toPluginRegistration(): RegisterSuperImgPluginOptions | null;
  /** Return this Media Lib's trusted Rolldown/Vite-compatible bundler plugins (if any). */
  toBundlerPlugins(): readonly RolldownPlugin[];
  /** Return this Media Lib's pure `CraftCritic` (if any) for `verify()` / `checkCraft()`. */
  toCraftCritic(): CraftCritic | undefined;
  /** Register this Media Lib's sealed Sigil plugin (and validate any bundled data-only packs) in one call. */
  registerWith(
    host: SuperImgPluginHost,
    packHost?: Pick<PackHost<string>, "check">,
  ): Promise<MediaLibRegistrationResult>;
}

/**
 * Declaratively define a genre-native **Media Lib** above SuperImg:
 * bundles its file-extension compiler (`transform`), domain critic (`check` / `critic`),
 * outline describer (`describe`), inspector view (`inspectorView`), and data-only
 * Sigil packs into one cohesive descriptor ready for `superimg.config.ts`,
 * `SuperImgPluginHost`, `verify()`, CLI, MCP, and Desktop.
 */
export function defineMediaLib(spec: MediaLibDefinition): MediaLibDescriptor {
  if (!spec.id || !spec.id.trim()) {
    throw new TypeError("defineMediaLib requires a non-empty `id`.");
  }
  if (!spec.version || !spec.version.trim()) {
    throw new TypeError("defineMediaLib requires a non-empty `version`.");
  }

  const hasPlugin =
    spec.source !== undefined || spec.entryPath !== undefined || spec.built !== undefined;
  const extensions = Object.freeze(
    (spec.extensions ?? []).map((ext) =>
      ext.startsWith(".") ? ext.toLowerCase() : `.${ext.toLowerCase()}`,
    ),
  );
  const packs = Object.freeze([...(spec.packs ?? [])]);
  const bundlerPlugins = Object.freeze([...(spec.bundlerPlugins ?? [])]);

  function toPluginRegistration(): RegisterSuperImgPluginOptions | null {
    if (!hasPlugin) return null;
    const inferredReads =
      spec.reads ??
      [
        SUPERIMG_PLUGIN_FOOTPRINTS.MEDIA_SOURCE,
        SUPERIMG_PLUGIN_FOOTPRINTS.MEDIA_FRAMES,
      ];
    return {
      id: spec.id,
      version: spec.version,
      ...(spec.source !== undefined ? { source: spec.source } : {}),
      ...(spec.imports !== undefined ? { imports: spec.imports } : {}),
      ...(spec.helpers !== undefined ? { helpers: spec.helpers } : {}),
      ...(spec.adapter !== undefined ? { adapter: spec.adapter } : {}),
      ...(spec.entryPath !== undefined ? { entryPath: spec.entryPath } : {}),
      ...(spec.built !== undefined ? { built: spec.built } : {}),
      extensions,
      ...(spec.realizedExports ? { realizedExports: spec.realizedExports } : {}),
      ...(spec.asks ? { asks: spec.asks } : {}),
      reads: inferredReads,
      ...(spec.data !== undefined ? { data: spec.data } : {}),
      ...(spec.limit !== undefined ? { limit: spec.limit } : {}),
      ...(spec.deadlineMs !== undefined ? { deadlineMs: spec.deadlineMs } : {}),
      ...(spec.maxStateBytes !== undefined ? { maxStateBytes: spec.maxStateBytes } : {}),
    };
  }

  async function registerWith(
    host: SuperImgPluginHost,
    packHost?: Pick<PackHost<string>, "check">,
  ): Promise<MediaLibRegistrationResult> {
    const reg = toPluginRegistration();
    const plugin = reg ? await host.registerPlugin(reg) : undefined;
    const registeredPackIds: string[] = [];
    if (packHost) {
      for (const pack of packs) {
        const result = packHost.check(pack);
        if (!result.ok) {
          const msg = result.problems.map((p) => `${p.path}: ${p.message}`).join("; ");
          throw new Error(`Invalid SuperImg data pack "${pack.id}" from Media Lib "${spec.id}": ${msg}`);
        }
        registeredPackIds.push(pack.id);
      }
    }
    return {
      id: spec.id,
      version: spec.version,
      ...(plugin ? { plugin } : {}),
      registeredPackIds,
    };
  }

  return Object.freeze({
    kind: "superimg.media-lib" as const,
    id: spec.id,
    version: spec.version,
    ...(spec.description !== undefined ? { description: spec.description } : {}),
    extensions,
    packs,
    bundlerPlugins,
    hasPlugin,
    ...(spec.critic ? { critic: spec.critic } : {}),
    toPluginRegistration,
    toBundlerPlugins: () => bundlerPlugins,
    toCraftCritic: () => spec.critic,
    registerWith,
  });
}
