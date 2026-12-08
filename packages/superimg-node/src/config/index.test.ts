import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadProjectConfig } from "./index.js";

describe("loadProjectConfig", () => {
  it("loads a TypeScript superimg.config.ts with bare package imports and cleans up temp files", async () => {
    // Create temp dir inside packages/superimg-node so bare package specifiers resolve via workspace node_modules
    const dir = mkdtempSync(join(process.cwd(), ".tmp-config-test-"));
    try {
      writeFileSync(
        join(dir, "superimg.config.ts"),
        `import { defineConfig } from "@superimg/node/config";
export default defineConfig({
  defaults: { width: 1280, height: 720, fps: 24 },
});
`,
        "utf8",
      );

      const loaded = await loadProjectConfig(dir);
      expect(loaded.configPath).toBe(join(dir, "superimg.config.ts"));
      expect(loaded.config.defaults).toEqual({ width: 1280, height: 720, fps: 24 });

      // Ensure temporary .mjs file was unlinked
      const remaining = readdirSync(dir);
      expect(remaining).toEqual(["superimg.config.ts"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("resolves relative .js imports to sibling .ts modules inside superimg.config.ts", async () => {
    const dir = mkdtempSync(join(process.cwd(), ".tmp-config-rel-"));
    try {
      writeFileSync(
        join(dir, "defaults.ts"),
        `export const MY_DEFAULTS = { width: 1080, height: 1080, fps: 30 } as const;\n`,
        "utf8",
      );
      writeFileSync(
        join(dir, "superimg.config.ts"),
        `import { defineConfig } from "@superimg/node/config";
import { MY_DEFAULTS } from "./defaults.js";
export default defineConfig({ defaults: MY_DEFAULTS });
`,
        "utf8",
      );

      const loaded = await loadProjectConfig(dir);
      expect(loaded.config.defaults).toEqual({ width: 1080, height: 1080, fps: 30 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
