import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";

const repo = resolve(import.meta.dirname, "../../../..");
const cli = join(repo, "packages/superimg-cli/dist/cli.js");
const directory = mkdtempSync(join(repo, ".inspect-pixels-test-"));
const source = join(directory, "square.media.ts");
const output = join(directory, "capture");
writeFileSync(source, `
import { video, Frame, Fill } from "@foxworth/superimg";
export default video({
  size: { width: 80, height: 40 },
  fps: 10,
  duration: "3f",
  render({ width, height, timeline }) {
    return Frame({ width, height }, Fill({ color: "#fff" }),
      Frame({ id: "square", x: 10 + 10 * timeline.frame, y: 10, width: 20, height: 20 }, Fill({ color: "#000" })));
  },
});
`);
afterAll(() => rmSync(directory, { recursive: true, force: true }));

function run(...args: string[]) {
  return spawnSync(process.execPath, [cli, "inspect", ...args], { cwd: repo, encoding: "utf8", timeout: 25_000 });
}

function success(...args: string[]) {
  const result = run(...args);
  expect(result.status, result.error?.message ?? result.stderr + result.stdout).toBe(0);
  return result;
}

describe("inspect grammar", () => {
  it("lists each subcommand in help", () => {
    const { stdout } = success("--help");
    for (const mode of ["still", "strip", "onion", "changed", "motion", "report"]) expect(stdout).toContain(mode);
  });

  it.each([
    [["still", "missing.media.ts", "--json"], "commander.missingMandatoryOptionValue"],
    [["still", "missing.media.ts", "--at", "--json"], "commander.optionMissingArgument"],
    [["still", "missing.media.ts", "--at", "0f,1f", "--json"], "INVALID_TIME"],
    [["still", "missing.media.ts", "--at", "1f", "--crop", "0,0,0,10", "--json"], "INVALID_INSPECT_OPTION"],
    [["strip", "missing.media.ts", "--from", "0f", "--to", "bad", "--json"], "INVALID_TIME"],
    [["strip", "missing.media.ts", "--from", "0f", "--to", "1f", "--step", "0", "--json"], "INVALID_INSPECT_OPTION"],
    [["onion", "missing.media.ts", "--at", "0f", "--ghosts", "-1", "--json"], "INVALID_INSPECT_OPTION"],
    [["changed", "missing.media.ts", "--at", "1f", "--threshold", "256", "--json"], "INVALID_INSPECT_OPTION"],
    [["motion", "missing.media.ts", "--csv", "--json"], "INVALID_INSPECT_OPTION"],
    [["motion", "missing.media.ts", "--bg", "invalid color", "--json"], "INVALID_INSPECT_OPTION"],
  ] satisfies [string[], string][])("rejects %j before opening the source", (args, error) => {
    const result = run(...args);
    expect(result.status, result.stderr + result.stdout).toBe(2);
    expect(JSON.parse(result.stdout)).toMatchObject({ ok: false, error: { code: error } });
  });
});

