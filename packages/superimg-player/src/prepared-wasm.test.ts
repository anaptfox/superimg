import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { bundleTemplate, compilePreparedScene } from "@superimg/core/bundler";
import { createNativeRuntime } from "@superimg/core";
import { PreparedWasmScene } from "./prepared-wasm.js";

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
const wasmPath = resolve(
  repoRoot,
  "packages/superimg-rust/target/wasm32-unknown-unknown/release/superimg_rust.wasm",
);
const launchCardPath = resolve(repoRoot, "examples/apple-swiftui-demo/scene/LaunchCard.media.ts");
const launchCardOptionsPath = resolve(
  repoRoot,
  "examples/apple-swiftui-demo/scene/LaunchCard.options.json",
);

describe("PreparedWasmScene (Web/Edge/Node Rust wasm32 parity)", () => {
  const hasWasm = existsSync(wasmPath);

  it.skipIf(!hasWasm)(
    "matches JS native runtime byte-for-byte across frames, live inputs, text, and events",
    async () => {
      const wasmBytes = readFileSync(wasmPath);
      const rawOptions = JSON.parse(readFileSync(launchCardOptionsPath, "utf8")) as {
        variants: Record<string, Record<string, unknown>>;
        fonts?: Array<{ path: string; family: string; weight?: number; style?: "normal" | "italic" }>;
        [key: string]: unknown;
      };
      const resolvedFonts = rawOptions.fonts?.map((f) => ({
        ...f,
        path: resolve(repoRoot, f.path),
      }));
      const program = await compilePreparedScene(launchCardPath, {
        ...rawOptions,
        fonts: resolvedFonts,
      } as Parameters<typeof compilePreparedScene>[1]);

      const scene = await PreparedWasmScene.load(wasmBytes, program);
      const programCode = await bundleTemplate(launchCardPath);
      const runtime = createNativeRuntime();
      const job = {
        width: 960,
        height: 540,
        fps: program.fps,
        totalFrames: program.frames,
        durationSeconds: program.frames / program.fps,
        animated: true,
        medium: "html" as const,
        data: {},
      };
      const runtimeFonts = resolvedFonts?.map(({ path, ...face }) => ({
        ...face,
        base64: readFileSync(path).toString("base64"),
      }));

      const { id } = runtime.loadArtifact({
        programCode,
        job,
        media: {},
        ...(runtimeFonts ? { fonts: runtimeFonts } : {}),
      });
      try {
        const activeState = {
          inputs: { speed: 1.3 },
          events: [{ frame: 30, trigger: "tap:cta" }],
          text: { headline: "Wasm Zero-JSON Parity" },
        };
        for (const ev of activeState.events) {
          runtime.fireTrigger(id, ev.trigger, ev.frame / program.fps);
        }
        scene.setState(activeState);

        for (const frameIndex of [0, 15, 30, 45, 90, 179]) {
          // 1. Zero-JSON stateful frame sampling in Wasm
          const wasmBin = scene.sampleFrameBinary(frameIndex);
          const wasmDecoded = scene.sampleFrame(frameIndex);

          // 2. Full request API produces identical bytes
          const fullBin = scene.sampleBinary({ frame: frameIndex, ...activeState });
          expect(Buffer.compare(Buffer.from(wasmBin), Buffer.from(fullBin))).toBe(0);

          // 3. Independent JS native runtime evaluation matches SIDL bytes byte-for-byte
          const jsBin = runtime.sampleArtifactBinary(id, {
            frame: frameIndex,
            seconds: frameIndex / program.fps,
            data: {
              ...rawOptions.variants.default,
              ...activeState.inputs,
              ...activeState.text,
            },
          });
          expect(Buffer.compare(Buffer.from(wasmBin), Buffer.from(jsBin))).toBe(0);

          // Sanity-check decoded display ops
          expect(wasmDecoded.width).toBe(960);
          expect(wasmDecoded.height).toBe(540);
          const headline = wasmDecoded.ops.find((op) => op.id === "headline");
          expect(headline?.kind).toBe("text");
          if (headline?.kind === "text") {
            expect(headline.lines.map((l) => l.text).join(" ")).toBe("Wasm Zero-JSON Parity");
          }
        }

        // Error boundaries: out-of-range frame & negative frame
        expect(() => scene.sampleFrame(-1)).toThrow(RangeError);
        expect(() => scene.sampleFrame(program.frames)).toThrow();
      } finally {
        runtime.disposeArtifact(id);
        scene.dispose();
      }

      // Calling after dispose throws cleanly
      expect(() => scene.sampleFrame(0)).toThrow(/disposed/i);
    },
    30_000,
  );
});
