//! Shared superimg bundler plugin factory (browser + server).
//!
//! Handlers supply resolve targets; only synthetic ids (e.g. stdlib no-op)
//! need a `load` body. Real modules are read from disk by rolldown.

/** Subpaths of @superimg/stdlib that must be bundled (not stripped). */
export const PUBLIC_STDLIB_PACKS = ["rough", "date", "code", "viz", "katex", "mermaid", "lottie"] as const;

export const BUNDLED_STDLIB_SUBPATHS = [
  ".",
  "arrange",
  "scene",
  "code",
  "code-studio",
  "cue",
  "text",
  "pixel",
  "charts",
] as const;

export type BundledStdlibSubpath = (typeof BUNDLED_STDLIB_SUBPATHS)[number];

export const STDLIB_NOOP_ID = "\0stdlib-noop";

export interface SuperimgBundlerPlugin {
  name: string;
  resolveId(source: string): string | null;
  load(id: string): string | null;
}

/** Host-owned bare authoring specifiers mapped to browser-safe module files. */
export type MediaAuthoringFacadeModules = Readonly<Record<string, string>>;

export function parseStdlibSubpath(source: string): string | null {
  const prefix = source.startsWith("@foxworth/superimg/stdlib/")
    ? "@foxworth/superimg/stdlib/"
    : source.startsWith("@superimg/stdlib/")
      ? "@superimg/stdlib/"
      : null;
  if (!prefix) return null;
  return source.slice(prefix.length);
}

export interface SuperimgPluginHandlers {
  /** Absolute path or virtual id for bare `@foxworth/superimg`. */
  resolveSuperimg(): string;
  /** Absolute path or virtual id for interactive authoring. */
  resolveInteractive(): string;
  /** Absolute path or virtual id for retained composition (`@foxworth/superimg/compose`). */
  resolveCompose?(): string | null;
  /** Absolute path or virtual id for a host-defined authoring facade. */
  resolveAuthoringFacade?(source: string): string | null;
  /** Absolute path or virtual id for a stdlib subpath, or null to strip. */
  resolveStdlibSubpath(sub: string): string | null;
  /** Optional load for virtual ids (browser embeds, stdlib no-op). */
  load?(id: string): string | null;
}

/**
 * Plugin that maps template imports (`@foxworth/superimg`, interactive, stdlib subpaths)
 * to real modules or environment-specific virtual ids.
 */
export function buildSuperimgPlugin(
  handlers: SuperimgPluginHandlers,
): SuperimgBundlerPlugin {
  return {
    name: "superimg-resolve",

    resolveId(source: string) {
      if (source === "@foxworth/superimg") {
        return handlers.resolveSuperimg();
      }
      if (source === "@foxworth/superimg/interactive") {
        return handlers.resolveInteractive();
      }
      if (source === "@foxworth/superimg/compose") {
        const target = handlers.resolveCompose?.();
        if (!target) {
          throw new Error("@foxworth/superimg/compose is unavailable. Rebuild @superimg/core first.");
        }
        return target;
      }
      const facade = handlers.resolveAuthoringFacade?.(source);
      if (facade) return facade;

      if (source === "@foxworth/superimg/stdlib") {
        const target = handlers.resolveStdlibSubpath(".");
        if (!target || target === STDLIB_NOOP_ID) {
          throw new Error("@foxworth/superimg/stdlib is unavailable. Rebuild the stdlib authoring modules.");
        }
        return target;
      }

      if (source === "@foxworth/superimg/arrange") {
        const target = handlers.resolveStdlibSubpath("arrange");
        if (!target || target === STDLIB_NOOP_ID) {
          throw new Error("@foxworth/superimg/arrange is unavailable. Rebuild the arrangement authoring modules.");
        }
        return target;
      }

      if (source === "@foxworth/superimg/scene") {
        const target = handlers.resolveStdlibSubpath("scene");
        if (!target || target === STDLIB_NOOP_ID) {
          throw new Error("@foxworth/superimg/scene is unavailable. Rebuild the scene authoring modules.");
        }
        return target;
      }

      if (source === "@foxworth/superimg/pixel") {
        const target = handlers.resolveStdlibSubpath("pixel");
        if (!target || target === STDLIB_NOOP_ID) {
          throw new Error("@foxworth/superimg/pixel is unavailable. Rebuild the pixel authoring module.");
        }
        return target;
      }

      if (source === "@foxworth/superimg/charts") {
        const target = handlers.resolveStdlibSubpath("charts");
        if (!target || target === STDLIB_NOOP_ID) {
          throw new Error("@foxworth/superimg/charts is unavailable. Rebuild the chart authoring modules.");
        }
        return target;
      }

      if (source === "@foxworth/superimg/code") {
        const target = handlers.resolveStdlibSubpath("code-studio");
        if (!target || target === STDLIB_NOOP_ID) {
          throw new Error("@foxworth/superimg/code is unavailable. Rebuild the code authoring modules.");
        }
        return target;
      }

      const sub = parseStdlibSubpath(source);
      if (sub && source.startsWith("@foxworth/superimg/stdlib/") &&
          PUBLIC_STDLIB_PACKS.some(name => name === sub)) {
        const target = handlers.resolveStdlibSubpath("pack/" + sub);
        if (!target || target === STDLIB_NOOP_ID) throw new Error(source + " is unavailable. Rebuild the stdlib packs.");
        return target;
      }
      if (sub) {
        return handlers.resolveStdlibSubpath(sub) ?? STDLIB_NOOP_ID;
      }

      return null;
    },

    load(id: string) {
      if (id === STDLIB_NOOP_ID) {
        return "export {}";
      }
      if (handlers.load) {
        return handlers.load(id);
      }
      return null;
    },
  };
}
