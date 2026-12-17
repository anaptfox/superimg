import { defineConfig } from "tsdown";
import { libraryDefaults } from "@superimg/build-config/tsdown";
import { sharedDefine, platformAlias } from "./tsdown.shared.ts";

export default defineConfig({
  name: "define",
  ...libraryDefaults,
  outDir: ".build/define",
  platform: "neutral",
  clean: true,
  entry: {
    index: "src/index.ts",
    stdlib: "src/index.stdlib.ts",
    scene: "src/scene.ts",
    compose: "src/index.compose.ts",
    arrange: "src/index.arrange.ts",
    code: "src/index.code.ts",
    runtime: "src/runtime.ts",
    destinations: "src/index.destinations.ts",
    ir: "src/index.ir.ts",
    transcript: "src/transcript.ts",
    charts: "src/index.charts.ts",
    testing: "src/testing.ts",
    pixel: "src/pixel.ts",
    "display-list": "src/display-list.ts",
    review: "src/index.review.ts",
    protocol: "src/index.protocol.ts",
    takes: "src/index.takes.ts",
  },
  define: sharedDefine,
  alias: { "path-data-parser": platformAlias["path-data-parser"] },
  deps: {
    // Bundle pure IR + types so @foxworth/superimg/ir stays browser-safe without Node.
    alwaysBundle: [
      "@superimg/types",
      /^@superimg\/interactive(?:\/.*)?$/,
      "@superimg/core",
      /^@superimg\/core\//,
      "@superimg/stdlib",
      /^@superimg\/stdlib\//,
      "@superimg/media",
      "@superimg/player",
      /^@superimg\/player\//,
      /^@tanstack\/charts(?:\/.*)?$/,
      "path-data-parser",
      // Stdlib viz is part of the root authoring facade. Keep the complete D3
      // family inside the package rather than leaking transitive bare imports.
      /^d3-[^/]+(?:\/.*)?$/,
    ],
    neverBundle: [],
  },
  // Namespace shared chunks so this secondary build can't overwrite node entries.
  outputOptions: {
    chunkFileNames: "chunks/define/[name].js",
  },
});
