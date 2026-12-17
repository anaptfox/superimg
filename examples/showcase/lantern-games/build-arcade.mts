import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { build } from "vite";
import { catalog } from "./catalog";

const source = import.meta.dirname;
const output = resolve(source, "output");
const movies = Object.fromEntries(await Promise.all(catalog.map(async ({ slug }) => {
  const file = join(output, slug, slug + ".export/media/768x432.mp4");
  return [slug, "data:video/mp4;base64," + (await readFile(file)).toString("base64")];
})));
const result = await build({
  root: source,
  configFile: false,
  publicDir: false,
  build: {
    write: false,
    target: "es2022",
    lib: { entry: join(source, "arcade.ts"), name: "LanternArcade", formats: ["iife"] },
  },
});
const bundle = Array.isArray(result) ? result[0] : result;
if (!bundle || !("output" in bundle)) throw new Error("Expected an offline application bundle");
const script = bundle.output.find(item => item.type === "chunk" && item.isEntry);
if (!script || script.type !== "chunk") throw new Error("Missing arcade entry");
const html = (await readFile(join(source, "arcade.html"), "utf8"))
  .replace("MOVIES_HERE", () => JSON.stringify(movies))
  .replace("ARCADE_HERE", () => script.code.replace(/<\/script/gi, "<\\/script"));
await writeFile(join(output, "index.html"), html);
console.log(join(output, "index.html"));
