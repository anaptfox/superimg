import { defineConfig } from "tsdown";
import { libraryDefaults } from "@superimg/build-config/tsdown";

export default defineConfig({
  ...libraryDefaults,
  entry: ["src/index.ts"],
  outDir: "dist",
  dts: { resolve: true },
  deps: {
    neverBundle: [/pkg\/superimg_blitz\.js$/],
  },
});
