import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { bundleMediaProgram } from "./bundler.js";

const directories: string[] = [];
afterEach(async () => { await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true }))); });

// Rolldown can still log while the bundle closes (for example plugin timings when concurrent builds are slow).
// That log must not hit the diagnostics already returned and frozen in the result.
it("accepts a log emitted while the bundle closes after the result is built", async () => {
  const directory = await mkdtemp(join(tmpdir(), "superimg-late-log-")); directories.push(directory);
  const entry = join(directory, "card.media.ts");
  await writeFile(entry, 'import { image, Html } from "@foxworth/superimg"; export default image({ render: () => Html({ html: "ok" }) });');
  const lateWarn: import("rolldown").Plugin = { name: "late-warn", closeBundle() { this.warn("late close warning"); } };

  const results = await Promise.all([0, 1, 2].map(() => bundleMediaProgram(entry, { plugins: [lateWarn] })));
  for (const result of results) {
    expect(result.code).toContain("ok");
    expect(Object.isFrozen(result.diagnostics)).toBe(true);
  }
});
