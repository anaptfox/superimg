// @vitest-environment node

// These built Node entrypoints resolve colocated assets with file: URLs.
// Keep their imports outside happy-dom's browser URL environment.
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { collectSourceImports } from "@superimg/build-config/scan-imports";

const __dirname = dirname(fileURLToPath(import.meta.url));
const distRoot = join(__dirname, "..", "..", "dist");
const pkg = JSON.parse(
  readFileSync(join(__dirname, "..", "..", "package.json"), "utf8"),
);

/** Built artifacts that must be importable in Node after `pnpm run build`. */
const distEntrypoints = [
  ["index", "index.js"],
  ["stdlib", "stdlib.js"],
  ["compose", "compose.js"],
  ["scene", "scene.js"],
  ["charts", "charts.js"],
  ["arrange", "arrange.js"],
  ["code", "code.js"],
  ["destinations", "destinations.js"],
  ["transcript", "transcript.js"],
  ["review", "review.js"],
  ["ir", "ir.js"],
  ["runtime.node", "runtime.node.js"],
  ["runtime.browser", "runtime.browser.js"],
  ["runtime.edge", "runtime.edge.js"],
  ["runtime/html", "runtime/html.js"],
  ["browser-export", "browser-export.js"],
  ["bundler-browser", "bundler-browser.js"],
  ["player", "player.js"],
  ["interactive", "interactive.js"],
  ["inspection", "inspection.js"],
  ["react/index", "react/index.js"],
  ["react/react-server", "react/react-server.js"],
  ["react/compile", "react/compile.js"],
  ["frameworks/next", "frameworks/next.js"],
  ["frameworks/next.react-server", "frameworks/next.react-server.js"],
  ["frameworks/astro", "frameworks/astro.js"],
  ["frameworks/react-router", "frameworks/react-router.js"],
  ["frameworks/tanstack-start", "frameworks/tanstack-start.js"],
  ["frameworks/docusaurus", "frameworks/docusaurus.js"],
] as const;

function walkRelativeGraph(entryRel: string, seen = new Set<string>()): Set<string> {
  if (seen.has(entryRel)) return seen;
  const abs = join(distRoot, entryRel);
  seen.add(entryRel);
  const source = readFileSync(abs, "utf8");
  for (const specifier of collectSourceImports(source)) {
    if (!specifier.startsWith(".")) continue;
    const dependency = resolve(dirname(abs), specifier);
    if (!dependency.endsWith(".js")) continue;
    walkRelativeGraph(dependency.slice(distRoot.length + 1), seen);
  }
  return seen;
}

