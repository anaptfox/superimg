// Standalone reference data for browser, Apple and export conformance.
// Refresh deliberately with YGG_ROOT=/path/to/ygg node native-pixels/traces.mjs --write
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { gameTraces } from "./fixture.mjs";

const fixture = new URL("../src/fixtures/pixel-traces.json", import.meta.url);

// Explicit heat diffusion with a cold boundary and two pulsed sources.
// Fixed-point temperatures make the five palette bands reproducible.
function diffusion() {
  const width = 24, height = 18;
  let heat = new Uint16Array(width * height);
  return Array.from({ length: 48 }, (_, tick) => {
    const next = new Uint16Array(heat.length);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        next[i] = (4 * heat[i] + heat[i-1] + heat[i+1] + heat[i-width] + heat[i+width]) >> 3;
      }
    }
    if (tick < 17) next[6 * width + 7] = 4096;
    if (tick >= 11 && tick < 36) next[11 * width + 16] = 4096;
    heat = next;
    return Buffer.from(Array.from(heat, t => t < 16 ? 0 : t < 80 ? 4 : t < 320 ? 1 : t < 1024 ? 3 : 2)).toString("base64");
  });
}

export async function verifiedTraces(root) {
  const traces = JSON.parse(readFileSync(fixture, "utf8"));
  const { catch: catcher, snake } = root ? await gameTraces(root) : traces;
  assert.deepEqual(traces, { catch: catcher, snake, diffusion: diffusion() });
  for (const [key, count] of Object.entries({ catch: 51, snake: 62, diffusion: 48 })) {
    assert.equal(traces[key].length, count);
    assert.ok(new Set(traces[key]).size > 20);
    for (const sample of traces[key]) {
      const bytes = Buffer.from(sample, "base64");
      assert.equal(bytes.length, 24 * 18);
      assert.ok(bytes.every(index => index < 5));
    }
  }
  return traces;
}

if (import.meta.main) {
  if (process.argv.includes("--write")) {
    assert.ok(process.env.YGG_ROOT, "Set YGG_ROOT to regenerate game traces");
    const games = await gameTraces(process.env.YGG_ROOT);
    writeFileSync(fixture, JSON.stringify({ ...games, diffusion: diffusion() }, null, 2) + "\n");
  }
  await verifiedTraces(process.env.YGG_ROOT);
}
