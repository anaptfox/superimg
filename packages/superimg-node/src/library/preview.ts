// Preview uses the same captured source bytes and path-free declarations as IR.
import { collectSpecifiersFromSource } from "./source-graph.js";
import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import type { Plugin } from "rolldown";
import type { DeterministicMediaValue, AssetDeclaration, FontInput } from "@superimg/types";

export function isAuthored(root: string, path: string) {
  const rel = relative(root, path);
  return rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel) && !rel.split(sep).includes("node_modules");
}

/** Bare package dependencies may be linked. Authored relative imports stay local. */
export function previewImports(root: string): Plugin {
  return {
    name: "superimg-preview-imports",
    // The synthetic program entry also visits resolved packages by absolute path.
    // Only check absolute imports written in the authored module itself.
    transform(code, importer) {
      if (!isAbsolute(importer) || !isAuthored(root, importer)) return null;
      for (const id of collectSpecifiersFromSource(importer, code)) {
        if (isAbsolute(id) && !isAuthored(root, id)) throw new Error("Authored import escapes the selected project root: " + id);
      }
      return null;
    },
    resolveId: { order: "pre", async handler(id, importer, options) {
      if (!importer || !isAbsolute(importer) || !isAuthored(root, importer)) return null;
      if (id.startsWith("file:")) throw new Error("Authored file URL imports cannot be frozen");
      if (!id.startsWith(".") && !(isAbsolute(id) && isAuthored(root, id))) return null;
      const path = resolve(dirname(importer), id.split("?")[0]!);
      if (!isAuthored(root, path)) throw new Error("Authored import escapes the selected project root: " + id);
      const result = await this.resolve(id, importer, { ...options, skipSelf: true });
      if (result && isAbsolute(result.id) && !isAuthored(root, await realpath(result.id.split("?")[0]!))) {
        throw new Error("Authored import resolves outside the selected project root: " + id);
      }
      return result;
    } },
  };
}

export function previewDependencies(root: string, reads: ReadonlyMap<string, string>) {
  const files = Object.freeze([...reads].filter(([path]) => isAbsolute(path) && !isAuthored(root, path))
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([id, bytes]) => Object.freeze({ id, sha256: createHash("sha256").update(bytes).digest("hex") })));
  return Object.freeze({
    files,
    async verify() {
      for (const file of files) {
        if (createHash("sha256").update(await readFile(file.id)).digest("hex") !== file.sha256) {
          throw new Error("Preview dependency changed: " + file.id);
        }
      }
    },
  });
}

function dataUrl(bytes: Uint8Array, mime: string) {
  return "data:" + mime + ";base64," + Buffer.from(bytes).toString("base64");
}

export function previewResources(media: DeterministicMediaValue) {
  const assets = Object.entries(media.config?.assets ?? {}).map(([name, asset]): [string, AssetDeclaration] =>
    [name, "bytes" in asset ? { ...asset, bytes: new Uint8Array(asset.bytes) } : { ...asset, url: String(asset.url) }]);
  const fonts = structuredClone(media.config?.fonts);
  function forRuntime() {
    return {
      assets: structuredClone(Object.fromEntries(assets)),
      ...(fonts ? { fonts: structuredClone(fonts) } : {}),
    };
  }
  return Object.freeze({
    forRuntime,
    forBrowser() {
      const previewAssets = Object.fromEntries(assets.map(([name, asset]) =>
        [name, "bytes" in asset ? dataUrl(asset.bytes, asset.mimeType) : String(asset.url)]));
      const projected = fonts?.map((font): FontInput => {
        if ("kind" in font || typeof font.src === "string") return { ...font };
        return { ...font, src: dataUrl(new Uint8Array(font.src), "application/octet-stream") };
      });
      return { previewAssets, ...(projected ? { fonts: projected } : {}) };
    },
  });
}
