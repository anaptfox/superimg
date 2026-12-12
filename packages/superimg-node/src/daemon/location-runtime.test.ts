import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const bundlerGate = vi.hoisted(() => ({
  delayNext: false,
  started: undefined as (() => void) | undefined,
  release: undefined as (() => void) | undefined,
}));

vi.mock("@superimg/core/bundler", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@superimg/core/bundler")>();
  return {
    ...actual,
    bundleTemplateWithMap: async (...args: Parameters<typeof actual.bundleTemplateWithMap>) => {
      const result = await actual.bundleTemplateWithMap(...args);
      if (bundlerGate.delayNext) {
        bundlerGate.delayNext = false;
        bundlerGate.started?.();
        await new Promise<void>((resolve) => { bundlerGate.release = resolve; });
      }
      return result;
    },
  };
});

import { createLocationManager } from "./location-runtime.js";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("location compile cache", () => {
  it("revalidates imported inputs without watching and keeps unrelated entries warm", async () => {
    const root = mkdtempSync(join(tmpdir(), "superimg-location-cache-"));
    roots.push(root);
    writeFileSync(join(root, "package.json"), '{"type":"module"}\n');
    const helper = join(root, "size.ts");
    writeFileSync(helper, "export const width = 320;\n");
    writeFileSync(join(root, "scene.media.ts"), `
      import { video, Frame, Fill } from "superimg";
      import { width } from "./size.js";
      export default video({
        size: { width, height: 180 }, fps: 1, duration: "1s",
        render(ctx) { return Frame({ width: ctx.width, height: ctx.height }, Fill({ color: "#000" })); },
      });
    `);
    const observations = { publish: vi.fn() };
    const manager = createLocationManager({ observations: observations as never, watch: false });
    try {
      const location = await manager.getOrOpen(root);
      const first = await location.compileEntry("scene.media.ts");
      expect((first.module as { config?: { width?: number } }).config?.width).toBe(320);

      const unrelated = join(root, "unrelated.ts");
      writeFileSync(unrelated, "export const marker = 1;\n");
      location.invalidate(unrelated);
      expect(await location.compileEntry("scene.media.ts")).toBe(first);

      writeFileSync(helper, "export const width = 400;\n");
      const changed = await location.compileEntry("scene.media.ts");
      expect(changed).not.toBe(first);
      expect((changed.module as { config?: { width?: number } }).config?.width).toBe(400);
    } finally {
      await manager.closeAll();
    }
  }, 20_000);

  it("does not publish a compile whose imported source changed while bundling", async () => {
    const root = mkdtempSync(join(tmpdir(), "superimg-location-race-"));
    roots.push(root);
    writeFileSync(join(root, "package.json"), '{"type":"module"}\n');
    const helper = join(root, "size.ts");
    writeFileSync(helper, "export const width = 320;\n");
    writeFileSync(join(root, "scene.media.ts"), `
      import { video, Frame, Fill } from "superimg";
      import { width } from "./size.js";
      export default video({
        size: { width, height: 180 }, fps: 1, duration: "1s",
        render(ctx) { return Frame({ width: ctx.width, height: ctx.height }, Fill({ color: "#000" })); },
      });
    `);
    const manager = createLocationManager({ observations: { publish() {} } as never, watch: false });
    try {
      const location = await manager.getOrOpen(root);
      let bundlingCaptured!: () => void;
      const captured = new Promise<void>((resolve) => { bundlingCaptured = resolve; });
      bundlerGate.started = bundlingCaptured;
      bundlerGate.delayNext = true;
      const pending = location.compileEntry("scene.media.ts");
      await captured;
      writeFileSync(helper, "export const width = 400;\n");
      bundlerGate.release?.();
      const result = await pending;
      expect((result.module as { config?: { width?: number } }).config?.width).toBe(400);
      expect(location.compiled.get(result.entryPath)).toBe(result);
    } finally {
      bundlerGate.delayNext = false;
      bundlerGate.release?.();
      await manager.closeAll();
    }
  }, 20_000);
});
