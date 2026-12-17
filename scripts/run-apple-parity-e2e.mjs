#!/usr/bin/env node
//! Cross-OS Node (resvg) <-> Apple (CoreGraphics + Metal + Zero-JS) Pixel-Parity E2E Runner.
//!
//! 1. Compiles all 6 golden fixtures via `superimg compile --target native` (with `--swift-out` & `--zero-js`).
//! 2. Type-checks generated Swift `Inputs` bindings with `swiftc -typecheck`.
//! 3. Renders each fixture via SuperImg CLI (resvg) AND `SuperImgNativeRenderCLI` (CG + Metal + Zero-JS).
//! 4. Computes exact 11x11 windowed SSIM across Node <-> Apple CG, Apple CG <-> Metal, and Zero-JS <-> JSC.

import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");
const CLI_PATH = join(REPO_ROOT, "packages/superimg-cli/dist/cli.js");
const SWIFT_PKG_DIR = join(REPO_ROOT, "packages/superimg-swift");
const FIXTURES_DIR = join(REPO_ROOT, "tests/native-e2e/fixtures");

const FIXTURES = [
  {
    name: "01-layout-typography",
    file: "01-layout-typography.media.ts",
    times: [0, 0.5],
    minNodeAppleSsim: 0.96,
  },
  {
    name: "02-vectors-trim-feather",
    file: "02-vectors-trim-feather.media.ts",
    times: [0, 0.5],
    minNodeAppleSsim: 0.95,
  },
  {
    name: "03-masks-shadows",
    file: "03-masks-shadows.media.ts",
    times: [0],
    minNodeAppleSsim: 0.95,
  },
  {
    name: "04-interactive-state-machine",
    file: "04-interactive-state-machine.media.ts",
    times: [0, 0.5],
    swiftCodegen: true,
    minNodeAppleSsim: 0.96,
  },
  {
    name: "05-zero-js-micro-motion",
    file: "05-zero-js-micro-motion.media.ts",
    times: [0, 0.5],
    zeroJs: true,
    minNodeAppleSsim: 0.985,
  },
  {
    name: "06-canvas-composite",
    file: "06-canvas-composite.media.ts",
    times: [0, 0.5],
    minNodeAppleSsim: 0.985,
  },
];

function runChecked(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    ...opts,
  });
  if (res.status !== 0) {
    throw new Error(
      `Command failed (${res.status}): ${cmd} ${args.join(" ")}\nSTDOUT:\n${res.stdout ?? ""}\nSTDERR:\n${res.stderr ?? ""}`,
    );
  }
  return res.stdout ?? "";
}

function findNativeRenderCli() {
  const binPath = runChecked("swift", ["build", "--show-bin-path"], { cwd: SWIFT_PKG_DIR }).trim();
  const exe = join(binPath, "SuperImgNativeRenderCLI");
  if (!existsSync(exe)) {
    console.log("Building SuperImgNativeRenderCLI...");
    runChecked("swift", ["build", "--product", "SuperImgNativeRenderCLI"], { cwd: SWIFT_PKG_DIR, stdio: "inherit" });
  }
  return exe;
}

const sharp = createRequire(join(REPO_ROOT, "packages/superimg-node/package.json"))("sharp");

