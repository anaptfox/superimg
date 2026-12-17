// Run after just build-render. Set SUPERIMG_SIMULATOR_UDID to target a booted arm64 iPad.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runInNewContext } from "node:vm";

const consumer = import.meta.dirname;
const packages = resolve(consumer, "../..");
const temp = mkdtempSync("/private/tmp/superimg-pulse-");
const read = path => readFileSync(path, "utf8");
const run = (command, args) => execFileSync(command, args, { cwd: temp, stdio: "inherit" });
const capture = (command, args) =>
  execFileSync(command, args, { cwd: temp, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();

function compile() {
  copyFileSync(join(consumer, "../src/fixtures/pulse.media.ts"), join(temp, "pulse.media.ts"));
  writeFileSync(join(temp, "package.json"), JSON.stringify({ name: "pulse", type: "module" }));
  symlinkSync(join(consumer, "../node_modules"), join(temp, "node_modules"), "dir");
  const report = JSON.parse(capture(process.execPath, [
    join(packages, "superimg-cli/dist/cli.js"), "compile", "pulse.media.ts", "--target", "native", "--zero-js", "--json",
  ]));
  assert.equal(report.nativePortable, true);
  assert.ok(report.zeroJsTimelinePath, report.zeroJsReason ?? "Missing zero-JS timeline");
  assert.equal(report.zeroJsStatus, "exact");
  assert.equal(report.zeroJsFramesChecked, 61);
  run(process.execPath, [join(packages, "superimg-core/scripts/build-jsc-runtime.mjs"), join(temp, "current.js")]);
  return report.path;
}

function writeSnapshots(directory) {
  const scope = { console };
  runInNewContext(read(join(temp, "current.js")), scope);
  const runtime = scope.__superimgNative;
  const { id } = runtime.loadArtifact({
    programCode: read(join(directory, "program.mjs")),
    media: JSON.parse(read(join(directory, "media.json"))),
    job: JSON.parse(read(join(directory, "job.json"))),
  });
  try {
    const frames = Array.from({ length: 61 }, (_, frame) => runtime.sampleArtifact(id, { frame, strict: true }));
    writeFileSync(join(temp, "frames.json"), JSON.stringify(frames));
  } finally {
    runtime.disposeArtifact(id);
  }
}

function build(target = []) {
  const args = ["build", "--package-path", consumer, "--scratch-path", join(temp, "build"), ...target];
  run("swift", args);
  return join(capture("swift", [...args, "--show-bin-path"]), "Pulse");
}

try {
  const directory = compile();
  writeSnapshots(directory);
  const simulator = process.env.SUPERIMG_SIMULATOR_UDID;
  if (simulator) {
    const sdk = capture("xcrun", ["--sdk", "iphonesimulator", "--show-sdk-path"]);
    const executable = build(["--sdk", sdk, "--triple", "arm64-apple-ios18.0-simulator"]);
    console.log("Testing native pulse on iOS Simulator");
    run("xcrun", ["simctl", "spawn", simulator, executable, temp, directory]);
  } else {
    console.log("Testing native pulse on macOS");
    run(build(), [temp, directory]);
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
