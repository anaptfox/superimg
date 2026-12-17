// Built consumer. Exercise the public packages and the actual CLI publication receipt.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { loadNodeMediaValue } from "@foxworth/superimg-node/source";
import { openMovie } from "@foxworth/superimg-node/review";
import { assertEdit } from "@foxworth/superimg/testing";
import { checkEdit, planOutputs, diffTrajectories } from "@foxworth/superimg/runtime";

const cli = resolve(import.meta.dirname, "../superimg-cli/dist/cli.js");
async function checkSpeaker() {
  const root = resolve(import.meta.dirname, "../.."),
    path = "examples/events/speaker-expand/speaker-expand.media.ts";
  const original = await readFile(join(root, path), "utf8");
  const needle = 'stroke: "rgba(255,255,255,0.16)"';
  assert.equal(original.split(needle).length, 2);
  const editions = ["landscape", "square", "story"];
  const plan = async (source) =>
    planOutputs((await loadNodeMediaValue(root, path, { overrides: { [path]: source } })).value, {
      editions,
    });
  const baseline = await plan(original);
  assert.deepEqual(
    baseline.targets.map((t) => t.editionId),
    editions,
  );

  const check = async (replacement) => {
    const edited = await plan(original.replace(needle, "stroke: " + replacement));
    const report = checkEdit(baseline, edited, {
      frames: "all",
      target: { id: "chevron-1-12" },
      expect(op) {
        if (op.kind !== "path" || !op.stroke) throw new Error("expected path with stroke");
        return { ...op, stroke: { ...op.stroke, color: "#ff3344" } };
      },
    });

    return report;
  };
  const isolated = await check('dir === 1 && i === 12 ? "#ff3344" : "rgba(255,255,255,0.16)"');
  assertEdit(isolated);
  assert.equal(isolated.observed, 1080);
  assert.equal(isolated.expectedChanges, 582);
  const broad = await check('"#ff3344"');
  assert.equal(broad.status, "fail");
  assert.equal(broad.firstMismatch.frame, 1);
  assert.equal(broad.firstMismatch.id, "chevron--1-0");

  console.log(
    JSON.stringify({
      speakerFrames: isolated.observed,
      expectedChanges: isolated.expectedChanges,
      broadMismatch: broad.firstMismatch.id,
    }),
  );
}
await checkSpeaker();
const root = await mkdtemp(join(tmpdir(), "superimg-revision-"));
const size = { width: 160, height: 90 };

function click(frame) {
  const rate = 48000,
    count = (rate * 3) / 4;
  const bytes = Buffer.alloc(count * 2 + 44);
  bytes.write("RIFF");
  bytes.writeUInt32LE(count * 2 + 36, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < 1440; i++) {
    const sample = Math.round(21500 * Math.sin((2 * Math.PI * 1300 * i) / rate) * Math.exp(-i / 440));
    bytes.writeInt16LE(sample, 44 + 2 * ((frame * rate) / 60 + i));
  }
  return bytes;
}

