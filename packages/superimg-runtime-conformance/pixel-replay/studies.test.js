import { createHash } from "node:crypto";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { IndexedRaster } from "@foxworth/superimg/pixel";
import { studies, width, height, length, frames } from "./studies.js";

import { originals } from "./originals.js";

for (const study of studies) {
  test(study.name + " has deterministic seeks, loops, and palette-only changes", () => {
    const sampler = study.program.createSampler();
    const plane = new Uint8Array(length);
    const raster = new IndexedRaster(width, height);
    assert.throws(() => sampler.sampleInto(0, plane.subarray(1)), RangeError);
    assert.throws(() => sampler.sampleInto(0.5, plane), RangeError);
    const digest = createHash("sha256");
    const hashes = new Set();
    for (let i = 0; i < frames; i++) {
      sampler.sampleInto(i, plane);
      raster.update({ data: plane, palette: study.palettes[0] });
      digest.update(plane);
      hashes.add(plane.reduce((h, b) => Math.imul(16777619, h ^ b), 2166136261));
    }
    assert.equal(digest.digest("hex"), originals[study.name]);
    assert.equal(hashes.size, frames);
    const saved = plane.slice();
    const revision = raster.indexRevision;
    const rgba = raster.rgba().slice();
    raster.updatePalette(study.palettes[1]);
    assert.equal(raster.indexRevision, revision);
    assert.notDeepEqual(raster.rgba(), rgba);
    sampler.sampleInto(17, plane);
    sampler.sampleInto(frames - 1, plane);
    assert.deepEqual(plane, saved);
    plane.fill(255);
    study.program.createSampler().sampleInto(frames - 1, plane);
    assert.deepEqual(plane, saved);
    sampler.sampleInto(frames, plane);
    const loop = plane.slice();
    sampler.sampleInto(0, plane);
    assert.deepEqual(plane, loop);
  });
}
