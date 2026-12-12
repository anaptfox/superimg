import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { migrate } from "./migrate-04.mjs";

function check(input, output) {
  assert.deepEqual(migrate(input), { source: output, manual: [] });
  assert.deepEqual(migrate(output), { source: output, manual: [] });
}

test("moves aliases by imported name, preserving local names, type-only elements and line endings", () => {
  check(
    "import { video as sequence, sequence as chain, type Frame } from '@foxworth/superimg';\r\n",
    "import { video as sequence, type Frame } from '@foxworth/superimg';\r\nimport { sequence as chain } from '@foxworth/superimg/compose';\r\n",
  );
  check(
    'export { sequence as createSequence, Frame } from "@foxworth/superimg"',
    'export { sequence as createSequence } from "@foxworth/superimg/compose"\nexport { Frame } from "@foxworth/superimg"',
  );
});

test("splits inspection and HTML imports and type-only re-exports", () => {
  check(
    'import { describeMedia as describe, buildFontLinks as links, type MediaDescription } from "@foxworth/superimg/runtime/describe";',
    'import { describeMedia as describe, type MediaDescription } from "@foxworth/superimg/runtime/html";\nimport { buildFontLinks as links } from "@foxworth/superimg/inspection";',
  );
  check(
    'export type { ContactSheetOptions as Sheet, MediaDescription } from "@foxworth/superimg/runtime/describe";',
    'export type { ContactSheetOptions as Sheet } from "@foxworth/superimg/inspection";\nexport type { MediaDescription } from "@foxworth/superimg/runtime/html";',
  );
  check(
    'import type { MediaDescription } from "@foxworth/superimg/runtime/describe";',
    'import type { MediaDescription } from "@foxworth/superimg/runtime/html";',
  );
});

test("redirects literal dynamic client imports, named bindings and re-exports", () => {
  check('export * from "@foxworth/superimg/interactive/define";', 'export * from "@foxworth/superimg/interactive";');
  check('import * as p from "@foxworth/superimg/interactive/player"', 'import * as p from "@foxworth/superimg/interactive"');
  check('import { createDomPlayer as create } from "@foxworth/superimg/player/dom"', 'import { createDomPlayer as create } from "@foxworth/superimg/player"');
  check('() => import("@foxworth/superimg/react/interactive").then(m => m.InteractivePlayer)', '() => import("@foxworth/superimg/react").then(m => m.InteractivePlayer)');
});

test("reports unsafe moves and leaves generated strings, comments and different SDKs intact", () => {
  for (const source of [
    'import { Deck } from "@foxworth/superimg/player/deck"',
    'import { play } from "@foxworth/superimg-cli/interactions"',
    'import * as old from "@foxworth/superimg/runtime/describe"',
    'export { describeMedia, unknown } from "@foxworth/superimg/runtime/describe"',
    'import { video, /* keep */ sequence } from "@foxworth/superimg"',
    'import { sequence } from "superimg"',
    'const code = `import { sequence } from "@foxworth/superimg";`',
    'const mod = import("@foxworth/superimg/runtime/describe")',
    'import { sequence from "@foxworth/superimg"',
  ]) {
    const result = migrate(source);
    assert.equal(result.source, source);
    assert.equal(result.manual.length, 1, source);
  }
  const comment = '// import { sequence } from "@foxworth/superimg";';
  check(comment, comment);
});

test("CLI dry-run leaves files untouched, write is idempotent", t => {
  const dir = mkdtempSync(join(tmpdir(), "superimg-migration-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const path = join(dir, "index.tsx");
  const source = 'import { sequence } from "@foxworth/superimg";';
  writeFileSync(path, source);
  const run = (...args) => execFileSync(process.execPath, [
    fileURLToPath(new URL("./migrate-04.mjs", import.meta.url)), ...args, dir,
  ], { encoding: "utf8" });
  assert.match(run(), /Would update/);
  assert.equal(readFileSync(path, "utf8"), source);
  assert.match(run("--write"), /Updated/);
  assert.equal(readFileSync(path, "utf8"), source.replace("superimg", "superimg/compose"));
  assert.match(run("--write"), /0 file/);
});
