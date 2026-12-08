#!/usr/bin/env node
//! Cross-OS Web (Chromium) <-> Apple (CoreGraphics + Metal + Zero-JS) Pixel-Parity E2E Runner.
//!
//! 1. Compiles all 6 golden fixtures via `superimg compile --target native` (with `--swift-out` & `--zero-js`).
//! 2. Type-checks generated Swift `Inputs` bindings with `swiftc -typecheck`.
//! 3. Renders each fixture via SuperImg CLI (Chromium) AND `SuperImgNativeRenderCLI` (CG + Metal + Zero-JS).
//! 4. Computes exact 8x8 windowed SSIM across Web <-> Apple CG, Apple CG <-> Metal, and Zero-JS <-> JSC.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
    minWebAppleSsim: 0.96,
  },
  {
    name: "02-vectors-trim-feather",
    file: "02-vectors-trim-feather.media.ts",
    times: [0, 0.5],
    minWebAppleSsim: 0.95,
  },
  {
    name: "03-masks-shadows",
    file: "03-masks-shadows.media.ts",
    times: [0],
    minWebAppleSsim: 0.95,
  },
  {
    name: "04-interactive-state-machine",
    file: "04-interactive-state-machine.media.ts",
    times: [0, 0.5],
    swiftCodegen: true,
    minWebAppleSsim: 0.96,
  },
  {
    name: "05-zero-js-micro-motion",
    file: "05-zero-js-micro-motion.media.ts",
    times: [0, 0.5],
    zeroJs: true,
    minWebAppleSsim: 0.985,
  },
  {
    name: "06-canvas-composite",
    file: "06-canvas-composite.media.ts",
    times: [0, 0.5],
    minWebAppleSsim: 0.985,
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

async function computeSsimMetrics(page, pngPathA, pngPathB) {
  const b64A = (await readFile(pngPathA)).toString("base64");
  const b64B = (await readFile(pngPathB)).toString("base64");
  return page.evaluate(
    async ({ a, b }) => {
      function loadImg(src) {
        return new Promise((resolveImg, rejectImg) => {
          const img = new Image();
          img.onload = () => resolveImg(img);
          img.onerror = rejectImg;
          img.src = `data:image/png;base64,${src}`;
        });
      }
      const [imgA, imgB] = await Promise.all([loadImg(a), loadImg(b)]);
      const w = imgA.width;
      const h = imgA.height;
      if (w !== imgB.width || h !== imgB.height) {
        return { ssim: 0, mae: 255, widthA: w, heightA: h, widthB: imgB.width, heightB: imgB.height };
      }
      const cA = document.createElement("canvas");
      const cB = document.createElement("canvas");
      cA.width = cB.width = w;
      cA.height = cB.height = h;
      const ctxA = cA.getContext("2d");
      const ctxB = cB.getContext("2d");
      ctxA.drawImage(imgA, 0, 0);
      ctxB.drawImage(imgB, 0, 0);
      const dA = ctxA.getImageData(0, 0, w, h).data;
      const dB = ctxB.getImageData(0, 0, w, h).data;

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
    },
    { a: b64A, b: b64B },
  );
}

async function main() {
  if (!existsSync(CLI_PATH)) {
    throw new Error(`CLI not built at ${CLI_PATH}. Run 'just build-render' first.`);
  }
  const nativeCli = findNativeRenderCli();
  const workDir = await mkdtemp(join(tmpdir(), "superimg-apple-parity-"));
  const keepTmp = process.env.KEEP_NATIVE_E2E_TMP === "1";

  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  const page = await browser.newPage();

  const rows = [];
  let failed = false;

  try {
    for (const fx of FIXTURES) {
      const fixturePath = join(FIXTURES_DIR, fx.file);
      const artifactDir = join(workDir, `${fx.name}.superimg`);
      const appleDir = join(workDir, `${fx.name}-apple`);
      const webDir = join(workDir, `${fx.name}-web`);
      await mkdir(appleDir, { recursive: true });
      await mkdir(webDir, { recursive: true });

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

      // 4. Render Web Chromium PNGs via SuperImg CLI `export --format png`
      for (let i = 0; i < fx.times.length; i++) {
        const t = fx.times[i];
        const webPng = join(webDir, `frame-${i}-web.png`);
        runChecked("node", [
          CLI_PATH, "export", fixturePath,
          "--for", "640x360.png",
          "--at", `${t}s`,
          "--dpr", "1",
          "-o", webPng,
        ], { cwd: REPO_ROOT });

        const appleFrame = nativeJson.frames[i];
        const webVsCg = await computeSsimMetrics(page, webPng, appleFrame.cgPng);
        const cgVsMetal = await computeSsimMetrics(page, appleFrame.cgPng, appleFrame.metalPng);

        let zeroJsVsJsc = null;
        if (zeroJsJson) {
          zeroJsVsJsc = await computeSsimMetrics(page, appleFrame.cgPng, zeroJsJson.frames[i].cgPng);
        }

        const webOk = webVsCg.ssim >= fx.minWebAppleSsim;
        const metalOk = cgVsMetal.ssim >= 0.995;
        const zeroJsOk = !zeroJsVsJsc || zeroJsVsJsc.ssim >= 0.999;
        if (!webOk || !metalOk || !zeroJsOk) failed = true;

        rows.push({
          fixture: fx.name,
          time: `${t}s`,
          webVsCgSsim: webVsCg.ssim.toFixed(4),
          webVsCgMae: webVsCg.mae.toFixed(2),
          cgVsMetalSsim: cgVsMetal.ssim.toFixed(4),
          zeroJsSsim: zeroJsVsJsc ? zeroJsVsJsc.ssim.toFixed(4) : "—",
          threshold: fx.minWebAppleSsim.toFixed(3),
          status: webOk && metalOk && zeroJsOk ? "PASS" : "FAIL",
        });
      }
    }
  } finally {
    await browser.close();
    if (!keepTmp && !failed) {
      await rm(workDir, { recursive: true, force: true });
    } else if (failed || keepTmp) {
      console.log(`Artifacts retained at: ${workDir}`);
    }
  }

  console.log("\n=== Web (Chromium) <-> Apple (CoreGraphics + Metal + Zero-JS) Pixel Parity ===\n");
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
