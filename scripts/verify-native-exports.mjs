// Exercise the public Node painter too. Compiling a display list alone cannot
// catch invalid SVG, failed font resolution, or a rasterizer trap.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseDuration } from "../packages/superimg-core/dist/index.js";
import { loadNodeMediaValue } from "../packages/superimg-node/dist/source.js";
import { init, render } from "../packages/superimg/dist/runtime.node.js";

const root = resolve(import.meta.dirname, "../examples");
const catalog = JSON.parse(await readFile(join(root, "_templates.json"), "utf8"));
// No implicit fallback. A newly introduced Html leaf must fail the native run.
const html = new Set(["chatgpt", "claude", "claude-code", "grok-build", "imessage"]);
const selected = process.argv.slice(2);
const ids = selected.length ? selected : Object.keys(catalog);
const native = await init();
let boxes;
let passed = 0;
try {
  for (const id of ids) {
    try {
      assert(Object.hasOwn(catalog, id), `Unknown example ${id}`);
      const { category, directory = id } = catalog[id];
      const { value } = await loadNodeMediaValue(root, join(category, directory, id + ".media.ts"));
      if (html.has(id) && !boxes) {
        const { blitz } = await import("../packages/superimg-blitz/dist/index.js");
        boxes = await init({ htmlSurface: blitz() });
      }
      const { fps = 30, duration } = value.config ?? {};
      const at = value.animated ? parseDuration(duration, "duration", fps) / 2 : undefined;
      const result = await render(value, {
        runtime: html.has(id) ? boxes : native,
        as: "png",
        ...(at === undefined ? {} : { at }),
        encoding: { capture: { dpr: 1 } },
      });
      const bytes = Buffer.from(await result.bytes());
      assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
      assert(bytes.readUInt32BE(16) > 0 && bytes.readUInt32BE(20) > 0);
      console.log("PASS", id, html.has(id) ? "blitz" : "native", bytes.length);
      passed++;
    } catch (error) {
      console.error("FAIL", id, error.message, error.details ?? "");
      process.exitCode = 1;
    }
  }
} finally {
  await Promise.all([native.dispose(), boxes?.dispose()]);
}
console.log(`Painted ${passed}/${ids.length} examples`);
