import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MEDIA_INTERACTION_IDS } from "../contracts.js";
import { createNodeMediaInteractionSession } from "./session.js";

describe("media.project.checkBatch + session compile cache + disk cache", () => {
  it("batches static checks with at:'auto', reports timingsMs, and hits disk cache on repeat", async () => {
    const root = mkdtempSync(join(tmpdir(), "superimg-check-batch-"));
    writeFileSync(
      join(root, "anim.media.ts"),
      `import { video, Fill, Stack, Text } from "@foxworth/superimg";
export default video({
  duration: "2s",
  fps: 30,
  render: () => Stack({ width: "fill", height: "fill" }, Fill({ color: "#111111" }), Text({ color: "#ffffff" }, "Hello")),
});
`,
    );
    writeFileSync(
      join(root, "card.media.ts"),
      `import { image, Fill, Text } from "@foxworth/superimg";
export default image({
  size: { width: 800, height: 400 },
  render: () => Fill({ color: "#111111" }, Text({ color: "#ffffff" }, "Still")),
});
`,
    );

    const session = await createNodeMediaInteractionSession({ projectRoot: root });
    try {
      const first = await session.mount.dispatch(
        {
          interactionId: MEDIA_INTERACTION_IDS.checkBatch,
          input: {
            sources: [{ source: "anim.media.ts" }, { source: "card.media.ts" }],
            cache: true,
          },
        },
        {},
      );
      expect(first.kind).toBe("media-project-check-batch");
      expect(first.ok).toBe(true);
      expect(first.results).toHaveLength(2);
      expect(first.results[0]!.cached).toBe(false);
      // Animated 2s@30fps -> 60 frames -> at:"auto" samples 3 frames (0, 30, 59)
      expect(first.results[0]!.coverage?.samples).toHaveLength(3);
      // Static image -> at:"auto" samples 1 frame (0)
      expect(first.results[1]!.coverage?.samples).toHaveLength(1);
      // Zero noisy findings on Fill + Stack + Text with approximate font
      expect(first.results[0]!.findings).toEqual([]);
      expect(first.results[1]!.findings).toEqual([]);
      expect(first.timingsMs?.total).toBeGreaterThanOrEqual(0);
      expect(first.results[0]!.timingsMs?.total).toBeGreaterThanOrEqual(0);

      // Second call hits the on-disk cache immediately!
      const second = await session.mount.dispatch(
        {
          interactionId: MEDIA_INTERACTION_IDS.checkBatch,
          input: {
            sources: [{ source: "anim.media.ts" }, { source: "card.media.ts" }],
            cache: true,
          },
        },
        {},
      );
      expect(second.ok).toBe(true);
      expect(second.results[0]!.cached).toBe(true);
      expect(second.results[1]!.cached).toBe(true);

      // Single-source describe + check reuses session compile cache (compile === 0)
      const single = await session.mount.dispatch(
        {
          interactionId: MEDIA_INTERACTION_IDS.check,
          input: { source: "anim.media.ts", at: ["0ms", "1000ms", "1967ms"] },
        },
        {},
      );
      expect(single.report.ok).toBe(true);
      expect(single.timingsMs?.compile).toBe(0);
      expect(single.report.coverage?.samples).toHaveLength(3);
    } finally {
      await session.dispose();
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  it("isolates per-item failures, echoes request identity, and keys the cache by data and salt", async () => {
    const root = mkdtempSync(join(tmpdir(), "superimg-check-batch-"));
    writeFileSync(
      join(root, "card.media.ts"),
      `import { image, Fill, Text } from "@foxworth/superimg";
export default image<{ title: string }>({
  size: { width: 800, height: 400 },
  sample: { title: "Still" },
  render: (ctx) => Fill({ color: "#111111" }, Text({ color: "#ffffff" }, ctx.data.title)),
});
`,
    );
    writeFileSync(join(root, "broken.media.ts"), `export default { this is not valid typescript`);

    const session = await createNodeMediaInteractionSession({ projectRoot: root });
    try {
      const batch = await session.mount.dispatch(
        {
          interactionId: MEDIA_INTERACTION_IDS.checkBatch,
          input: {
            sources: [
              { source: "card.media.ts", data: { title: "One" } },
              { source: "broken.media.ts" },
              { source: "missing.media.ts" },
              { source: "card.media.ts", data: { title: "Two" } },
            ],
            cache: true,
            cacheSalt: "lock:a",
          },
        },
        {},
      );
      expect(batch.results.map((r) => r.index)).toEqual([0, 1, 2, 3]);
      expect(batch.results.map((r) => r.requested)).toEqual([
        "card.media.ts", "broken.media.ts", "missing.media.ts", "card.media.ts",
      ]);
      expect(batch.ok).toBe(false);
      expect(batch.results[0]!.ok).toBe(true);
      expect(batch.results[0]!.cacheable).toBe(true);
      expect(batch.results[1]!.ok).toBe(false);
      expect(batch.results[1]!.error?.code).toBeTruthy();
      expect(batch.results[1]!.cacheable).toBe(false);
      expect(batch.results[2]!.error?.code).toBeTruthy();
      // Different data is a different cache entry, not a false hit.
      expect(batch.results[3]!.cached).toBe(false);

      const sameSalt = await session.mount.dispatch(
        {
          interactionId: MEDIA_INTERACTION_IDS.checkBatch,
          input: {
            sources: [{ source: "card.media.ts", data: { title: "Two" } }],
            cache: true,
            cacheSalt: "lock:a",
          },
        },
        {},
      );
      expect(sameSalt.results[0]!.cached).toBe(true);
      expect(sameSalt.results[0]!.index).toBe(0);

      const newSalt = await session.mount.dispatch(
        {
          interactionId: MEDIA_INTERACTION_IDS.checkBatch,
          input: {
            sources: [{ source: "card.media.ts", data: { title: "Two" } }],
            cache: true,
            cacheSalt: "lock:b",
          },
        },
        {},
      );
      expect(newSalt.results[0]!.cached).toBe(false);
      expect(newSalt.results[0]!.graphHash).not.toBe(sameSalt.results[0]!.graphHash);
    } finally {
      await session.dispose();
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);
});
