// After just build-render, run with Node on macOS or set SUPERIMG_SIMULATOR_UDID
// to a booted arm64 iPad. YGG_ROOT optionally points to the game source root.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { verifiedTraces } from "./traces.mjs";
import { screen } from "./fixture.mjs";

// Swift runs in a disposable directory. Resolve user paths before changing cwd.
if (process.env.SUPERIMG_PIXEL_OUTPUT) process.env.SUPERIMG_PIXEL_OUTPUT = resolve(process.env.SUPERIMG_PIXEL_OUTPUT);
const temp = mkdtempSync("/private/tmp/superimg-pixels-");
const capture = (command, args) =>
  execFileSync(command, args, { cwd: temp, encoding: "utf8" }).trim();
const run = (command, args) => execFileSync(command, args, { cwd: temp, stdio: "inherit" });

try {
  const simulator = process.env.SUPERIMG_SIMULATOR_UDID;
  const args = ["build", "--package-path", import.meta.dirname, "--scratch-path", join(temp, "build")];
  if (simulator) {
    const sdk = capture("xcrun", ["--sdk", "iphonesimulator", "--show-sdk-path"]);
    args.push("--sdk", sdk, "--triple", "arm64-apple-ios18.0-simulator");
  }
  const frame = join(temp, "screen.sidl");
  const traces = join(temp, "traces.json");
  writeFileSync(frame, screen());
  writeFileSync(traces, JSON.stringify(await verifiedTraces(process.env.YGG_ROOT)));
  run("swift", args);
  const executable = join(capture("swift", [...args, "--show-bin-path"]), "NativePixels");
  if (simulator) run("xcrun", ["simctl", "spawn", simulator, executable, frame, traces]);
  else run(executable, [frame, traces]);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
