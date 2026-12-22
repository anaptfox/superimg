#!/usr/bin/env node
/**
 * Build browser virtual-module sources from real packages.
 *
 * Writes gitignored .generated/browser-virtuals.ts — never hand-edit.
 * Source of truth: template-runtime.ts, @superimg/types define,
 * @superimg/interactive authoring source, and stdlib dist.
 *
 * Run: node scripts/build-browser-virtuals.mjs
 */

import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = join(__dirname, "..");
const srcDir = join(pkgRoot, "src");
const outPath = join(pkgRoot, ".generated", "browser-virtuals.ts");
const hashPath = join(pkgRoot, "dist", "browser-virtuals.source-hash");

const stdlibDist = join(pkgRoot, "..", "superimg-stdlib", "dist");
const packRoot = join(pkgRoot, "..", "superimg", "src");
const packEntries = readdirSync(packRoot)
  .filter(name => /^index\.stdlib\.[a-z]+\.ts$/.test(name))
  .map(name => join(packRoot, name));
const typesEntry = join(pkgRoot, "..", "superimg-types", "dist", "index.js");
const interactiveSrc = join(pkgRoot, "..", "superimg-interactive", "src");
const interactiveEntry = join(interactiveSrc, "define.ts");
const runtimeEntry = join(srcDir, "template-runtime.ts");
const composeEntry = join(srcDir, "composition.ts");

function requireFile(path, label) {
  if (!existsSync(path)) {
    throw new Error(
      `build-browser-virtuals: missing ${label} at ${path}. Build dependencies first.`,
    );
  }
}

function gatherFiles(dir, exts = [".ts", ".js"]) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (name === "generated" || name === "__tests__") continue;
      out.push(...gatherFiles(full, exts));
    } else if (
      exts.some((e) => name.endsWith(e)) &&
      !name.endsWith(".gen.ts") &&
      !name.includes(".test.")
    ) {
      out.push(full);
    }
  }
  return out;
}

/** Hash of inputs that affect browser virtual content (not the bundle itself). */
export function computeSourceHash() {
  const files = [
    runtimeEntry,
    composeEntry,
    typesEntry,
    ...packEntries,
    ...gatherFiles(interactiveSrc),
    ...gatherFiles(stdlibDist, [".js"]),
    join(__dirname, "build-browser-virtuals.mjs"),
    ...gatherFiles(join(srcDir, "composition")),
    ...gatherFiles(join(srcDir, "shared")),
  ].filter((f) => existsSync(f));

  files.sort();
  const h = createHash("sha256");
  for (const file of files) {
    const rel = relative(pkgRoot, file);
    h.update(`${rel}\n`);
    h.update(readFileSync(file, "utf8"));
    h.update("\n");
  }
  return h.digest("hex").slice(0, 16);
}

async function bundleEntry(input, label) {
  const bundle = await rolldown({
    input,
    external: [],
  });
  try {
    const { output } = await bundle.generate({ format: "es" });
    const code = output[0]?.code;
    if (!code) throw new Error(`build-browser-virtuals: empty bundle for ${label}`);
    return code;
  } finally {
    await bundle.close();
  }
}

async function bundleDefineOnly() {
  const virtualId = resolve(srcDir, "define-entry.ts");
  const defineSource = `
export { define, defineConfig, video, image, svg, ogImage, collection } from ${JSON.stringify(typesEntry)};
`;
  const bundle = await rolldown({
    input: virtualId,
    external: [],
    plugins: [
      {
        name: "define-entry",
        resolveId(id) {
          return id === virtualId ? id : null;
        },
        load(id) {
          return id === virtualId ? defineSource : null;
        },
      },
    ],
  });
  try {
    const { output } = await bundle.generate({ format: "es" });
    const code = output[0]?.code;
    if (!code) throw new Error("build-browser-virtuals: empty define bundle");
    return code;
  } finally {
    await bundle.close();
  }
}

