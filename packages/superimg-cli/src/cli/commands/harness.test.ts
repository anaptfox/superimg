import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runPackCommand, runPluginCommand, runSuperImgHarnessCli } from "./harness.js";

const tempDirs: string[] = [];
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("superimg CLI harness, plugin & pack commands", () => {
  it("runs progressive harness ops discovery via runSuperImgHarnessCli", async () => {
    const dir = makeTempDir("superimg-cli-harness-");
    const chunks: string[] = [];
    const code = await runSuperImgHarnessCli(["ops", "--json"], {
      dir,
      stdout: { write: (s: string) => { chunks.push(s); return true; } },
      stderr: { write: () => true },
    });
    expect(code).toBe(0);
    const out = chunks.join("");
    expect(out).toContain("media.status");
    expect(out).toContain("media.check");
    expect(out).not.toContain("media.accept");
  });

  it("checks and builds canonical data-only Sigil pack releases", async () => {
    const dir = makeTempDir("superimg-cli-pack-");
    const packPath = join(dir, "taste.pack.json");
    writeFileSync(
      packPath,
      JSON.stringify({
        id: "cli.taste",
        name: "CLI Taste",
        version: "1.0.0",
        contributes: [
          { kind: "motion-taste", id: "swift", value: { enterMs: 220, defaultEasing: "easeOutCubic" } },
        ],
      }),
    );

    const checkRes = await runPackCommand("check", "taste.pack.json", { dir, json: true });
    expect(checkRes.exitCode).toBe(0);

    const outPath = join(dir, "taste.release.json");
    const relRes = await runPackCommand("release", "taste.pack.json", { dir, output: outPath, json: true });
    expect(relRes.exitCode).toBe(0);
    const written = JSON.parse(readFileSync(outPath, "utf8")) as { format: string; sha256: string };
    expect(written.format).toBe("superimg.pack.v1");
    expect(written.sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("seals and lists Sigil plugins from superimg.config.ts", async () => {
    const dir = makeTempDir("superimg-cli-plugin-");
    const pluginEntry = join(dir, "my-plugin.ts");
    writeFileSync(
      pluginEntry,
      `export default { describe(input: { sourcePath: string }) { return { title: input.sourcePath }; } };`,
    );
    writeFileSync(
      join(dir, "superimg.config.ts"),
      `export default {
        plugins: [{
          id: "cli.demo",
          version: "0.1.0",
          entryPath: "./my-plugin.ts",
          realizedExports: ["describe"],
          asks: { request: ["proposeEdit"] },
        }],
      };`,
    );

    const checkRes = await runPluginCommand("check", "my-plugin.ts", { dir, json: true });
    expect(checkRes.exitCode).toBe(0);

    const listRes = await runPluginCommand("list", undefined, { dir, json: true });
    expect(listRes.exitCode).toBe(0);
    const listed = (listRes.output as { plugins: Array<{ id: string; receipt: { authority: { interactions: Array<Record<string, unknown>> } } }> }).plugins[0];
    expect(listed?.id).toBe("cli.demo");
    const requestAuthority = listed?.receipt.authority.interactions.find((item) =>
      item.seam === "ask" && item.interactionId === "superimg.host.proposeEdit",
    );
    expect(requestAuthority).toMatchObject({ seam: "ask", mode: "request" });
    expect(requestAuthority?.contractDigest).toMatch(/^sha256:[a-f0-9]{64}$/u);
    expect(requestAuthority?.controlDigest).toMatch(/^sha256:[a-f0-9]{64}$/u);
  });
});
