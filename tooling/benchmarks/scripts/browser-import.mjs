import { readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { rolldown } from "rolldown";
import { sha256 } from "./run-support.mjs";

// Bundle a real named binding. An absent entry or export must fail the check,
// even if another entry in the same distribution happens to exist.
export async function measureBrowserImport(root, subpath, binding) {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const specifier = pkg.name + "/" + subpath;
  const target = pkg.exports["./" + subpath]?.browser;
  if (!target) throw new Error("Missing browser export for " + specifier);
  const entry = resolve(root, target);
  const fixture = "virtual:superimg-consumer";
  const bundle = await rolldown({
    input: fixture, platform: "browser", external: [/^react(?:-dom)?(?:\/|$)/],
    onwarn(warning, warn) {
      if (warning.code === "UNRESOLVED_IMPORT") throw new Error(warning.message);
      if (warning.code !== "MODULE_LEVEL_DIRECTIVE") warn(warning);
    },
    plugins: [{
      name: "public-browser-import",
      resolveId(id) {
        if (id === fixture) return id;
        if (id === specifier) return entry;
      },
      load(id) {
        if (id === fixture) return `export { ${binding} } from ${JSON.stringify(specifier)};`;
      },
    }],
  });
  try {
    const { output } = await bundle.generate({ format: "es", minify: true, codeSplitting: true });
    const chunks = new Map(output.filter(c => c.type === "chunk").map(c => [c.fileName, c]));
    const main = [...chunks.values()].find(c => c.isEntry);
    if (!main?.exports.includes(binding)) throw new Error("Missing named export " + binding);
    const eager = new Set();
    function visit(chunk) {
      if (eager.has(chunk)) return;
      eager.add(chunk);
      for (const id of chunk.imports) if (chunks.has(id)) visit(chunks.get(id));
    }
    visit(main);
    const inputs = [...new Set([...eager].flatMap(c => Object.keys(c.modules)))]
      .filter(id => id !== fixture && id.startsWith(root + "/")).sort()
      .map(id => ({ path: relative(root, id), sha256: sha256(readFileSync(id)) }));
    const gzip = c => gzipSync(c.code, { level: 9 }).length;
    return {
      entry: target, binding, inputs,
      rawBytes: [...eager].reduce((n, c) => n + Buffer.byteLength(c.code), 0),
      gzipBytes: [...eager].reduce((n, c) => n + gzip(c), 0),
      allChunksGzipBytes: [...chunks.values()].reduce((n, c) => n + gzip(c), 0),
    };
  } finally {
    await bundle.close();
  }
}
