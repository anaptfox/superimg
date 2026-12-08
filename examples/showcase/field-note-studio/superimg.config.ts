import { defineConfig } from "@superimg/node/config";
import { fieldNoteLib } from "./field-note-lib.ts";

export default defineConfig({
  libs: [fieldNoteLib],
  defaults: {
    width: 1280,
    height: 720,
    fps: 30,
  },
});
