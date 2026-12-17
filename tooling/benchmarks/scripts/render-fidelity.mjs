#!/usr/bin/env node
// Run after `just build-render`. These 24-frame measurements exercise native
// SVG rasterization, intermediate conversion and encoding.
import { readdir, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { cpus, totalmem } from "node:os";
import { join, resolve } from "node:path";
import { createBenchmarkRun, summarize as summary } from "./run-support.mjs";
import { performance } from "node:perf_hooks";
import { rasterize } from "../../../packages/superimg-core/dist/rendering/resvg-rasterizer.node.js";
import { createNodeEncoder } from "../../../packages/superimg-encode/dist/index.js";
import { resolveCaptureDefaults } from "../../../packages/superimg-types/dist/index.js";

const packageRoot = resolve(import.meta.dirname, "..");
const repoRoot = resolve(packageRoot, "../..");
const run = await createBenchmarkRun({ kind: "render-fidelity", packageRoot, repoRoot, harness: new URL(import.meta.url), workload: { frames: 24, fps: 30, measurement: "descriptive capture/encode stages; no CI timing gate" }, buildPaths: (await readdir(join(repoRoot, "packages"))).map(name => `packages/${name}/dist`) });
const directory = run.directory;
try {
const frames = 24;
const fps = 30;
const clock = () => performance.now();

function scene(w, h, i) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <linearGradient id="sky" x2="100%" y2="46%"><stop stop-color="#020617"/><stop offset="1" stop-color="#344766"/></linearGradient>
      <pattern id="lines" width="2" height="2" patternUnits="userSpaceOnUse"><rect width="2" height="2" fill="blue"/><rect width="1" height="2" fill="red"/></pattern>
    </defs>
    <rect width="100%" height="100%" fill="url(#sky)"/>
    <text x="5%" y="19%" font-family="Arial" font-size="${w / 24}" font-weight="bold" fill="white">SuperImg / render fidelity</text>
    <text x="5%" y="29%" font-family="Arial" font-size="${w / 75}" fill="#8cc8ff">Fine text, colored edges, curves and gradients — frame ${i}</text>
    <path d="M ${w * .05} ${h * .68} C ${w * .25} ${h * .23}, ${w * .42} ${h * .97}, ${w * .76} ${h * .44}" fill="none" stroke="#ff477d" stroke-width="2"/><circle cx="${w * .78 + i * 3}" cy="${h * .48}" r="${h * .18}" fill="#28d7bb"/>
    <rect x="5%" y="80%" width="45%" height="6%" fill="url(#lines)"/>
  </svg>`;
}

const scenarios = [
  { name: "1080-jpeg95", width: 1920, height: 1080, capture: { intermediate: "jpeg", jpegQuality: 95 } },
  { name: "1080-png", width: 1920, height: 1080, capture: { intermediate: "png" } },
  { name: "4k-png", width: 3840, height: 2160, capture: { intermediate: "png" } },
  { name: "4k-jpeg95", width: 3840, height: 2160, capture: { intermediate: "jpeg", jpegQuality: 95 } },
  { name: "1080-dpr2-css-png", width: 1920, height: 1080, capture: { intermediate: "png", dpr: 2, scale: "css" } },
  { name: "1080-dpr2-device-png", width: 1920, height: 1080, capture: { intermediate: "png", dpr: 2, scale: "device" } },
];
const results = {
  environment: { node: process.version, cpu: cpus()[0].model, cores: cpus().length, ramGiB: totalmem() / 2 ** 30 },
  frames, fps, directory, scenarios: [],
};
  for (const scenario of scenarios) {
    const encoding = { format: "mp4", video: { codec: "avc", quality: "very-high", latencyMode: "quality" }, capture: scenario.capture };
    const capture = resolveCaptureDefaults("mp4", scenario.capture, false);
    const encoder = createNodeEncoder("mp4");
    const row = { ...scenario, captureMs: [], encodeAddMs: [], capturedBytes: 0 };
    const started = clock();
    try {
      await encoder.init({ width: scenario.width, height: scenario.height, fps, encoding, durationSeconds: frames / fps });
      for (let i = 0; i < frames; i++) {
        const svg = scene(scenario.width, scenario.height, i);
        let before = clock();
        let pixels = Buffer.from(await rasterize(svg, { width: scenario.width * capture.dpr, height: scenario.height * capture.dpr }));
        if (capture.dpr !== 1 && capture.scale === "css") pixels = await sharp(pixels).resize(scenario.width, scenario.height).png().toBuffer();
        if (capture.intermediate === "jpeg") pixels = await sharp(pixels).jpeg({ quality: capture.jpegQuality }).toBuffer();
        row.captureMs.push(clock() - before);
        row.capturedBytes += pixels.length;
        if (i === 0) {
          const metadata = await sharp(pixels).metadata();
          row.captureMetadata = { width: metadata.width, height: metadata.height, depth: metadata.depth, channels: metadata.channels };
          await writeFile(join(directory, `${scenario.name}.${capture.intermediate === "png" ? "png" : "jpg"}`), pixels);
        }
        before = clock();
        await encoder.addFrame(pixels, i / fps);
        row.encodeAddMs.push(clock() - before);
      }
      const before = clock();
      const bytes = await encoder.finalize();
      row.finalizeMs = clock() - before;
      row.outputBytes = bytes.length;
      await writeFile(join(directory, `${scenario.name}.mp4`), bytes);
    } finally {
      await encoder.dispose();
    }
    row.elapsedMs = clock() - started;
    row.captureSummary = summary(row.captureMs.slice(1));
    row.encodeAddSummary = summary(row.encodeAddMs.slice(1));
    results.scenarios.push(row);
    await run.checkpoint(results);
    await writeFile(join(directory, "benchmark.json"), JSON.stringify(results, null, 2));
    console.log(JSON.stringify({ ...row, captureMs: undefined, encodeAddMs: undefined }));
  }

console.log(`Report: ${join(directory, "benchmark.json")}`);

await run.complete(results);
} catch (error) { await run.fail(error); throw error; }
