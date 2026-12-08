import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";

const cli = resolve(import.meta.dirname, "../../dist/cli.js");

it("records a stateful frame range and checks numeric drift against the saved facts", () => {
  const root = mkdtempSync(join(tmpdir(), "superimg-facts-"));
  try {
    const path = join(root, "counter.media.ts");
    const baseline = join(root, "expected.json");
    writeFileSync(join(root, "package.json"), '{"type":"module"}');
    const source = (increment: number) => `
      import { video, Frame, Fill } from "@foxworth/superimg";
      export default video({
        size: { width: 32, height: 32 }, duration: 1, fps: 4,
        checkpointEvery: 2,
        assets: { fixture: { bytes: new Uint8Array([1, 2, 3]), mimeType: "application/octet-stream" } },
        state: { init: () => 0, step: s => s + ${increment} },
        facts: () => ({ unit: "count" }),
        render(ctx) {
          ctx.report("count", ctx.state);
          ctx.report("started", ctx.history(-1) > 0);
          ctx.report("sample", "frame-" + ctx.time.frame);
          ctx.report("asset", ctx.assets.fixture?.url === ctx.asset("fixture") && ctx.asset("fixture").startsWith("data:"));
          return Frame({ width: 32, height: 32 }, Fill({ color: "#fff" }));
        },
      });
    `;
    const run = (...args: string[]) => {
      const result = spawnSync(process.execPath, [cli, ...args, "--json"], {
        cwd: root, encoding: "utf8", timeout: 15_000,
      });
      expect(result.error).toBeUndefined();
      return { code: result.status, report: JSON.parse(result.stdout) };
    };

    writeFileSync(path, source(2));
    const facts = run("facts", path, "--frames", "1..3");
    expect(facts.code, JSON.stringify(facts.report)).toBe(0);
    expect(facts.report).toMatchObject({
      fps: 4, totalFrames: 4,
      declared: { unit: "count" },
      frames: [
        { frame: 1, values: { count: 2, started: false, sample: "frame-1", asset: true } },
        { frame: 2, values: { count: 4, started: true, sample: "frame-2", asset: true } },
        { frame: 3, values: { count: 6, started: true, sample: "frame-3", asset: true } },
      ],
      summary: { count: { count: 3, min: 2, max: 6, mean: 4 } },
    });
    writeFileSync(baseline, JSON.stringify(facts.report));
    const same = run("check", path, "--facts", baseline);
    expect(same.code, JSON.stringify(same.report)).toBe(0);

    writeFileSync(path, source(2.0001));
    const drift = run("check", path, "--facts", baseline);
    expect(drift.code).toBe(1);
    expect(drift.report.issues).toContainEqual(expect.objectContaining({
      code: "FACTS_DRIFT", message: expect.stringContaining("frames.0.values.count"),
    }));
    expect(run("check", path, "--facts", baseline, "--tolerance", "1e-3").code).toBe(0);
    expect(run("facts", path, "--frames", "0..4").code).toBe(1);

    const inspect = run("inspect", path, "--at", "0.5,1f");
    expect(inspect.code, JSON.stringify(inspect.report)).toBe(0);
    expect(inspect.report.samples).toHaveLength(2);
    expect(inspect.report.samples[0]).toMatchObject({ frame: 2, seconds: 0.5, timelineSeconds: 2 / 3 });
    expect(inspect.report.samples[1]).toMatchObject({ frame: 1, seconds: 0.25 });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60_000);
