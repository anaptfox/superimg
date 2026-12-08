import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "vite";
import { expect, it } from "vitest";
import { pretokenizeCodeFile } from "@superimg/core/bundler";
import { superimgCodeVite } from "./vite.js";

it("pre-tokenizes a snippet through the Vite client and SSR pipelines and follows edits", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "superimg-vite-code-")));
  const fixture = join(root, "fixture.ts");
  const server = await createServer({
    root,
    configFile: false,
    plugins: [superimgCodeVite()],
    server: { middlewareMode: true, watch: null },
  });
  try {
    await writeFile(fixture, "// !focus\nconst initial = 42;\n");
    await writeFile(join(root, "entry.ts"), 'export { default } from "./fixture.ts?superimg-code&theme=nord";');
    const first = (await server.ssrLoadModule("/entry.ts")).default;
    expect(first).toEqual(await pretokenizeCodeFile(fixture, { theme: "nord" }));
    expect(first.directives.focusLines).toEqual([1]);
    const client = await server.transformRequest("/entry.ts");
    const snippetUrl = client?.code.match(/"([^"]*superimg-vite-code:[^"]+)"/)?.[1];
    expect(snippetUrl).toBeDefined();
    const snippetId = snippetUrl!.replace(/^\/@id\/__x00__/, "\0");
    expect((await server.transformRequest(snippetId))?.code).toContain("highlighted-code");

    await writeFile(join(root, "fixture.json"), '{"n":42}');
    await writeFile(join(root, "json-entry.ts"), 'export { default } from "./fixture.json?superimg-code";');
    expect((await server.ssrLoadModule("/json-entry.ts")).default.kind).toBe("highlighted-code");

    await writeFile(fixture, "const next = 43;\n");
    // Use Vite's normal watcher event path without waiting on platform delivery.
    server.watcher.emit("change", fixture);
    await expect.poll(async () => (await server.ssrLoadModule("/entry.ts")).default.lines[0].tokens[2].text).toBe("next");
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});