describe("built CLI pixel inspection", () => {
  it("prints a cropped PNG path and one-line summary, with explicit JSON available", async () => {
    const result = success("still", source, "--at", "100ms", "--crop", "20,10,10,20", "-o", output);
    const [path, summary] = result.stdout.trim().split("\n");
    expect(path).toBe(join(output, "square-still-1.png"));
    expect(summary).toBe("f:1 · 10×20");
    expect(await sharp(path!).metadata()).toMatchObject({ width: 10, height: 20, format: "png" });

    const payload = JSON.parse(success("still", source, "--at", "1f", "-o", output, "--json").stdout);
    expect(payload).toMatchObject({ ok: true, at: { frame: 1 }, outputSize: { width: 80, height: 40 } });
  }, 45_000);

  it("writes a stepped strip and puts changed pixels and earlier poses at the expected coordinates", async () => {
    const strip = JSON.parse(success("strip", source, "--from", "0f", "--to", "100%", "--step", "2", "--cols", "2", "-o", output, "--json").stdout);
    expect(strip).toMatchObject({ frames: [0, 2], columns: 2 });
    expect(await sharp(strip.pngPath).metadata()).toMatchObject({ width: 184, height: 78 });

    const onion = JSON.parse(success("onion", source, "--at", "2f", "--ghosts", "3", "-o", output, "--json").stdout);
    expect(onion).toMatchObject({ at: { frame: 2 }, ghosts: 2 });
    const onionPixels = await sharp(onion.pngPath).ensureAlpha().raw().toBuffer();
    const red = (x: number) => onionPixels[(15 * 80 + x) * 4]!;
    expect(red(45)).toBeLessThan(red(25));
    expect(red(25)).toBeLessThan(red(15));
    expect(red(15)).toBeLessThan(red(5));

    const changed = JSON.parse(success("changed", source, "--at", "1f", "-o", output, "--json").stdout);
    expect(changed).toMatchObject({ changedPercent: 12.5, changedPixels: 400 });
    const changedPixels = await sharp(changed.pngPath).ensureAlpha().raw().toBuffer();
    const offset = (15 * 80 + 15) * 4;
    expect([...changedPixels.subarray(offset, offset + 4)]).toEqual([255, 0, 0, 255]);
  }, 45_000);

  it("measures native pixels, an out-of-range predecessor, and repeated regions", () => {
    const args = ["motion", source, "--from", "1f", "--region", "10,10,10,20", "--region", "20,10,10,20"];
    const report = JSON.parse(success(...args, "--bg", "#fff", "--json").stdout);
    expect(report.summary).toMatchObject({ comparedFrames: 2, meanChangedPercent: 12.5, meanInkMovedPercent: 100, worst: { frame: 1 } });
    expect(report.frames[0]).toMatchObject({
      frame: 1, changedPixels: 400, inkPixels: 400,
      regions: [{ changedPercent: 100, inkMovedPercent: null }, { changedPercent: 0, inkMovedPercent: 0 }],
    });
    expect(report.frames.map((sample: { frame: number }) => sample.frame)).toEqual([1, 2]);
    expect(report.regions[0]).toMatchObject({ meanChangedPercent: 50, worst: { frame: 1 } });
    expect(success(...args, "--csv").stdout).toContain("1,0.1,1,10,10,10,20,200,100,0,");
    expect(success("motion", source).stdout).toContain("3 frames at 80×40 · mean changed 12.50% · mean ink moved 100.00%");
  }, 45_000);

  it("infers the motion background separately inside each region", () => {
    const args = ["motion", source, "--from", "1f", "--to", "1f", "--region", "20,10,25,20", "--json"];
    const inferred = JSON.parse(success(...args).stdout);
    expect(inferred.frames[0]).toMatchObject({
      changedPercent: 12.5, inkPixels: 400, inkMovedPercent: 100,
      regions: [{ changedPercent: 40, inkPixels: 100, inkMovedPercent: 200 }],
    });
    const explicit = JSON.parse(success(...args, "--bg", "#fff").stdout);
    expect(explicit.frames[0].regions[0]).toMatchObject({
      changedPercent: 40, inkPixels: 400, inkMovedPercent: 50,
    });
  }, 45_000);

  it("resolves a bare media name that matches an inspect subcommand", () => {
    writeFileSync(join(directory, "package.json"), '{"type":"module"}');
    writeFileSync(join(directory, "still.media.ts"), `
      import { image, Fill, Frame } from "@foxworth/superimg";
      export default image({
        size: { width: 80, height: 40 },
        render: () => Frame({ width: 80, height: 40 }, Fill({ color: "#fff" })),
      });
    `);
    const inspect = (...args: string[]) => spawnSync(process.execPath, [cli, "inspect", ...args], {
      cwd: directory, encoding: "utf8", timeout: 25_000,
    });
    const legacy = inspect("still", "--summary", "--json");
    expect(legacy.status, legacy.stderr + legacy.stdout).toBe(0);
    expect(legacy.stderr).toContain("Deprecated inspect syntax");
    expect(JSON.parse(legacy.stdout).template).toBe(join(directory, "still.media.ts"));

    const modern = inspect("still", "--at", "0f", "still.media.ts", "-o", output, "--json");
    expect(modern.status, modern.stderr + modern.stdout).toBe(0);
    expect(JSON.parse(modern.stdout)).toMatchObject({ mode: "still", at: { frame: 0 } });
    expect(inspect("still", "--help").stdout).toContain("Capture one PNG");
  }, 45_000);

  it("retains legacy JSON and names its replacement on stderr", () => {
    const legacy = success(source, "--at", "1f", "--png", "-o", output);
    expect(legacy.stderr).toContain("superimg inspect still");
    expect(JSON.parse(legacy.stdout).samples[0]).toMatchObject({ frame: 1, pngPath: expect.any(String) });

    const args = ["report", source, "--at", "1f", "--diff", "0,1", "--rendered-layout"];
    const report = success(...args, "--json");
    expect(JSON.parse(report.stdout)).toMatchObject({ ok: true, diff: expect.any(Object) });
    expect(report.stderr).not.toContain("Deprecated");
    expect(success("report", source, "--summary").stdout).toMatch(/^Inspection passed/);
  }, 45_000);
});
