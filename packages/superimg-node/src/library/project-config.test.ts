import { describe, expect, it } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileNodeMediaSource, loadNodeMediaValue } from "./source.js";
import { defineSuperimgConfig, loadProjectConfig } from "./project-config.js";

describe("WS4 project config, bundler plugins, and in-memory source overrides", () => {
  it("loads superimg.config.ts plugins and shared assetsDir without monkey-patching Node hooks", async () => {
    const dir = await mkdtemp(join(tmpdir(), "superimg-ws4-config-"));
    try {
      await mkdir(join(dir, "shared-assets"), { recursive: true });
      await writeFile(join(dir, "shared-assets", "brand.txt"), "brand-bytes");
      await writeFile(
        join(dir, "superimg.config.mjs"),
        `export default {
          assetsDir: "shared-assets",
          defaults: { fps: 60, size: { width: 1280, height: 720 } },
          plugins: [{
            name: "test-virtual-brand",
            resolveId(id) {
              if (id === "virtual:brand-token") return "\\0virtual:brand-token";
              return null;
            },
            load(id) {
              if (id === "\\0virtual:brand-token") return 'export const brand = "ACME_WS4";';
              return null;
            },
          }],
        };`,
      );
      await writeFile(
        join(dir, "demo.media.ts"),
        `import { image, Text } from "@foxworth/superimg";
         import { brand } from "virtual:brand-token";
         export default image({
           size: { width: 320, height: 180 },
           render: () => Text({}, brand),
         });`,
      );

      const loadedConfig = await loadProjectConfig(dir);
      expect(loadedConfig?.config.defaults?.fps).toBe(60);
      expect(defineSuperimgConfig({ assetsDir: "shared-assets" })).toEqual({ assetsDir: "shared-assets" });

      const loaded = await loadNodeMediaValue(dir, "demo.media.ts");
      expect(loaded.compiled.media).toBeDefined();
      const media = loaded.value as { config?: { assets?: Record<string, unknown> } };
      expect(media.config?.assets?.["brand.txt"]).toBeDefined();
      expect(loaded.bundle.code).toContain("ACME_WS4");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("compiles with in-memory source overrides for entry and helper modules without touching disk", async () => {
    const dir = await mkdtemp(join(tmpdir(), "superimg-ws4-overrides-"));
    try {
      await writeFile(join(dir, "helper.ts"), `export const label = "FROM_DISK";`);
      await writeFile(
        join(dir, "scene.media.ts"),
        `import { image, Text } from "@foxworth/superimg";
         import { label } from "./helper.js";
         export default image({
           size: { width: 320, height: 180 },
           render: () => Text({}, label),
         });`,
      );

      const overrides = new Map<string, string>([
        ["helper.ts", `export const label = "FROM_MEMORY_OVERRIDE";`],
      ]);
      const compiled = await compileNodeMediaSource(dir, "scene.media.ts", {
        overrides,
        useProjectConfig: false,
      });
      expect(compiled.bundle.code).toContain("FROM_MEMORY_OVERRIDE");
      expect(compiled.bundle.code).not.toContain("FROM_DISK");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("validates optional motion taste tokens and rule overrides in defineSuperimgConfig and loadProjectConfig", async () => {
    const valid = defineSuperimgConfig({
      motion: {
        tone: "editorial",
        rules: {
          SCALE_FROM_ZERO: "error",
          UNIFORM_STAGGER: "off",
          HOLD_TOO_SHORT: "warning",
          NO_HOLD_PHASE: "info",
        },
      },
    });
    expect(valid.motion?.tone).toBe("editorial");

    expect(() =>
      defineSuperimgConfig({ motion: { tone: "   " } }),
    ).toThrow(/motion\.tone/);
    expect(() =>
      defineSuperimgConfig({
        motion: { rules: { SCALE_FROM_ZERO: "ignore" as never } },
      }),
    ).toThrow(/motion\.rules/);

    const dir = await mkdtemp(join(tmpdir(), "superimg-motion-config-"));
    try {
      await writeFile(
        join(dir, "superimg.config.mjs"),
        `export default {
          motion: {
            tone: "snappy",
            rules: { LINEAR_POSITIONAL: "error", STROBE_VELOCITY: "off" },
          },
        };`,
      );
      const loaded = await loadProjectConfig(dir);
      expect(loaded?.config.motion).toEqual({
        tone: "snappy",
        rules: { LINEAR_POSITIONAL: "error", STROBE_VELOCITY: "off" },
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }

    const badDir = await mkdtemp(join(tmpdir(), "superimg-motion-bad-"));
    try {
      await writeFile(
        join(badDir, "superimg.config.mjs"),
        `export default { motion: { rules: { SCALE_FROM_ZERO: "bogus" } } };`,
      );
      await expect(loadProjectConfig(badDir)).rejects.toThrow(/motion\.rules/);
    } finally {
      await rm(badDir, { recursive: true, force: true });
    }
  });
});
