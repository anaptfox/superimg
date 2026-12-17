import { makePlayer } from "./assemble.mjs";
// Run from this checkout after just build-render.
import { loadNodeMediaValue } from "../../../packages/superimg-node-public/dist/source.js";
import { openMovie } from "../../../packages/superimg-node-public/dist/review.js";
import {
  verify,
  planOutputs,
  exportMedia,
  inspectPixels,
  shutdown,
} from "@foxworth/superimg/runtime";
import { createPixelInspector } from "@foxworth/superimg/pixel";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const sharp = createRequire(
  new URL("../../../packages/superimg-node/package.json", import.meta.url),
)("sharp");
const output = resolve(process.env.SUPERIMG_PIXEL_OUTPUT || "output");
await mkdir(output, { recursive: true });
const save = (name, bytes) => writeFile(resolve(output, name), bytes);
const root = resolve(import.meta.dirname, "../../..");
const { value: film } = await loadNodeMediaValue(
  root,
  "examples/showcase/afterglow/afterglow.media.ts",
);
const plan = planOutputs(film, { format: "mp4" });
const id = "ocean";
const sample = (frame) => inspectPixels(film, { id, frame });
try {
  const checked = verify(plan, {
    pixels: {
      id,
      frames: { from: 264, until: 481 },
      unchanged: ["indices", "geometry"],
    },
  });
  const report = checked.results[0].report;
  console.log(
    "hold",
    report.pixels,
    report.findings.map((f) => f.code),
  );
  assert.equal(checked.ok, true);
  assert.equal(report.pixels.ok, true);
  assert.equal(report.pixels.observed, 217);
  assert.ok(report.pixels.paletteChanges > 90);
  const day = sample(264),
    night = sample(396);
  const viewer = createPixelInspector(day);
  const calf = viewer.region("calf");
  assert.ok(calf);
  const index = day.names.glint;
  assert.ok(
    day.colors[index].regions.includes("whale.eye") &&
      day.colors[index].regions.includes("boat.lantern"),
  );
  let hidden = 0;
  for (let i = 0; i < day.data.length; i++) {
    const n = day.data[i];
    if (n < 32) continue;
    assert.deepEqual(day.colors[n].rgba, day.colors[n % 32].rgba);
    if (night.colors[n].rgba.join() !== night.colors[n % 32].rgba.join())
      hidden++;
  }
  assert.ok(hidden > 1000);
  console.log("revealed cells", hidden);
  const negative = verify(plan, {
    pixels: { id, frames: [264, 396], unchanged: ["palette"] },
  });
  assert.equal(
    negative.results[0].report.pixels.firstMismatch.invariant,
    "palette",
  );
  const movement = verify(plan, {
    pixels: { id, frames: [264, 516], unchanged: ["indices"] },
  });
  assert.equal(
    movement.results[0].report.pixels.firstMismatch.invariant,
    "indices",
  );
  console.log("exporting");
  const bundle = await exportMedia(plan);
  try {
    const artifact = bundle.artifacts.find((a) => a.mimeType === "video/mp4");
    assert.ok(artifact);
    const bytes = new Uint8Array(
      await new Response(artifact.stream()).arrayBuffer(),
    );
    await save("Afterglow-II.mp4", bytes);
    const clock = { width: 1280, height: 720, totalFrames: 1008, fps: 24 };
    const movie = await openMovie({ kind: "bytes", bytes, clock });
    try {
      const observations = [];
      for (const frame of [
        24, 135, 230, 264, 332, 396, 460, 515, 567, 628, 680, 749, 799, 892,
        971,
      ]) {
        const shot = await movie.window({ from: frame, until: frame + 1 });
        assert.equal(shot.waveform.status, "available");
        const png = shot.frames[0].png;
        const raw = await sharp(png).removeAlpha().raw().toBuffer();
        const ocean = sample(frame),
          type = inspectPixels(film, { id: "type", frame });
        const expected = createPixelInspector(ocean).rgba(),
          top = createPixelInspector(type).rgba();
        let error = 0;
        for (let i = 0; i < 320 * 180; i++) {
          const at =
            3 * ((Math.floor(i / 320) * 4 + 2) * 1280 + (i % 320) * 4 + 2);
          const ref = top[i * 4 + 3] ? top : expected;
          for (let j = 0; j < 3; j++)
            error += Math.abs(raw[at + j] - ref[i * 4 + j]);
        }
        const mae = error / (320 * 180 * 3);
        console.log(frame, mae, shot.peaks[0]);
        assert.ok(mae < 12);
        observations.push({ frame, mae, peak: shot.peaks[0] });
        await save(frame + ".png", png);
      }
      assert.ok(observations.some((s) => s.peak > 0.05));
      await save(
        "verification.json",
        JSON.stringify(
          {
            clock,
            sha256: artifact.sha256,
            hidden,
            pixels: report.pixels,
            observations,
          },
          null,
          2,
        ),
      );
      await makePlayer(output, day);
    } finally {
      await movie.dispose();
    }
  } finally {
    await bundle.dispose();
  }
} finally {
  await shutdown();
}