async function main() {
  requireFile(runtimeEntry, "template-runtime.ts");
  requireFile(composeEntry, "composition.ts");
  requireFile(typesEntry, "@superimg/types dist");
  requireFile(interactiveEntry, "@superimg/interactive authoring source");
  requireFile(join(stdlibDist, "index.js"), "stdlib index.js");
  requireFile(join(stdlibDist, "arrange", "index.js"), "stdlib arrange");
  requireFile(join(stdlibDist, "tree", "index.js"), "stdlib tree");
  requireFile(join(stdlibDist, "code.js"), "stdlib code.js");
  requireFile(join(stdlibDist, "code", "index.js"), "stdlib code/index.js");
  requireFile(join(stdlibDist, "cue", "index.js"), "stdlib cue");
  requireFile(join(stdlibDist, "text.js"), "stdlib text.js");
  requireFile(join(stdlibDist, "pixel.js"), "stdlib pixel");
  requireFile(join(stdlibDist, "charts", "index.js"), "stdlib charts");

  console.log("Building browser virtual modules from real sources...");

  const sourceHash = computeSourceHash();

  const [
    runtimeCode,
    defineCode,
    interactiveCode,
    composeCode,
    stdlibBarrelCode,
    arrangeCode,
    sceneCode,
    pixelCode,
    chartsCode,
    stdlibCode,
    codeStudioCode,
  ] = await Promise.all([
    bundleEntry(runtimeEntry, "template-runtime"),
    bundleDefineOnly(),
    bundleEntry(interactiveEntry, "interactive authoring"),
    bundleEntry(composeEntry, "composition authoring"),
    bundleEntry(join(stdlibDist, "index.js"), "stdlib barrel"),
    bundleEntry(join(stdlibDist, "arrange", "index.js"), "arrange"),
    bundleEntry(join(stdlibDist, "tree", "index.js"), "scene"),
    bundleEntry(join(stdlibDist, "pixel.js"), "pixel"),
    bundleEntry(join(stdlibDist, "charts", "index.js"), "charts"),
    bundleEntry(join(stdlibDist, "code.js"), "stdlib code"),
    bundleEntry(join(stdlibDist, "code", "index.js"), "code studio"),
  ]);

  const packs = await Promise.all(packEntries.map(async entry => {
    const name = entry.split(".").at(-2);
    return ["\0stdlib-pack/" + name, await bundleEntry(entry, "stdlib/" + name)];
  }));
  const modules = {
    ...Object.fromEntries(packs),
    "\0superimg-virtual": runtimeCode,
    "\0superimg-define": defineCode,
    "\0superimg-interactive": interactiveCode,
    "\0superimg-compose": composeCode,
    "\0stdlib-barrel": stdlibBarrelCode,
    "\0stdlib-arrange": arrangeCode,
    "\0stdlib-scene": sceneCode,
    "\0stdlib-code": stdlibCode,
    "\0stdlib-code-studio": codeStudioCode,
    "\0stdlib-cue": readFileSync(join(stdlibDist, "cue", "index.js"), "utf8"),
    "\0stdlib-text": readFileSync(join(stdlibDist, "text.js"), "utf8"),
    "\0stdlib-pixel": pixelCode,
    "\0stdlib-charts": chartsCode,
    "\0stdlib-noop": "export {}",
  };

  const body = `// AUTO-GENERATED by scripts/build-browser-virtuals.mjs — do not edit
// source-hash: ${sourceHash}
// Regenerate: pnpm run build (or node scripts/build-browser-virtuals.mjs)

export const BROWSER_VIRTUALS_SOURCE_HASH = ${JSON.stringify(sourceHash)};

export const BROWSER_VIRTUAL_MODULES: Record<string, string> = ${JSON.stringify(modules, null, 2)};
`;

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, body);

  mkdirSync(dirname(hashPath), { recursive: true });
  writeFileSync(hashPath, sourceHash + "\n");

  console.log(`Wrote ${outPath}`);
  console.log(`  superimg-virtual: ${runtimeCode.length} bytes`);
  console.log(`  superimg-define:  ${defineCode.length} bytes`);
  console.log(`  superimg-interactive: ${interactiveCode.length} bytes`);
  console.log(`  source-hash: ${sourceHash}`);
}

const isMain =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
