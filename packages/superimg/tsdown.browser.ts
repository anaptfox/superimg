import { defineConfig } from "tsdown";
import { libraryDefaults } from "@superimg/build-config/tsdown";
import { platformDeps, sharedDefine } from "./tsdown.shared.ts";

export default defineConfig({
  name: "browser",
  ...libraryDefaults,
  outDir: ".build/browser",
  platform: "browser",
  shims: false,
  clean: true,
  entry: {
    "browser-export": "src/index.browser-export.ts",
    "browser-export.react-server": "src/index.browser-export.react-server.ts",
    "runtime.browser": "src/runtime.browser.ts",
    "bundler-browser": "src/bundler-browser.ts",
    interactive: "src/index.interactive.ts",
    "react/index": "src/react/index.ts",
    "react/react-server": "src/react/react-server.ts",
    "react/compile": "src/react/compile.ts",
    "frameworks/next": "src/frameworks/next.ts",
    "frameworks/next.react-server": "src/frameworks/next.react-server.ts",
    "frameworks/astro": "src/frameworks/astro.ts",
    "frameworks/react-router": "src/frameworks/react-router.ts",
    "frameworks/tanstack-start": "src/frameworks/tanstack-start.ts",
    "frameworks/docusaurus": "src/frameworks/docusaurus.ts",
  },
  define: sharedDefine,
  deps: {
    alwaysBundle: [
      ...platformDeps.alwaysBundle,
      /^@superimg\/adapters(?:\/.*)?$/,
    ],
    neverBundle: [
      ...platformDeps.neverBundle,
      "next",
      /^next\//,
      "astro",
      /^astro\//,
      "react-router",
      /^react-router\//,
      "vite",
      "@docusaurus/core",
      "@foxworth/superimg",
      /^@foxworth\/superimg\//,
    ],
  },
  // Secondary builds share dist/ with the node build (which owns root filenames).
  // Namespace shared chunks under dist/chunks/ so they never collide with — and
  // overwrite — the node build's package entry (e.g. dist/index.d.ts).
  outputOptions: {
    chunkFileNames: "chunks/browser/[name].js",
    // Lazy capability chunks re-import bindings from the entry; keep those
    // internal names readable instead of minified (`n`, `t`).
    minifyInternalExports: false,
  },
});