async function computeSsimMetrics(pngPathA, pngPathB) {
  const load = path => sharp(path).toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const [a, b] = await Promise.all([load(pngPathA), load(pngPathB)]);
  const { width: w, height: h } = a.info;
  if (w !== b.info.width || h !== b.info.height) {
    return { ssim: 0, mae: 255, widthA: w, heightA: h, widthB: b.info.width, heightB: b.info.height };
  }
  const dA = a.data;
  const dB = b.data;
  // Grayscale luminance array + RGB MAE
  const lumA = new Float64Array(w * h);
  const lumB = new Float64Array(w * h);
  let absSum = 0;
  for (let i = 0, p = 0; i < dA.length; i += 4, p++) {
    lumA[p] = 0.299 * dA[i] + 0.587 * dA[i + 1] + 0.114 * dA[i + 2];
    lumB[p] = 0.299 * dB[i] + 0.587 * dB[i + 1] + 0.114 * dB[i + 2];
    absSum += Math.abs(dA[i] - dB[i]) + Math.abs(dA[i + 1] - dB[i + 1]) + Math.abs(dA[i + 2] - dB[i + 2]);
  }
  const mae = absSum / (w * h * 3);

  // Standard Wang et al. (2004) 11x11 Gaussian-weighted SSIM (sigma = 1.5, L = 255)
  const C1 = (0.01 * 255) ** 2;
  const C2 = (0.03 * 255) ** 2;
  const rad = 5;
  const kSize = rad * 2 + 1;
  const weights = new Float64Array(kSize * kSize);
  let wSum = 0;
  for (let dy = -rad; dy <= rad; dy++) {
    for (let dx = -rad; dx <= rad; dx++) {
      const val = Math.exp(-(dx * dx + dy * dy) / (2 * 1.5 * 1.5));
      weights[(dy + rad) * kSize + (dx + rad)] = val;
      wSum += val;
    }
  }
  for (let i = 0; i < weights.length; i++) weights[i] /= wSum;

  let ssimSum = 0;
  let winCount = 0;
  const stride = 2;
  for (let y = rad; y < h - rad; y += stride) {
    for (let x = rad; x < w - rad; x += stride) {
      let meanA = 0;
      let meanB = 0;
      for (let dy = -rad; dy <= rad; dy++) {
        const row = (y + dy) * w + x;
        const wRow = (dy + rad) * kSize + rad;
        for (let dx = -rad; dx <= rad; dx++) {
          const wt = weights[wRow + dx];
          meanA += lumA[row + dx] * wt;
          meanB += lumB[row + dx] * wt;
        }
      }
      let varA = 0;
      let varB = 0;
      let cov = 0;
      for (let dy = -rad; dy <= rad; dy++) {
        const row = (y + dy) * w + x;
        const wRow = (dy + rad) * kSize + rad;
        for (let dx = -rad; dx <= rad; dx++) {
          const wt = weights[wRow + dx];
          const da = lumA[row + dx] - meanA;
          const db = lumB[row + dx] - meanB;
          varA += wt * da * da;
          varB += wt * db * db;
          cov += wt * da * db;
        }
      }
      const num = (2 * meanA * meanB + C1) * (2 * cov + C2);
      const den = (meanA * meanA + meanB * meanB + C1) * (varA + varB + C2);
      ssimSum += num / den;
      winCount++;
    }
  }
  return { ssim: winCount > 0 ? ssimSum / winCount : 0, mae };
}

