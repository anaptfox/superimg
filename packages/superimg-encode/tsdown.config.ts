import { defineConfig } from "tsdown";
import { libraryDefaults } from "@superimg/build-config/tsdown";

export default defineConfig({
  ...libraryDefaults,
  entry: ["src/index.ts", "src/sharp-still-encoder.ts", "src/node-encoder.ts", "src/ffmpeg-gif-encoder.ts"],
  outputOptions: { chunkFileNames: "chunks/[name].js" },
});
