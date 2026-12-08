// @vitest-environment node
import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { superimgHostVite, superimgSubpathVite, superimgSvgVite, superimgVite } from "./vite.js";

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("superimgSubpathVite", () => {
  it("resolves root and consolidated subpaths directly from package exports", () => {
    const plugin = superimgSubpathVite({ packageDir });
    expect(plugin.resolveId("@foxworth/superimg")).toMatch(/dist\/index\.js$/);
    expect(plugin.resolveId("@foxworth/superimg/stdlib")).toMatch(/dist\/stdlib\.js$/);
    expect(plugin.resolveId("@foxworth/superimg/react")).toMatch(/dist\/react\/index\.js$/);
    expect(plugin.resolveId("@foxworth/superimg/player")).toMatch(/dist\/player\.js$/);
    expect(plugin.resolveId("@foxworth/superimg/runtime/html")).toMatch(/dist\/runtime\/html\.js$/);
    expect(plugin.resolveId("@foxworth/superimg/next")).toMatch(/dist\/frameworks\/next\.js$/);
    expect(plugin.resolveId("@foxworth/superimg/runtime", undefined, { ssr: true })).toMatch(/dist\/runtime\.node\.js$/);
    expect(plugin.resolveId("@foxworth/superimg/runtime", undefined, { ssr: false })).toMatch(/dist\/runtime\.browser\.js$/);
    expect(plugin.resolveId("unrelated-package")).toBeNull();
  });

  it("bundles subpath resolver and code pre-tokenizer in superimgVite()", () => {
    const plugins = superimgVite({ packageDir });
    expect(plugins.map((p) => p.name)).toEqual(["superimg-subpath-resolver", "superimg-code-source"]);
  });

  it("loads ?superimg-svg files as Uint8Array modules", () => {
    const dir = mkdtempSync(join(tmpdir(), "superimg-svg-vite-"));
    try {
      const svgPath = join(dir, "icon.svg");
      writeFileSync(svgPath, '<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>');
      const plugin = superimgSvgVite();
      const virtualId = plugin.resolveId("./icon.svg?superimg-svg", join(dir, "scene.ts"));
      expect(virtualId).toBe(`\0superimg-vite-svg:${svgPath}`);
      const watched: string[] = [];
      const code = plugin.load.call({ addWatchFile: (p: string) => watched.push(p) }, virtualId!);
      expect(watched).toEqual([svgPath]);
      expect(code).toContain("export default out;");
      expect(code).toContain("new Uint8Array");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("configures optimizeDeps, resolve.alias, fs.allow, and all transforms in superimgHostVite()", () => {
    const plugins = superimgHostVite({ packageDir, fsAllow: [packageDir], react: false }) as Array<{
      name: string;
      enforce?: string;
      config?: () => {
        resolve?: { alias?: Array<{ find: RegExp; replacement: string }> };
        optimizeDeps?: { include?: string[]; exclude?: string[] };
        server?: { fs?: { allow?: string[] } };
      };
    }>;
    expect(plugins.map((p) => p.name)).toEqual([
      "superimg-host-config",
      "superimg-subpath-resolver",
      "superimg-code-source",
      "superimg-svg-source",
    ]);
    // Subpath fallback inside superimgHostVite must not use enforce: "pre" so Vite optimizeDeps/aliases run first.
    expect(plugins[1]!.enforce).toBeUndefined();
    const cfg = plugins[0]!.config!();
    expect(cfg.optimizeDeps?.include).toContain("@foxworth/superimg/player");
    expect(cfg.optimizeDeps?.include).toContain("@foxworth/superimg/compose");
    expect(cfg.optimizeDeps?.include).toContain("@foxworth/superimg/protocol");
    expect(cfg.optimizeDeps?.include).not.toContain("@foxworth/superimg/react");
    expect(cfg.optimizeDeps?.exclude).toContain("@foxworth/superimg/vite");
    expect(cfg.resolve?.alias?.some((entry) => entry.find.test("@foxworth/superimg/player"))).toBe(true);
    expect(cfg.server?.fs?.allow).toContain(packageDir);
  });
});
