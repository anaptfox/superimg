// Independently render each request through the JS native host and compare the
// complete wire format, including provenance, text layout and video timestamps.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeDisplayListBinary } from "../../superimg-stdlib/dist/tree/index.js";
import assert from "node:assert/strict";
import { bundleTemplate, compilePreparedScene } from "../../superimg-core/dist/bundler.js";
import { createNativeRuntime } from "../../superimg-core/dist/index.js";

const crate = fileURLToPath(new URL("../", import.meta.url));
const dir = process.argv[2] ? resolve(process.argv[2]) : mkdtempSync(join(tmpdir(), "superimg-parity-"));
let seed = 712;
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;

// Apply a camera to the original JS output in authored coordinates. Clips
// already live in world coordinates, masks and gradients remain local.
function fitFrame(frame, { width, height }, fit) {
  const scale = (fit === "cover" ? Math.max : Math.min)(width / frame.width, height / frame.height);
  const x = (width - frame.width * scale) / 2,
    y = (height - frame.height * scale) / 2;
  if (scale === 1 && x === 0 && y === 0) return frame;
  return {
    ...frame,
    width,
    height,
    ops: frame.ops.map((op) => {
      const { a, b, c, d, e, f } = op.matrix ?? { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
      return {
        ...op,
        matrix: {
          a: a * scale,
          b: b * scale,
          c: c * scale,
          d: d * scale,
          e: e * scale + x,
          f: f * scale + y,
        },
        clips: op.clips?.map((r) => ({
          x: r.x * scale + x,
          y: r.y * scale + y,
          width: r.width * scale,
          height: r.height * scale,
          radius: r.radius === undefined ? undefined : r.radius * scale,
        })),
      };
    }),
  };
}

async function check(label, path, width, height, options, requests) {
  const entry = resolve(crate, "../..", path);
  const fonts = options.fonts?.map(({ path, ...face }) => ({
    ...face,
    base64: readFileSync(path).toString("base64"),
  }));
  const program = await compilePreparedScene(entry, options);
  const file = (suffix) => join(dir, label + suffix);
  writeFileSync(file(".json"), JSON.stringify(program));
  writeFileSync(file(".requests.json"), JSON.stringify(requests));
  execFileSync(
    "cargo",
    [
      "run",
      "--locked",
      "--quiet",
      "--example",
      "sample",
      "--",
      file(".json"),
      file(".requests.json"),
      file(".bin"),
    ],
    { cwd: crate },
  );
  const output = readFileSync(file(".bin"));
  const runtime = createNativeRuntime();
  const { fps, frames } = program;
  const job = {
    width,
    height,
    fps,
    totalFrames: frames,
    durationSeconds: frames / fps,
    animated: true,
    medium: "html",
    data: {},
  };
  const programCode = await bundleTemplate(entry);
  const sessions = new Map();
  const reference = [];
  let cursor = 0;
  try {
    for (const [index, request] of requests.entries()) {
      const { variant, frame, inputs, events = [] } = request;
      const key = JSON.stringify(events);
      if (!sessions.has(key)) {
        const { id } = runtime.loadArtifact({ programCode, job, media: {}, fonts });
        sessions.set(key, id);
        for (const event of events) runtime.fireTrigger(id, event.trigger, event.frame / fps);
      }
      const sample = {
        frame,
        seconds: frame / fps,
        data: { ...options.variants[variant], ...inputs, ...request.text },
      };
      const ref =
        options.fit && request.viewport
          ? encodeDisplayListBinary(
              fitFrame(runtime.sampleArtifact(sessions.get(key), sample), request.viewport, options.fit),
            )
          : runtime.sampleArtifactBinary(sessions.get(key), { ...sample, ...request.viewport });
      if (process.argv[2]) {
        const length = Buffer.alloc(4);
        length.writeUInt32LE(ref.length);
        reference.push(length, Buffer.from(ref));
      }
      const size = output.readUInt32LE(cursor);
      cursor += 4;
      assert(
        output.subarray(cursor, cursor + size).equals(ref),
        label + " mismatch at " + index + " " + JSON.stringify(request),
      );
      cursor += size;
    }
    assert.equal(cursor, output.length);
    if (process.argv[2]) writeFileSync(file(".node.bin"), Buffer.concat(reference));
  } finally {
    for (const id of sessions.values()) runtime.disposeArtifact(id);
  }
  console.log(label, requests.length, "exact frames,", program.variants.length, "prepared variants");
}
try {
  await check(
    "pulse",
    "packages/superimg-runtime-conformance/src/fixtures/pulse.media.ts",
    64,
    16,
    {
      variants: { clock: { useInput: false }, input: { useInput: true } },
      inputs: { progress: { min: -1, max: 2, default: 0 } },
    },
    Array.from({ length: 200 }, (_, i) =>
      i < 61
        ? { variant: "clock", frame: i }
        : { variant: "input", frame: Math.floor(random() * 61), inputs: { progress: 3 * random() - 1 } },
    ),
  );

  await check(
    "copy",
    "packages/superimg-runtime-conformance/src/fixtures/prepared-copy.media.ts",
    480,
    320,
    { variants: { default: {} }, text: { title: "title", price: "price" } },
    [
      "Short",
      "Vegetable soup with bread and butter",
      "Lunch specials",
      "新しい 🥗 menu",
      "",
      "a b   c",
      Array.from({ length: 150 }, (_, i) => "longwordnumber" + i).join(" "),
    ].map((title, i) => ({
      variant: "default",
      frame: i,
      text: { title, price: i % 2 ? "$11.75" : title.slice(0, 10) },
    })),
  );
  const fonts = [400, 700].map((weight) => ({
    family: "Inter",
    weight,
    path: resolve(crate, "../superimg-core/assets/fonts/Inter-" + weight + ".ttf"),
  }));
  await check(
    "layout",
    "packages/superimg-runtime-conformance/src/fixtures/prepared-layout.media.ts",
    640,
    400,
    {
      reflow: true,
      fonts,
      variants: { default: {} },
      text: { title: "title", detail: "detail", price: "price" },
    },
    Array.from({ length: 48 }, (_, i) => ({
      frame: i % 12,
      variant: "default",
      viewport: { width: [320, 430, 640, 860][i % 4], height: 420 + (i % 3) * 80 },
      text: {
        title: [
          "Wildflowers",
          "WWW iii",
          "Fresh pears and apples from the orchard",
          "新しい 🥗 menu",
          "AV To",
          "",
        ][Math.floor(i / 4) % 6],
        detail: i % 2 ? "Saturday" : "Saturday and Sunday morning",
        price: "$" + (10 + i),
      },
    })),
  );
  await check(
    "lower",
    "examples/apple-swiftui-demo/scene/LowerThird.media.ts",
    720,
    405,
    {
      reflow: true,
      fonts,
      variants: { default: {} },
      text: { name: "speaker", title: "role" },
      inputs: { inset: { min: 8, max: 40, default: 24 } },
    },
    Array.from({ length: 480 }, (_, i) => {
      const variant = "default";
      if (i < 120) return { variant, frame: i };
      return {
        variant,
        frame: i < 360 ? i % 120 : (i * 43) % 120,
        viewport: { width: i < 240 ? 320 : i < 360 ? 720 : 320 + (i % 13) * 33, height: 420 },
        inputs: { inset: i < 360 ? 16 : 8 + (i % 33) },
        text: {
          name: i < 360 || i % 2 ? "Alexandra Rivera" : "Kai Lee",
          title: i < 360 || i % 3 ? "Director of Engineering, Acme Corp" : "Producer",
        },
      };
    }),
  );
  const card = JSON.parse(
    readFileSync(resolve(crate, "../../examples/apple-swiftui-demo/scene/LaunchCard.options.json"), "utf8"),
  );
  const { variants } = card;
  const histories = [[30, 108], [12, 19, 26, 75, 142, 150], []].map((seq) =>
    seq.map((frame, i) => ({
      frame,
      trigger: i % 2 ? "celebrate" : "tap:cta",
    })),
  );
  await check("card", "examples/apple-swiftui-demo/scene/LaunchCard.media.ts", 960, 540, card, [
    ...Array.from({ length: 616 }, (_, i) => ({
      variant: Object.keys(variants)[i < 180 ? 0 : i % 3],
      frame: i < 360 ? i % 180 : Math.floor(random() * 180),
      inputs: { speed: i < 180 ? 1 : i < 360 ? 0.25 + (2.25 * (i - 180)) / 179 : 0.25 + 2.25 * random() },
      ...(i % 5
        ? {
            text: {
              headline: [
                "Hello",
                "Rust 🦀",
                "headline",
                "A much longer title that needs several lines",
                "東京",
                "",
                "a  b",
                "Live text",
                "abc ".repeat(240),
              ][i % 9],
            },
          }
        : {}),
      events: histories[i < 180 ? 0 : i < 360 ? 1 : i % 3],
    })),
    ...Array.from({ length: 360 }, (_, i) => ({
      variant: i < 180 ? "default" : Object.keys(variants)[i % 3],
      frame: i % 180,
      events: histories[i < 180 ? 0 : 1],
      viewport:
        i < 180
          ? { width: 640, height: 480 }
          : [
              { width: 390, height: 844 },
              { width: 1200, height: 480 },
              { width: 960, height: 540 },
              { width: 853, height: 480 },
            ][i % 4],
      ...(i >= 180
        ? {
            text: { headline: i % 2 ? "Live" : "A longer headline on a resized canvas" },
            inputs: { speed: 1.37 },
          }
        : {}),
    })),
  ]);
  await check(
    "cover",
    "examples/apple-swiftui-demo/scene/LaunchCard.media.ts",
    960,
    540,
    { ...card, fit: "cover", variants: { default: {} } },
    Array.from({ length: 36 }, (_, i) => ({
      variant: "default",
      frame: i * 5,
      viewport: { width: 500 + i, height: 420 },
      events: histories[0],
    })),
  );
  await check(
    "transforms",
    "packages/superimg-runtime-conformance/src/fixtures/prepared-transforms.media.ts",
    640,
    360,
    { reflow: true, fonts, variants: { default: {} }, text: { label: "label" } },
    Array.from({ length: 120 }, (_, i) => ({
      variant: "default",
      frame: i % 30,
      ...(i < 30
        ? {}
        : {
            viewport: { width: [320, 427, 640][i % 3], height: 380 },
            text: { label: i % 2 ? "Live" : "A headline that wraps over multiple lines" },
          }),
    })),
  );
} finally {
  if (!process.argv[2]) rmSync(dir, { recursive: true, force: true });
}
