import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { build } from "vite";
import { Frame, RasterSurface } from "@foxworth/superimg";
import { lowerDisplayList, encodeDisplayListBinary } from "@foxworth/superimg/display-list";
import { studies, width, height, length, frames } from "./studies.js";

const out = resolve(process.env.SUPERIMG_PIXEL_OUTPUT || join(import.meta.dirname, "../dist/studies"));
await mkdir(out, { recursive: true });
const size = { width: width * 3, height: height * 3 };
const frame = lowerDisplayList(Frame(size, RasterSurface({
  source: "study", entity: "study", width, height, cell: 3,
})), { ...size, strict: true });
assert.equal(frame.ops.length, 1);
assert.equal(frame.ops[0].asset, "study");
assert.equal(frame.ops[0].pixelArt, true);
await writeFile(join(out, "study.sidl"), encodeDisplayListBinary(frame));

const ids = ["headland", "spiral", "trefoil"];
assert.deepEqual(studies.map(s => s.name), ["Headland", "Spiral arms", "Trefoil"]);
for (const [i, { program }] of studies.entries()) {
  const sampler = program.createSampler();
  const bytes = new Uint8Array(1024 + frames * length);
  assert.equal(program.palette.length, 1024);
  bytes.set(program.palette);
  for (let f = 0; f < frames; f++) {
    const start = 1024 + f * length;
    sampler.sampleInto(f, bytes.subarray(start, start + length));
  }
  await writeFile(join(out, ids[i] + ".bin"), bytes);
}

const result = await build({
  root: import.meta.dirname, configFile: false,
  build: {
    write: false, target: "es2022",
    lib: { entry: "ipad/bridge.js", formats: ["iife"], name: "PixelStudies" },
  },
});
const chunks = [result].flat().flatMap(bundle => bundle.output);
assert.equal(chunks.length, 1);
assert.equal(chunks[0].type, "chunk");
await writeFile(join(out, "studies.js"), chunks[0].code);
console.log("Generated native studies and reference planes in", out);
