import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { prepareSource } from "./prepare-source.js";

it("prepares singular IR using verified entry and imported source overrides", async () => {
  const root = await mkdtemp(join(tmpdir(), "superimg-prepare-"));
  try {
    await writeFile(join(root, "helper.ts"), 'export const width = 40;');
    await writeFile(join(root, "scene.media.ts"), `import { image, Html } from '@foxworth/superimg'; import { width } from './helper'; export default image({ size: { width, height: 30 }, render: () => Html({ id: 'box', width, height: 30, html: 'hi' }) });`);
    const text = 'export const width = 80;';
    const result = await prepareSource(root, "scene", { kind: "singular", overrides: { "helper.ts": text } });
    expect(result.ir.canvas.width).toBe(80);
    expect(result.sourceHashes["helper.ts"]).toBe(createHash("sha256").update(text).digest("hex"));
    await expect(prepareSource(root, "scene", { kind: "singular", overrides: { "../helper.ts": text } })).rejects.toThrow(/Invalid project-relative/);
  } finally { await rm(root, { recursive: true, force: true }); }
}, 30000);

it("shares unsaved imports across IR and ESM and snapshots preview resources", async () => {
  const { mkdir, readFile, symlink, realpath } = await import("node:fs/promises");
  const base = await realpath(await mkdtemp(join(tmpdir(), "superimg-preview-")));
  const root = join(base, "app");
  try {
    await mkdir(join(root, "assets"), { recursive: true });
    await mkdir(join(root, "node_modules"));
    await mkdir(join(base, "brand"));
    await writeFile(join(base, "brand/package.json"), '{"name":"brand","type":"module","exports":"./index.js"}');
    const dep = join(base, "brand/index.js");
    await writeFile(dep, 'export const color = "red";');
    await symlink(join(base, "brand"), join(root, "node_modules/brand"));
    await writeFile(join(root, "assets/title.txt"), "old");
    await writeFile(join(root, "helper.ts"), "export const width = 40;");
    await writeFile(join(root, "scene.media.ts"), `import { image, Frame, Fill } from "@foxworth/superimg"; import { width } from "./helper"; import { color } from "brand"; export default image({ size: {width,height:30}, render: () => Frame({width,height:30},Fill({color})) });`);
    const result = await prepareSource(root, "scene", { kind: "singular", preview: true, overrides: { "helper.ts": "export const width = 80;" } });
    const esm = await import(/* @vite-ignore */ "data:text/javascript;base64," + Buffer.from(result.browserBundleCode).toString("base64"));
    expect(result.browserBundleCode).not.toMatch(/sourceMappingURL=.*\.map\s*$/);
    expect(esm.default.config.width).toBe(80);
    expect(result.ir.canvas.width).toBe(80);
    expect(await readFile(join(root, "helper.ts"), "utf8")).toContain("40");
    expect(result.dependencies.files.map(file => file.id)).toContain(dep);
    const asset = result.resources.forRuntime().assets["title.txt"]!;
    if (!("bytes" in asset)) throw Error("asset was not retained");
    asset.bytes.fill(0);
    await writeFile(join(root, "assets/title.txt"), "new");
    expect(result.resources.forBrowser().previewAssets["title.txt"]).toMatch(/;base64,b2xk$/);
    await writeFile(dep, 'export const color = "blue";');
    await expect(result.dependencies.verify()).rejects.toThrow(/changed/);
    await expect(prepareSource(root, "scene", { kind: "singular", preview: true, overrides: {
      "scene.media.ts": (await readFile(join(root, "scene.media.ts"), "utf8")).replace('"brand"', '"../brand/index.js"'),
    } })).rejects.toThrow(/escapes/);
  } finally { await rm(base, { recursive: true, force: true }); }
}, 30000);