async function main() {
  if (!existsSync(CLI_PATH)) {
    throw new Error(`CLI not built at ${CLI_PATH}. Run 'just build-render' first.`);
  }
  const nativeCli = findNativeRenderCli();
  const workDir = await mkdtemp(join(tmpdir(), "superimg-apple-parity-"));
  const keepTmp = process.env.KEEP_NATIVE_E2E_TMP === "1";

  const rows = [];
  let failed = false;

  try {
    for (const fx of FIXTURES) {
      const fixturePath = join(FIXTURES_DIR, fx.file);
      const artifactDir = join(workDir, `${fx.name}.superimg`);
      const appleDir = join(workDir, `${fx.name}-apple`);
      const nodeDir = join(workDir, `${fx.name}-node`);
      await mkdir(appleDir, { recursive: true });
      await mkdir(nodeDir, { recursive: true });

      // 1. Compile via `superimg build <fixture> --target native`
      const compileArgs = [CLI_PATH, "build", fixturePath, "--target", "native", "-o", artifactDir, "--json"];
      const swiftDir = join(workDir, `${fx.name}-swift`);
      if (fx.swiftCodegen) compileArgs.push("--swift-out", swiftDir);
      if (fx.zeroJs) compileArgs.push("--zero-js");

      const compileOut = runChecked("node", compileArgs, { cwd: REPO_ROOT });
      const compileJson = JSON.parse(compileOut);
      if (!compileJson.ok || !compileJson.nativePortable) {
        throw new Error(`Compile failed for ${fx.name}: ${compileOut}`);
      }

      // 2. Type-check generated Swift bindings if requested
      if (fx.swiftCodegen) {
        if (!compileJson.swiftBindingPath || !existsSync(compileJson.swiftBindingPath)) {
          throw new Error(`Expected Swift binding file for ${fx.name}`);
        }
        runChecked("swiftc", ["-typecheck", compileJson.swiftBindingPath]);
      }

      // 3. Render Apple CG + Metal PNGs via SuperImgNativeRenderCLI
      const timesArg = fx.times.join(",");
      const nativeOut = runChecked(nativeCli, [
        "--artifact", artifactDir,
        "--out", appleDir,
        "--times", timesArg,
        "--backend", "both",
      ]);
      const nativeJson = JSON.parse(nativeOut);

      // Optional Zero-JS verification pass
      let zeroJsJson = null;
      if (fx.zeroJs) {
        if (!compileJson.zeroJsTimelinePath || !existsSync(compileJson.zeroJsTimelinePath)) {
          throw new Error(`Expected timeline.sidl.json for ${fx.name} (reason: ${compileJson.zeroJsReason ?? "unknown"})`);
        }
        const zDir = join(workDir, `${fx.name}-zerojs`);
        await mkdir(zDir, { recursive: true });
        const zOut = runChecked(nativeCli, [
          "--artifact", artifactDir,
          "--out", zDir,
          "--times", timesArg,
          "--backend", "cg",
          "--zero-js",
        ]);
        zeroJsJson = JSON.parse(zOut);
      }

      // 4. Render Node PNGs via SuperImg CLI `export --for 640x360.png`
      for (let i = 0; i < fx.times.length; i++) {
        const t = fx.times[i];
        const nodePng = join(nodeDir, `frame-${i}-node.png`);
        runChecked("node", [
          CLI_PATH, "export", fixturePath,
          "--for", "640x360.png",
          "--at", `${t}s`,
          "--dpr", "1",
          "-o", nodePng,
        ], { cwd: REPO_ROOT });

        const appleFrame = nativeJson.frames[i];
        const nodeVsCg = await computeSsimMetrics(nodePng, appleFrame.cgPng);
        const cgVsMetal = await computeSsimMetrics(appleFrame.cgPng, appleFrame.metalPng);

        let zeroJsVsJsc = null;
        if (zeroJsJson) {
          zeroJsVsJsc = await computeSsimMetrics(appleFrame.cgPng, zeroJsJson.frames[i].cgPng);
        }

        const nodeOk = nodeVsCg.ssim >= fx.minNodeAppleSsim;
        const metalOk = cgVsMetal.ssim >= 0.995;
        const zeroJsOk = !zeroJsVsJsc || zeroJsVsJsc.ssim >= 0.999;
        if (!nodeOk || !metalOk || !zeroJsOk) failed = true;

        rows.push({
          fixture: fx.name,
          time: `${t}s`,
          nodeVsCgSsim: nodeVsCg.ssim.toFixed(4),
          nodeVsCgMae: nodeVsCg.mae.toFixed(2),
          cgVsMetalSsim: cgVsMetal.ssim.toFixed(4),
          zeroJsSsim: zeroJsVsJsc ? zeroJsVsJsc.ssim.toFixed(4) : "—",
          threshold: fx.minNodeAppleSsim.toFixed(3),
          status: nodeOk && metalOk && zeroJsOk ? "PASS" : "FAIL",
        });
      }
    }
  } finally {
    if (!keepTmp && !failed) {
      await rm(workDir, { recursive: true, force: true });
    } else if (failed || keepTmp) {
      console.log(`Artifacts retained at: ${workDir}`);
    }
  }

  console.log("\n=== Node (resvg) <-> Apple (CoreGraphics + Metal + Zero-JS) Pixel Parity ===\n");
  console.table(rows);
  if (failed) {
    process.exitCode = 1;
    console.error("One or more cross-OS parity assertions failed.");
  } else {
    console.log("All 6 golden fixtures passed Web <-> Apple CG, Metal, Swift codegen, and Zero-JS parity gates.");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
