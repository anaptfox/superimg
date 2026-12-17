import { defineConfig, type UserConfig } from "tsdown";
import { cliAlwaysBundle, cliNeverBundle } from "../../tooling/build-config/bundle-deps.ts";
const optionalSdk = /^@foxworth\/(?:boundary|sigil)(?:\/|$)/;
const externals = [...cliNeverBundle, "node-av", "chokidar", "@resvg/resvg-js", /^@foxworth\/superimg(?:\/|$)/, /^@modelcontextprotocol\//];

const main: UserConfig = {
  platform: "node", format: ["esm"], dts: { resolve: true, entry: ["src/*.ts", "!src/plugins.ts", "!src/daemon.ts"] }, hash: false,
  outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
  entry: {
    "index": "src/index.ts",
    "source/advanced": "src/source-advanced.ts",
    "review/advanced": "src/review-advanced.ts",

    "arrangement": "src/arrangement.ts",
    "edit": "src/edit.ts",
    "baseline": "src/baseline.ts",

    "project": "src/project.ts",
    "project-tools": "src/project-tools.ts",
    "source": "src/source.ts",
    "review": "src/review.ts",
    "plate": "src/plate.ts",
    "cortex": "src/cortex.ts",
    "thumbnail": "src/thumbnail.ts",
    "narration": "src/narration.ts",
    "transcription": "src/transcription.ts",
    "media-preparation": "src/media-preparation.ts",
    "plugins": "src/plugins.ts",
    "plugin-authoring": "src/plugin-authoring.ts",
    "config": "src/config.ts",
    "daemon": "src/daemon.ts",
    "export": "src/export.ts",
    "takes": "src/takes.ts",
    "surface": "src/surface.ts"
  },
  plugins: [{
    name: "superimg-shared-runtime-kernel",
    resolveId: {
      order: "pre",
      handler(source) {
        if (source === "@superimg/core/runtime") return { id: "@foxworth/superimg/internal/runtime-kernel", external: true };
      },
    },
  }],
  deps: {
    alwaysBundle: cliAlwaysBundle,
    neverBundle: externals,
    // Direct Node config accepts plugin descriptors. Carry their structural
    // types so a plain Node application can check its config with no SDK installed.
    dts: {
      alwaysBundle: [...cliAlwaysBundle, optionalSdk],
      neverBundle: [
        ...externals.filter((rule) => typeof rule === "string" || !(rule.test("@foxworth/boundary") || rule.test("@foxworth/sigil"))),
        /^zod(?:\/|$)/,
      ],
    },
  },
  outputOptions: { chunkFileNames: "chunks/[name].js" },
};

export default defineConfig([
  main,
  {
    ...main,
    name: "sdk-types",
    entry: { daemon: "src/daemon.ts", plugins: "src/plugins.ts" },
    outDir: "dist/sdk-types",
    dts: { dtsOnly: true, resolve: true },
    // Keep the peer SDK's nominal identities when these integrations exchange
    // contracts, schema handles and registrations with the host application.
    deps: { alwaysBundle: cliAlwaysBundle, neverBundle: externals },
  },
]);
