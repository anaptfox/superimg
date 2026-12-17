// Bundle a local, offline demo without a dev server or external game dependencies.
import { build } from "vite";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const root = import.meta.dirname;
const out = resolve(process.env.SUPERIMG_PIXEL_OUTPUT || join(root, "../dist/replays"));
for (const [entry, template, output] of [
  ["replay.js", "index.html", "replays.html"],
  ["gallery.js", "gallery.html", "gallery.html"],
]) {
  const result = await build({
    root, configFile: false,
    build: {
      write: false,
      lib: { entry: join(root, entry), formats: ["iife"], name: "PixelReplay" },
    },
  });
  const chunks = [result].flat().flatMap(bundle => bundle.output);
  if (chunks.length !== 1 || chunks[0].type !== "chunk") throw new Error("Replay must be a single bundle");
  const html = await readFile(join(root, template), "utf8");
  const script = chunks[0].code.replace(/<\/script/gi, "<\\/script");
  await mkdir(out, { recursive: true });
  await writeFile(join(out, output), html.replace(`<script type="module" src="./${entry}"></script>`, () => "<script>" + script + "</script>"));
}
