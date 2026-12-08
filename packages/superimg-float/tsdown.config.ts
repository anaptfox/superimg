import { defineConfig } from "tsdown";
import { libraryDefaults } from "@superimg/build-config/tsdown";

export default defineConfig({
  ...libraryDefaults,
  entry: {
    index: "src/index.ts",
    testing: "src/testing.ts",
  },
  deps: {
    neverBundle: [/^@foxworth\/boundary(?:\/|$)/],
  },
});
