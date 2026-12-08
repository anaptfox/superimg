import { selectMediaDefinition } from "../runtime/selection-value.js";
import { detectMediaCapabilitiesFromSource } from "../shared/stdlib-capability-detection.js";
import type { FolderLayoutContext } from "@superimg/types";

export type MediaProgramSelection = Parameters<typeof selectMediaDefinition>[1];

export interface ProgramEntryLayoutOptions {
  /** Ancestor `_layout.{ts,js,mjs}` absolute file paths ordered outermost -> innermost. */
  readonly ancestorLayouts?: readonly string[];
  /** Serialized layout context (merged `_config.ts` + route metadata) passed to `create()` and `compose()`. */
  readonly layoutContext?: FolderLayoutContext;
}

interface ProgramContext {
  load(options: { id: string; resolveDependencies: boolean }): Promise<{ code: string | null; importedIds: string[]; dynamicallyImportedIds: string[] }>;
  resolve(id: string, importer?: string, options?: { isEntry: boolean }): Promise<{ id: string; external?: unknown } | null>;
}

/** A synthetic entry owns layout resolution, cascading defaults, and selection; authored exports and source maps stay intact. */
export function createProgramEntry(
  sourceId: string,
  selection: MediaProgramSelection = {},
  nativeModules: () => readonly string[] = () => [],
  layoutOptions: ProgramEntryLayoutOptions = {},
) {
  // Each compilation has one synthetic entry. Its name is emitted in portable bundles.
  const id = `\0superimg-selection:/${sourceId.split(/[\\/]/).pop()}`;
  const ancestorLayouts = layoutOptions.ancestorLayouts ?? [];
  const layoutContext = layoutOptions.layoutContext;
  return { id, plugin: {
    name: "superimg-selection",
    resolveId(request: string) { return request === id ? id : null; },
    async load(this: ProgramContext, request: string) {
      if (request !== id) return null;
      const seen = new Set<string>();
      const sources: string[] = [];
      const visit = async (context: ProgramContext, moduleId: string): Promise<void> => {
        if (seen.has(moduleId)) return;
        seen.add(moduleId);
        // Runtime/stdlib modules are not authored capability sources. In built
        // distributions their dead branches can reference external Node modules.
        if (moduleId !== sourceId && (moduleId.startsWith("\0") || /\/superimg-(?:core|stdlib|types)\//.test(moduleId))) return;
        const resolution = await context.resolve(moduleId, sourceId, { isEntry: false });
        // this.load requires a successfully resolved non-external module.
        // In 1.2, manually loading a null-resolution builtin can wait forever.
        if (!resolution || resolution.external) return;
        const info = await context.load({ ...resolution, id: moduleId, resolveDependencies: true });
        // Rolldown 1.2 returns no info after a failed preload; let its build
        // aggregate report the original resolution/parse failure.
        if (!info) return;
        if (info.code && (moduleId === sourceId || (!moduleId.startsWith("\0") && !/\/superimg-(?:core|stdlib|types)\//.test(moduleId)))) sources.push(info.code);
        for (const dependency of [...info.importedIds, ...info.dynamicallyImportedIds]) await visit(context, dependency);
      };
      await visit(this, sourceId);
      for (const layoutPath of ancestorLayouts) {
        await visit(this, layoutPath);
      }
      const capabilities = detectMediaCapabilitiesFromSource(sources.join("\n"));
      const nativeImports = nativeModules().map((modId, index) => `import native${index} from ${JSON.stringify(modId)};`).join("\n");
      const nativeValues = nativeModules().map((_, index) => `native${index}`).join(", ");
      const layoutImports = ancestorLayouts.map((layoutPath, index) => `import __siLayout${index} from ${JSON.stringify(layoutPath)};`).join("\n");
      const layoutList = ancestorLayouts.map((_, index) => `__siLayout${index}`).join(", ");
      const fallbackCtxJson = JSON.stringify(
        layoutContext ? { config: layoutContext.config, route: layoutContext.route } : {
          config: {},
          route: { routeId: "", groups: [], slug: "", dir: "", relativePath: "" },
        },
      );
      return `import __authoredRaw from ${JSON.stringify(sourceId)};
${layoutImports}
${nativeImports}
export * from ${JSON.stringify(sourceId)};
const __siBaseCtx = ${fallbackCtxJson};
const __siLayouts = [${layoutList}].filter((l) => l && typeof l === "object");
function __siMergeCfg(base, layer) {
  const out = { ...(base || {}), ...(layer || {}) };
  for (const k of ["width", "height", "fps", "duration", "tailwind", "watermark", "background", "audio"]) {
    if (layer && layer[k] === undefined && base && base[k] !== undefined) out[k] = base[k];
  }
  if ((base?.fonts?.length || 0) + (layer?.fonts?.length || 0) > 0) out.fonts = [...(base?.fonts || []), ...(layer?.fonts || [])];
  if ((base?.inlineCss?.length || 0) + (layer?.inlineCss?.length || 0) > 0) out.inlineCss = [...(base?.inlineCss || []), ...(layer?.inlineCss || [])];
  if ((base?.stylesheets?.length || 0) + (layer?.stylesheets?.length || 0) > 0) out.stylesheets = [...(base?.stylesheets || []), ...(layer?.stylesheets || [])];
  return out;
}
let __siCascadedCfg = {};
for (const __l of __siLayouts) {
  if (__l.defaults && typeof __l.defaults === "object") __siCascadedCfg = __siMergeCfg(__siCascadedCfg, __l.defaults);
}
__siCascadedCfg = __siMergeCfg(__siCascadedCfg, __siBaseCtx.config || {});
const __siLayoutCtx = Object.freeze({ ...__siBaseCtx, config: __siCascadedCfg });
let authored = __authoredRaw;
if (authored && typeof authored === "object" && authored.$$typeof === "@foxworth/superimg/layout-entry") {
  const entryCtx = authored.fallbackContext
    ? {
        ...__siLayoutCtx,
        ...authored.fallbackContext,
        config: __siMergeCfg(__siLayoutCtx.config, authored.fallbackContext.config || {}),
        route: { ...__siLayoutCtx.route, ...(authored.fallbackContext.route || {}) },
      }
    : __siLayoutCtx;
  authored = authored.layout.create(authored.entry, entryCtx);
}
for (let __i = __siLayouts.length - 1; __i >= 0; __i--) {
  const __l = __siLayouts[__i];
  if (typeof __l.compose === "function" && authored) {
    authored = __l.compose(authored, __siLayoutCtx);
  }
}
if (authored && typeof authored === "object" && authored.kind === "media" && Object.keys(__siCascadedCfg).length > 0) {
  const __applyDefaults = (base, mediaCfg) => {
    const merged = { ...(mediaCfg || {}) };
    for (const k of ["width", "height", "fps", "duration", "background", "watermark", "tailwind"]) {
      if (merged[k] === undefined && base[k] !== undefined) merged[k] = base[k];
    }
    if (base.fonts?.length) merged.fonts = [...base.fonts, ...(merged.fonts || [])];
    if (base.inlineCss?.length) merged.inlineCss = [...base.inlineCss, ...(merged.inlineCss || [])];
    if (base.stylesheets?.length) merged.stylesheets = [...base.stylesheets, ...(merged.stylesheets || [])];
    return merged;
  };
  authored = { ...authored, config: __applyDefaults(__siCascadedCfg, authored.config) };
}
const selected = authored?.kind === "media" ? (${selectMediaDefinition.toString()})(authored, ${JSON.stringify(selection)}) : { ...authored };
${nativeValues ? `if (selected.kind === "collection") {
  selected.media = { ...selected.media, config: { ...selected.media.config, nativeModuleSets: [...(selected.media.config?.nativeModuleSets ?? []), ${nativeValues}] } };
} else {
  selected.config = { ...selected.config, nativeModuleSets: [...(selected.config?.nativeModuleSets ?? []), ${nativeValues}] };
}` : ""}
Object.defineProperty(selected,"mediaCapabilities",{value:${JSON.stringify(capabilities)},enumerable:true,configurable:true,writable:true});
export default selected;`;
    },
  } };
}
