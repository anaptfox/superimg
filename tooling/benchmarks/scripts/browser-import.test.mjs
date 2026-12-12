import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { measureBrowserImport } from "./browser-import.mjs";

test("named import budget rejects missing inputs and separates lazy chunks", async t => {
  const dir = await mkdtemp(join(tmpdir(), "superimg-import-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "package.json"), JSON.stringify({
    name: "demo", exports: { "./react": { browser: "./index.js" } },
  }));
  await assert.rejects(measureBrowserImport(dir, "removed", "Player"), /Missing browser export/);
  await assert.rejects(measureBrowserImport(dir, "react", "Player"));
  await writeFile(join(dir, "index.js"), 'export const Player = () => import("./lazy.js")');
  await writeFile(join(dir, "lazy.js"), 'export const value = "hello"');
  await assert.rejects(measureBrowserImport(dir, "react", "removed"));
  const result = await measureBrowserImport(dir, "react", "Player");
  assert.ok(result.gzipBytes > 20);
  assert.ok(result.gzipBytes < result.allChunksGzipBytes);
});