describe("built dist entrypoints load", () => {
  for (const [name, file] of distEntrypoints) {
    it(name, async () => {
      const mod = await import(pathToFileURL(join(distRoot, file)).href);
      expect(mod).toBeDefined();
    });
  }

  it("runtime.edge loads document-only without a WASM asset loader", async () => {
    const source = readFileSync(join(distRoot, "runtime.edge.js"), "utf8");
    expect(source).not.toContain("@resvg/resvg-wasm");
    expect(source).not.toContain("index_bg.wasm");
    const edge = await import(pathToFileURL(join(distRoot, "runtime.edge.js")).href);
    const runtime = await edge.init();
    expect(runtime.capabilities.documents).toEqual(["html", "svg"]);
    expect(runtime.capabilities.rasters).toEqual([]);
    await runtime.dispose();
  });

  it("runtime.html renders synchronously without ambient capability access", async () => {
    const graph = walkRelativeGraph("runtime/html.js");
    const policyHits: string[] = [];
    for (const file of graph) {
      const source = readFileSync(join(distRoot, file), "utf8");
      if (/\bfetch\s*\(/u.test(source)) policyHits.push(`${file}: direct-fetch`);
      if (/\benv\s*(?:\.|\[)/u.test(source)) policyHits.push(`${file}: ambient-env`);
      if (/from\s+["']node:/u.test(source)) policyHits.push(`${file}: node-import`);
    }
    expect(policyHits).toEqual([]);

    const [htmlRuntime, root] = await Promise.all([
      import(pathToFileURL(join(distRoot, "runtime/html.js")).href),
      import(pathToFileURL(join(distRoot, "index.js")).href),
    ]);
    expect(htmlRuntime.renderToHtml).toBeTypeOf("function");
    const media = root.image({
      size: { width: 64, height: 32 },
      fonts: [root.googleFont("Inter:wght@400")],
      render: () => root.Html({ html: "<main>pure html</main>" }),
    });
    const html = htmlRuntime.renderToHtml({ media });
    expect(html).toContain("pure html");
  });

  it("initializes the Node runtime without resolving the native video codec", () => {
    const entryUrl = pathToFileURL(join(distRoot, "runtime.node.js")).href;
    const script = `
      import Module from "node:module";
      const originalLoad = Module._load;
      Module._load = function (request, parent, isMain) {
        if (request === "node-av" || request.startsWith("@seydx/node-av-")) {
          throw new Error("native video codec must stay lazy: " + request);
        }
        return originalLoad.call(this, request, parent, isMain);
      };
      const api = await import(${JSON.stringify(entryUrl)});
      const runtime = await api.init();
      await runtime.dispose();
    `;

    expect(() =>
      execFileSync(process.execPath, ["--input-type=module", "--eval", script], {
        stdio: "pipe",
      }),
    ).not.toThrow();
  });

  it("typechecks bundled dist declarations for MediaChild / MediaNode assignability", () => {
    const dir = mkdtempSync(join(tmpdir(), "superimg-dts-consumer-"));
    try {
      const rootDts = join(distRoot, "index.js");
      const codeDts = join(distRoot, "code.js");
      const consumerFile = join(dir, "consumer.ts");
      writeFileSync(
        consumerFile,
        [
          `import { Frame, Vector, vector, type MediaChild, type MediaNode } from ${JSON.stringify(rootDts)};`,
          `import { Code } from ${JSON.stringify(codeDts)};`,
          `const c: MediaChild = vector.rect({ width: 10, height: 10 });`,
          `const g: MediaNode = vector.group({ blendMode: "darken" }, c, vector.circle({ cx: 5, cy: 5, r: 4 }));`,
          `const v: MediaNode = Vector({ width: 100, height: 100 }, g);`,
          `const k: MediaChild = Code({ code: "const x = 1;", blendMode: "multiply" });`,
          `export const root: MediaNode = Frame({ width: 100, height: 100, blendMode: "screen" }, v, k);`,
        ].join("\n"),
        "utf8",
      );
      const repoRoot = resolve(__dirname, "..", "..", "..", "..");
      const tscBin = join(repoRoot, "node_modules", ".bin", "tsc");
      execFileSync(
        tscBin,
        [
          "--noEmit",
          "--strict",
          "--target",
          "ES2022",
          "--module",
          "NodeNext",
          "--moduleResolution",
          "NodeNext",
          "--skipLibCheck",
          consumerFile,
        ],
        { cwd: dir, stdio: "pipe", encoding: "utf8" },
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

});

describe("clean-break public runtime surfaces", () => {
  it("publishes one semantic authoring surface from root", async () => {
    const root = await import(pathToFileURL(join(distRoot, "index.js")).href);
    for (const name of ["Frame", "Stack", "Text", "Vector", "vector", "Plate"] as const) {
      expect(root[name]).toBeDefined();
    }
    expect(root.isMediaElement(root.Frame({ width: 1, height: 1 }))).toBe(true);
    expect(root.isMediaElement({ type: "Frame" })).toBe(false);
    expect(root.isMediaElement(null)).toBe(false);
    for (const name of ["Card", "LowerThird", "Caption"] as const) {
      expect(name in root).toBe(false);
    }
  });

  it("destinations exposes the schema-0 organic catalog", async () => {
    const mod = await import(pathToFileURL(join(distRoot, "destinations.js")).href);
    expect(mod.ORGANIC_DESTINATIONS.youtube.schemaVersion).toBe(0);
    expect(mod.getDestination("youtube").id).toBe("youtube");
  });

  it("exposes unified stdlib barrel and authoring primitives", async () => {
    const [root, stdlib, scene, compose] = await Promise.all([
      import(pathToFileURL(join(distRoot, "index.js")).href),
      import(pathToFileURL(join(distRoot, "stdlib.js")).href),
      import(pathToFileURL(join(distRoot, "scene.js")).href),
      import(pathToFileURL(join(distRoot, "compose.js")).href),
    ]);
    expect(root.svgFragment).toBeTypeOf("function");
    expect(stdlib.span).toBeTypeOf("function");
    expect(stdlib.env).toBeTypeOf("function");
    expect(stdlib.seededRandom).toBeTypeOf("function");
    expect(stdlib.clamp).toBeTypeOf("function");
    expect(stdlib.easeOutCubic).toBeTypeOf("function");
    expect(stdlib.mix).toBeTypeOf("function");
    expect(stdlib.onN).toBeTypeOf("function");
    expect(stdlib.getSafeBox).toBeTypeOf("function");
    expect(scene.visual).toBeTypeOf("function");
    expect(scene.Scene).toBeTypeOf("function");
    expect(scene.Instance).toBeTypeOf("function");
    expect(compose.sequence).toBeTypeOf("function");
    expect(compose.time).toBeTypeOf("function");
    expect(compose.present).toBeTypeOf("function");
    expect(compose.prepareProgram).toBeTypeOf("function");
  });

  it("separates framework-neutral playback, interactive runtime, and React", async () => {
    const [interactive, react, player] = await Promise.all([
      import(pathToFileURL(join(distRoot, "interactive.js")).href),
      import(pathToFileURL(join(distRoot, "react/index.js")).href),
      import(pathToFileURL(join(distRoot, "player.js")).href),
    ]);
    expect(interactive.defineInteractive).toBeTypeOf("function");
    expect(interactive.study).toBeTypeOf("function");
    expect(interactive.createInteractivePlayer).toBeTypeOf("function");
    expect(interactive).not.toHaveProperty("InteractivePlayer");
    expect(react.InteractivePlayer).toBeTypeOf("function");
    expect(react.Player).toBeTypeOf("function");
    expect(react.MediaFrame).toBeTypeOf("function");
    expect(player.createDomPlayer).toBeTypeOf("function");
    expect(player.Player).toBeTypeOf("function");
    expect(player.mountMediaScrubber).toBeTypeOf("function");
    expect(player.renderMediaFrameHtml).toBeTypeOf("function");
  });

  it("keeps authoring and framework-neutral entry graphs free of React", () => {
    for (const entry of ["index.js", "stdlib.js", "interactive.js", "player.js"]) {
      const graph = walkRelativeGraph(entry);
      const imports = [...graph].flatMap((file) => collectSourceImports(readFileSync(join(distRoot, file), "utf8")));
      expect(imports.filter((specifier) => /^(?:react|react-dom)(?:\/|$)/.test(specifier))).toEqual([]);
    }
  });

  it("separates runtime values and passive playback", async () => {
    const [runtime, player] = await Promise.all([
      import(pathToFileURL(join(distRoot, "runtime.node.js")).href),
      import(pathToFileURL(join(distRoot, "player.js")).href),
    ]);
    expect(runtime.exportMedia).toBeTypeOf("function");
    expect(runtime.SuperImgError).toBeTypeOf("function");
    expect(player.Player).toBeTypeOf("function");
  });

  it("keeps React source compilation behind its opt-in subpath", async () => {
    const [react, compile] = await Promise.all([
      import(pathToFileURL(join(distRoot, "react/index.js")).href),
      import(pathToFileURL(join(distRoot, "react/compile.js")).href),
    ]);

    expect(react.Player).toBeTypeOf("function");
    expect("CompilingPlayer" in react).toBe(false);
    expect("useCompiler" in react).toBe(false);
    expect("useCompiledMedia" in react).toBe(false);
    expect(compile.CompilingPlayer).toBeTypeOf("function");
    expect(compile.useCompiler).toBeTypeOf("function");
    expect(compile.useCompiledMedia).toBeTypeOf("function");
  });
});

describe("package.json exports map", () => {
  it("declares consolidated v0.2 primary and framework subpaths", () => {
    const keys = Object.keys(pkg.exports);
    for (const required of [
      ".",
      "./pixel",
      "./stdlib",
      "./compose",
      "./scene",
      "./charts",
      "./arrange",
      "./code",
      "./destinations",
      "./transcript",
      "./review",
      "./ir",
      "./runtime",
      "./runtime/html",
      "./runtime/edge-raster",
      "./player",
      "./interactive",
      "./inspection",
      "./inspection/boundary",
      "./browser-export",
      "./react",
      "./react/compile",
      "./vite",
      "./next",
      "./astro",
      "./react-router",
      "./tanstack-start",
      "./docusaurus",
    ]) {
      expect(keys).toContain(required);
    }
    for (const removed of [
      "./define",
      "./node",
      "./browser",
      "./edge",
      "./server",
      "./adapters",
      "./bundler",
      "./compile",
      "./export",
      "./runtime-web",
      "./react/export",
      "./react/player",
      "./react/interactive",
      "./react/session",
      "./player/dom",
      "./player/scrubber",
      "./player/program",
      "./player/deck",
      "./composition/prepare",
      "./interactive/define",
      "./interactive/player",
      "./runtime/describe",
      "./stdlib/math",
      "./stdlib/easing",
      "./stdlib/text",
      "./stdlib/code",
      "./stdlib/arrange",
      "./stdlib/cue",
      "./operations",
    ]) {
      expect(keys).not.toContain(removed);
    }
  });

  it("maps one runtime declaration to conditional implementations", () => {
    expect(pkg.exports["./runtime"]).toMatchObject({
      types: "./dist/runtime.d.ts",
      node: "./dist/runtime.node.js",
      browser: "./dist/runtime.browser.js",
      workerd: "./dist/runtime.edge.js",
    });
    expect(pkg.exports["./operations"]).toBeUndefined();
    expect(pkg.exports["./runtime/html"]).toMatchObject({
      types: "./dist/runtime/html.d.ts",
      workerd: "./dist/runtime/html.js",
      node: "./dist/runtime/html.js",
    });
  });

  it("does not publish a CLI bin", () => {
    expect(pkg.bin).toBeUndefined();
  });
});