async function render(name, flash, onset) {
  await writeFile(join(root, name + ".wav"), click(onset));
  const file = name + ".media.ts";
  await writeFile(
    join(root, file),
    `import { video, Frame, Fill } from "@foxworth/superimg";
export default video({
  size: { width: 160, height: 90 }, duration: "45f", fps: 60,
  audio: { id: "click", role: "sfx", src: "./${name}.wav", duration: "0.75s" },
  editions: { landscape: { size: { width: 160, height: 90 }, render(ctx) {
    return Frame({ width: 160, height: 90 },
      Fill({ color: "#101820" }),
      Frame({ id: "badge", entity: "badge", x: 10, y: 10, width: 30, height: 20,
        fill: ${flash} && ctx.time.frame === 37 ? "#ff3333" : "#4488ff" }),
      Frame({ entity: "lamp", x: 100, y: 45, width: 25, height: 25 },
        Fill({ color: ctx.time.frame >= 30 ? "#00dd55" : "#444444" })))
  } } },
  render: () => Frame({ width: 160, height: 90, fill: "#fff" }),
});`,
  );
  const output = execFileSync(
    process.execPath,
    [cli, "export", file, "--for", "160x90.mp4", "--edition", "landscape", "--review", "--json"],
    { cwd: root, stdio: "pipe", timeout: 120000, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
  );
  const receipt = JSON.parse(output);
  assert.equal(receipt.manifest.renditions[0].coordinates.editionId, "landscape");
  assert.equal(receipt.review.technical, "pass");
  assert.match(receipt.review.mediaBundleHash, /^[a-f0-9]{64}$/);
  assert.equal(receipt.review.visual, "unreviewed");
  const loaded = await loadNodeMediaValue(root, file);
  const cut = await openMovie(receipt);
  try {
    const w = await cut.window({ from: 24, until: 43 });
    assert.equal(w.sha256, receipt.manifest.renditions[0].sha256);
    assert.deepEqual(
      w.frames.map((f) => f.frame),
      Array.from({ length: 19 }, (_, i) => i + 24),
    );
    assert.equal(w.waveform.status, "available");
    assert.equal(24 + w.peaks.findIndex((p) => p > 0.15), onset);
    const flashes = [],
      green = [];
    for (const { frame, png } of w.frames) {
      const pixels = await sharp(png).removeAlpha().raw().toBuffer();
      if (pixels[3 * (20 * size.width + 25)] > 210) flashes.push(frame);
      if (pixels[3 * (56 * size.width + 112) + 1] > 180) green.push(frame);
    }
    assert.deepEqual(flashes, flash ? [37] : []);
    assert.equal(green[0], 30);
    const point = { frame: 37, x: 25, y: 20 };
    const location = await cut.locate(point, loaded);
    assert.equal(location.status, "candidate", JSON.stringify(location));
    assert.equal(location.match.entity, "badge");
    assert.equal(location.match.origin, undefined);
    assert.equal(location.match.site?.file, file);
    assert.equal(location.match.site?.line, 8);
    const packet = JSON.parse(await readFile(receipt.review.selectionPath, "utf8"));
    const bytes = await readFile(packet.delivery.path);
    const raw = await openMovie({ kind: "bytes", bytes, clock: cut.clock });
    try {
      const exact = await raw.window({ from: 37, until: 38 });
      assert.deepEqual(exact.frames[0].png, w.frames[13].png);
      assert.equal("locate" in raw, false);
    } finally {
      await raw.dispose();
    }
    console.log(JSON.stringify({ name, sha256: cut.sha256, flashes, onset, site: location.match.site }));
    return { receipt, loaded };
  } finally {
    await cut.dispose();
  }
}

try {
  await writeFile(join(root, "package.json"), '{"type":"module"}');
  const baseline = await render("base", false, 30);
  const altered = await render("revision", true, 36);
  const comparison = diffTrajectories(baseline.loaded.value, altered.loaded.value, {
    edition: "landscape",
    times: [37 / 60],
  });
  assert.equal(comparison.status, "unchanged-at-samples");
  assert.equal(comparison.scope.fields.includes("color"), false);
  for (const side of [comparison.before, comparison.after]) {
    assert.ok(side.trajectories.some(track => track.entity === "badge" && track.samples[0].frame === 37));
  }
  const movie = await openMovie(altered.receipt);
  try {
    const stale = await movie.locate({ frame: 37, x: 25, y: 20 }, baseline.loaded);
    assert.equal(stale.status, "unknown");
  } finally {
    await movie.dispose();
  }

  // A separate drawing-only revision should not change the underlying sound.
  const original = await readFile(join(root, "base.media.ts"), "utf8");
  const prepare = async (source) =>
    planOutputs(
      (
        await loadNodeMediaValue(root, "base.media.ts", {
          overrides: { "base.media.ts": source },
        })
      ).value,
      { editions: ["landscape"] },
    );
  const before = planOutputs(baseline.loaded.value, { editions: ["landscape"] });
  const edit = {
    frames: "all",
    target: { id: "badge" },
    expect: (op) => ({ ...op, bounds: { ...op.bounds, x: op.bounds.x + 8 } }),
  };
  const moved = original.replace("x: 10,", "x: 18,");
  const after = await prepare(moved);
  const precise = checkEdit(before, after, edit);
  assert.equal(precise.status, "pass", JSON.stringify(precise));
  assertEdit(precise);
  assert.equal(precise.expectedChanges, 45);
  const collateral = checkEdit(before, await prepare(moved.replace("#00dd55", "#cc3377")), edit);
  assert.equal(collateral.status, "fail", JSON.stringify(collateral));
  assert.equal(collateral.firstMismatch.frame, 30);
  assert.throws(() => assertEdit(collateral), /frame 30.*fill.color/);
  const gap = checkEdit(before, after, { ...edit, target: { id: "absent" } });
  assert.equal(gap.status, "incomplete");
  assert.throws(() => assertEdit(gap), /incomplete/);
  assert.equal(gap.firstGap.code, "missing-target");
  console.log(
    JSON.stringify({
      observed: precise.observed,
      collateral: collateral.firstMismatch,
      gap: gap.firstGap.code,
    }),
  );
} finally {
  await rm(root, { recursive: true, force: true });
}
