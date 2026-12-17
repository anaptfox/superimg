// Repository driver for the Node-only compiler. Build the render stack first.
import { readFile, writeFile } from "node:fs/promises";
import { compilePreparedScene } from "../superimg-core/dist/bundler.js";

const [entry, config] = process.argv.slice(2);
if (!entry) throw new Error("Usage: node compile.mjs scene.media.ts [options.json]");
const options = config ? JSON.parse(await readFile(config, "utf8")) : {};
const program = await compilePreparedScene(entry, options);
const output = entry.replace(/\.media\.ts$/, "") + ".prepared.json";
await writeFile(output, JSON.stringify(program), { flag: "wx" });
console.log(output);
