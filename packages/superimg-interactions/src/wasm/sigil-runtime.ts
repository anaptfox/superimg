import type { ImportCheck, PluginLoadResult } from "@foxworth/sigil/component";
import type { GuestImportCheck, ThumbnailGuestRuntime } from "./runtime.js";

function toGuestImportCheck(check: ImportCheck): GuestImportCheck {
  return check.status === "refused"
    ? { status: "refused", unmapped: check.unmapped, offered: check.provided }
    : check;
}

// Shared by the Reach demo and component tests. Hosts supply their own runtime.
export async function loadThumbnailGuestRuntime(): Promise<ThumbnailGuestRuntime> {
  const plugin = await import("@foxworth/sigil/component");

  return {
    async inspect({ bytes, interfaceName, footprints, witDigest }) {
      const imports = new plugin.HostImports(interfaceName);
      for (const footprint of footprints) imports.provide(footprint);
      const inspected = await plugin.inspectPlugin(bytes, imports, witDigest);
      return { realizationId: inspected.realizationId, check: toGuestImportCheck(inspected.check) };
    },
    async execute({ bytes, interfaceName, footprints, witDigest, host, exportName, input }) {
      const imports = new plugin.HostImports(interfaceName);
      for (const footprint of footprints) imports.provide(footprint);
      const executor = plugin.createPluginExecutor();
      let loaded: PluginLoadResult | undefined;
      try {
        loaded = await plugin.loadPlugin({ executor, bytes, imports, witDigest, host });
        if (loaded.status === "ready") return await loaded.instance.call(exportName, input);
        return loaded.status === "refused"
          ? { status: "fault" as const, certainty: "not-started" as const, reason: `unmapped guest imports: ${loaded.unmapped.join(", ")}` }
          : loaded;
      } finally {
        try {
          if (loaded?.status === "ready") await loaded.instance.close();
        } finally {
          await executor.close();
        }
      }
    },
  };
}
