import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
it("keeps low-level engine and encoder bindings internal", () => {
  const entry = readFileSync(join(__dirname, "index.ts"), "utf8");
  const internal = readFileSync(join(__dirname, "internal.ts"), "utf8");
  expect(entry).not.toContain("NativeEngine");
  expect(internal).toContain("NativeEngine");
  expect(internal).toContain("FfmpegGifEncoder");
});
