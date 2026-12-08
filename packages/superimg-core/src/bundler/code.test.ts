import { describe, expect, it } from "vitest";
import { buildSuperimgPlugin, STDLIB_NOOP_ID } from "./plugin.shared.js";

describe("explicit code authoring resolution", () => {
  it("uses the same code module in server and virtual browser hosts", () => {
    for (const target of ["/stdlib/dist/code/index.js", "\0stdlib-code-studio"]) {
      const plugin = buildSuperimgPlugin({
        resolveSuperimg: () => "/root.js",
        resolveInteractive: () => "/interactive.js",
        resolveStdlibSubpath: (sub) => (sub === "code-studio" ? target : null),
      });
      expect(plugin.resolveId("@foxworth/superimg/code")).toBe(target);
      expect(plugin.resolveId("@foxworth/superimg")).toBe("/root.js");
    }
  });

  it("fails visibly instead of stripping unavailable code imports", () => {
    for (const target of [null, STDLIB_NOOP_ID]) {
      const plugin = buildSuperimgPlugin({
        resolveSuperimg: () => "/root.js",
        resolveInteractive: () => "/interactive.js",
        resolveStdlibSubpath: () => target,
      });
      expect(() => plugin.resolveId("@foxworth/superimg/code")).toThrow(
        "@foxworth/superimg/code is unavailable",
      );
    }
  });
});
