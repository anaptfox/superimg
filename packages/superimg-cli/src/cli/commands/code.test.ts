import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { parseSync } from "oxc-parser";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { registerCodeCommands } from "./code.js";

let repo: string;

function git(...args: string[]): void {
  execFileSync("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", ...args], {
    cwd: repo,
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
    stdio: "ignore",
  });
}

function write(name: string, content: string): void {
  writeFileSync(join(repo, name), content);
}

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "superimg-code-cli-"));
  git("init", "--quiet");
  write("total.ts", "export function total(items: number[]) {\n  let sum = 0;\n  return sum;\n}\n");
  write("other.ts", "export const other = 1;\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "first");
  write("total.ts", "export function total(items: number[]) {\n  const sum = items.reduce((a, b) => a + b, 0);\n  return sum;\n}\n");
  git("commit", "--quiet", "-am", "second");
  // A third commit touches two files.
  write("total.ts", "export const total = 0;\n");
  write("other.ts", "export const other = 2;\n");
  git("commit", "--quiet", "-am", "third");
});
afterAll(() => rmSync(repo, { recursive: true, force: true }));
afterEach(() => vi.restoreAllMocks());

async function run(...args: string[]): Promise<string> {
  let output = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => { output += String(chunk); return true; });
  vi.spyOn(console, "log").mockImplementation((...values) => { output += `${values.join(" ")}\n`; });
  const program = new Command().exitOverride().configureOutput({ writeErr: () => {} });
  registerCodeCommands(program);
  for (const command of program.commands) for (const child of command.commands) child.exitOverride().configureOutput({ writeErr: () => {} });
  try {
    await program.parseAsync(["code", "snapshot-diff", ...args, "--cwd", repo], { from: "user" });
    return output;
  } finally {
    vi.restoreAllMocks();
  }
}

const FIRST = "HEAD~2..HEAD~1";
const expected = {
  schemaVersion: 1,
  range: FIRST,
  file: null,
  filename: "total.ts",
  before: "export function total(items: number[]) {\n  let sum = 0;\n  return sum;\n}",
  after: "export function total(items: number[]) {\n  const sum = items.reduce((a, b) => a + b, 0);\n  return sum;\n}",
  addedLines: [2],
  removedLines: [2],
};

describe("code snapshot-diff", () => {
  it("prints a deterministic JSON snapshot of two commits", async () => {
    const output = await run(FIRST);
    const snapshot = JSON.parse(output);
    expect(snapshot).toEqual({ ...expected, diff: expect.stringMatching(/^diff --git a\/total\.ts b\/total\.ts\n/) });
    expect(Object.keys(snapshot)).toEqual(["schemaVersion", "range", "file", "filename", "diff", "before", "after", "addedLines", "removedLines"]);
    expect(await run(FIRST, "--format", "json")).toBe(output);
  });

  it("ignores git settings that would change the diff", async () => {
    const baseline = await run(FIRST);
    git("config", "diff.noprefix", "true");
    git("config", "diff.external", "false");
    git("config", "color.ui", "always");
    try {
      expect(await run(FIRST)).toBe(baseline);
    } finally {
      for (const key of ["diff.noprefix", "diff.external", "color.ui"]) git("config", "--unset", key);
    }
  });

  it("emits an importable TypeScript module for HEAD~1..HEAD with --file", async () => {
    const source = await run("HEAD~1..HEAD", "--file", "other.ts", "--format", "ts");
    expect(source).toMatch(/^export const diff = "diff --git /);
    expect(source).toMatch(/} as const;\n$/);
    expect(parseSync("snapshot.ts", source, { sourceType: "module" }).errors).toEqual([]);
    const javascript = source.replace(/ as const;\n$/, ";\n");
    const module = await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);
    expect(module.snapshot).toMatchObject({
      range: "HEAD~1..HEAD", file: "other.ts", filename: "other.ts",
      before: "export const other = 1;", after: "export const other = 2;", addedLines: [1], removedLines: [1],
    });
    expect(module.snapshot.diff).toBe(module.diff);
  });

  it("writes --out relative to --cwd and creates parent directories", async () => {
    const output = await run(FIRST, "--out", "scenes/data/total.json");
    const path = join(repo, "scenes/data/total.json");
    expect(output).toBe(`${path}\n`);
    expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject(expected);
    await run(FIRST, "--out", "scenes/data/total.ts", "--format", "ts");
    expect(readFileSync(join(repo, "scenes/data/total.ts"), "utf8")).toContain("export const snapshot = {");
  });

  it("wraps --json output in the command envelope", async () => {
    expect(JSON.parse(await run(FIRST, "--json"))).toMatchObject({ ...expected, ok: true, certainty: "completed" });
    expect(JSON.parse(await run(FIRST, "--json", "--format", "ts")).source).toContain("as const;");
    const written = JSON.parse(await run(FIRST, "--json", "--out", "envelope.json"));
    expect(written.out).toBe(join(repo, "envelope.json"));
    expect(written).not.toHaveProperty("source");
  });

  it("refuses to truncate a multi-file range or to snapshot nothing", async () => {
    await expect(run("HEAD~1..HEAD")).rejects.toMatchObject({ code: "INVALID_DIFF", message: expect.stringContaining("--file") });
    await expect(run("HEAD..HEAD")).rejects.toMatchObject({ code: "INVALID_DIFF", message: expect.stringContaining("No changes") });
    await expect(run("no-such-rev..HEAD")).rejects.toMatchObject({ code: "GIT_FAILED" });
    // A path is not a range, even though plain git would accept it as one.
    await expect(run("total.ts")).rejects.toMatchObject({ code: "GIT_FAILED" });
    await expect(run(FIRST, "--format", "yaml")).rejects.toMatchObject({ code: "commander.invalidArgument" });
  });

  it("passes the range to git as data, never as an option or shell text", async () => {
    const target = join(repo, "injected.txt");
    await expect(run(`--output=${target}`)).rejects.toThrow();
    await expect(run("--", `--output=${target}`)).rejects.toThrow();
    await expect(run(`HEAD; touch ${target}`)).rejects.toMatchObject({ code: "GIT_FAILED" });
    await expect(run(`$(touch ${target})`)).rejects.toMatchObject({ code: "GIT_FAILED" });
    expect(existsSync(target)).toBe(false);
  });
});
