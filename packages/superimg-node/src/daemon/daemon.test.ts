import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runHarnessCli } from "@foxworth/boundary/harness/node";
import {
  connectSuperImgDaemon,
  createBlobStore,
  createShadowSnapshot,
  createSuperImgDaemon,
  diffShadowSnapshot,
  listShadowSnapshots,
  revertToShadowSnapshot,
  startSuperImgDaemon,
  SUPERIMG_CORE_OPS,
  SUPERIMG_DAEMON_GRANT_PRESETS,
} from "./index.js";

const tempDirs: string[] = [];
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function writeSampleMedia(dir: string, filename = "intro.media.ts", title = "Daemon Hello"): string {
  const entry = join(dir, filename);
  writeFileSync(
    entry,
    `import { video, Frame, Fill, Text } from "superimg";

export default video({
  size: { width: 800, height: 600 },
  fps: 30,
  duration: "2s",
  sample: { title: ${JSON.stringify(title)} },
  render(ctx) {
    return Frame(
      { width: ctx.width, height: ctx.height, entity: "stage" },
      Fill({ color: "#0b1020" }),
      Text({ color: "#ffffff", entity: "headline", sourceRef: "${filename}:10" }, String(ctx.data.title)),
    );
  },
});
`,
    "utf8",
  );
  return entry;
}

describe("BlobStore", () => {
  it("stores content-addressed blobs and serves HTTP Range requests", async () => {
    const dir = makeTempDir("superimg-blobs-");
    const store = createBlobStore(dir);
    const stored = store.put("0123456789abcdef", "text/plain");
    expect(stored.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(stored.bytes).toBe(16);
    expect(stored.url).toBe(`/blobs/${stored.sha256}`);

    const full = store.handleRequest(new Request(`http://local${stored.url}`), stored.sha256);
    expect(full.status).toBe(200);
    expect(await full.text()).toBe("0123456789abcdef");

    const partial = store.handleRequest(
      new Request(`http://local${stored.url}`, { headers: { Range: "bytes=4-9" } }),
      stored.sha256,
    );
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe("bytes 4-9/16");
    expect(await partial.text()).toBe("456789");
  });
});

describe("Shadow-Git Snapshots & Revert", () => {
  it("captures snapshots without creating .git, diffs changes, and reverts cleanly", () => {
    const project = makeTempDir("superimg-shadow-");
    const fileA = join(project, "scene.txt");
    writeFileSync(fileA, "version-1\n");

    const s1 = createShadowSnapshot(project, { label: "initial", visualHashes: { main: "abc" } });
    expect(s1.sha).toMatch(/^[a-f0-9]{40}$/);
    expect(existsSync(join(project, ".git"))).toBe(false);
    expect(listShadowSnapshots(project)).toHaveLength(1);

    writeFileSync(fileA, "version-2\n");
    const diff = diffShadowSnapshot(project, s1.sha);
    expect(diff.files).toEqual([{ status: "M", path: "scene.txt" }]);

    const reverted = revertToShadowSnapshot(project, s1.sha);
    expect(reverted.revertedTo).toBe(s1.sha);
    expect(readFileSync(fileA, "utf8")).toBe("version-1\n");
  });
});

describe("superimgd Warm Harness Server, Grants, Surface CAS & Local Daemon", () => {
  it("exposes canonical Sigil interaction authority through daemon plugin discovery", async () => {
    const stateDir = makeTempDir("superimg-daemon-plugin-state-");
    const project = makeTempDir("superimg-daemon-plugin-proj-");
    writeSampleMedia(project);
    writeFileSync(join(project, "superimg.config.ts"), `export default {
      plugins: [{
        id: "daemon.requester",
        version: "1.0.0",
        realizedExports: ["transform"],
        asks: { request: ["proposeEdit"] },
        source: \`export default { transform(input) { return { code: input.sourceText }; } };\`,
      }],
    };`);

    const daemon = await createSuperImgDaemon({ stateDir, defaultLocation: project, watch: false });
    try {
      const result = await daemon.createOwnerClient(project).invoke<{
        plugins: Array<{ id: string; receipt: { authority: { interactions: Array<Record<string, unknown>> } } }>;
      }>("media.plugins.list", null);
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("expected plugin list to succeed");
      const plugin = result.value.plugins.find((entry) => entry.id === "daemon.requester");
      expect(plugin).toBeDefined();
      const interaction = plugin!.receipt.authority.interactions.find((entry) =>
        entry.seam === "ask" && entry.interactionId === "superimg.host.proposeEdit",
      );
      expect(interaction).toMatchObject({ seam: "ask", mode: "request" });
      expect(interaction?.contractDigest).toMatch(/^sha256:[a-f0-9]{64}$/u);
      expect(interaction?.controlDigest).toMatch(/^sha256:[a-f0-9]{64}$/u);
    } finally {
      await daemon.close();
    }
  });

  it("exposes 7 core ops, withholds ownerOnly accept from grants, streams authenticated blobs, and runs durable jobs", async () => {
    const stateDir = makeTempDir("superimg-daemon-state-");
    const project = makeTempDir("superimg-daemon-proj-");
    writeSampleMedia(project, "intro.media.ts", "Warm Daemon Scene");

    const daemon = await createSuperImgDaemon({
      stateDir,
      defaultLocation: project,
      watch: false,
    });

    try {
      const owner = daemon.createOwnerClient(project);

      // 1. Progressive 7-op discovery excludes ownerOnly `media.accept`
      const core = await owner.listCore();
      expect(core.ok).toBe(true);
      if (!core.ok) throw new Error("expected ok");
      expect(core.value.operations.map((o) => o.interactionId).sort()).toEqual([...SUPERIMG_CORE_OPS].sort());
      expect(core.value.operations.some((o) => o.interactionId === "media.accept")).toBe(false);

      // 2. status, inspect, frame, check
      const status = await owner.invoke<Record<string, unknown>>("status", {});
      expect(status.ok).toBe(true);

      const inspected = await owner.invoke<Record<string, unknown>>("inspect", { entry: "intro.media.ts" });
      if (!inspected.ok) throw new Error("inspect failed: " + JSON.stringify(inspected));
      expect(inspected.ok).toBe(true);

      const frameRes = await owner.invoke<Record<string, unknown>>("frame", {
        entry: "intro.media.ts",
        times: [0, 1],
        format: "contact-sheet",
      });
      expect(frameRes.ok).toBe(true);
      if (!frameRes.ok) throw new Error("expected frame ok");
      const framePayload = frameRes.value as { value: { blob: { url: string; sha256: string } } };
      const blobUrl = framePayload.value.blob.url;

      // Authenticated blob fetch succeeds; anonymous fails with 401; browser Origin fails with 403
      const anonBlob = await daemon.server.fetch(new Request(`http://superimg.local${blobUrl}`));
      expect(anonBlob.status).toBe(401);

      const crossOriginBlob = await daemon.server.fetch(
        new Request(`http://superimg.local${blobUrl}`, {
          headers: {
            Authorization: `Bearer ${daemon.ownerToken}`,
            Origin: "https://evil.example",
          },
        }),
      );
      expect(crossOriginBlob.status).toBe(403);

      const okBlob = await daemon.server.fetch(
        new Request(`http://superimg.local${blobUrl}`, {
          headers: { Authorization: `Bearer ${daemon.ownerToken}` },
        }),
      );
      expect(okBlob.status).toBe(200);
      expect(await okBlob.text()).toContain("Warm Daemon Scene");

      // 3. check (unified verify)
      const checked = await owner.invoke<Record<string, unknown>>("check", {
        entry: "intro.media.ts",
        times: [0, 1],
      });
      expect(checked.ok).toBe(true);

      // 4. edit (SpatialPin proposal) + owner-only two-phase acceptance
      const editRes = await owner.invoke<{ proposed: boolean; proposal: { id: string } }>("edit", {
        kind: "pin",
        entry: "intro.media.ts",
        note: "Nudge title higher",
        pin: { entity: "headline", normX: 0.5, normY: 0.3 },
      });
      expect(editRes.ok).toBe(true);
      if (!editRes.ok) throw new Error("expected edit ok");
      const proposalId = editRes.value.proposal.id;

      // Reviewer grant CANNOT invoke ownerOnly media.accept or media.export
      const { grant: reviewerGrant } = await daemon.grants.createGrant({
        label: "ci-reviewer",
        preset: "reviewer",
      });
      const reviewer = daemon.createGrantClient(reviewerGrant.token, project);
      const deniedAccept = await reviewer.invoke("accept", { action: "preview", proposalId });
      expect(deniedAccept.ok).toBe(false);
      expect((await reviewer.invoke("status", {})).ok).toBe(true);
      const deniedExport = await reviewer.invoke("export", { entry: "intro.media.ts", format: "svg" });
      expect(deniedExport.ok).toBe(false);

      // Every shipped preset can be issued, and no grant can hold direct export authority
      for (const preset of SUPERIMG_DAEMON_GRANT_PRESETS) {
        await expect(daemon.grants.createGrant({ label: preset.id, preset: preset.id })).resolves.toBeDefined();
      }
      await expect(daemon.grants.createGrant({ label: "export", interactions: ["media.export"] }))
        .rejects.toMatchObject({ code: "CONFIRMATION_REQUIRED" });

      // Owner preview -> apply succeeds cleanly
      const preview = await owner.invoke<{ previewToken: string }>("accept", {
        action: "preview",
        proposalId,
      });
      expect(preview.ok).toBe(true);
      if (!preview.ok) throw new Error("expected preview ok");
      const applied = await owner.invoke<{ accepted: boolean }>("accept", {
        action: "apply",
        proposalId,
        previewToken: preview.value.previewToken,
        confirm: true,
      });
      expect(applied.ok).toBe(true);
      expect(daemon.proposals.get(proposalId)?.status).toBe("accepted");

      // 5. Durable export job recorded in JobLedger
      const exported = await owner.invoke<{ jobId: string }>("export", {
        entry: "intro.media.ts",
        format: "svg",
      });
      expect(exported.ok).toBe(true);
      const allJobs = await daemon.jobs.listJobs();
      expect(allJobs).toHaveLength(1);
      expect(allJobs[0]!.state).toBe("stopped");

      // 6. Surface CAS state + surfaceWait
      const initialSurf = await owner.surfaceState<{ frame: number }>();
      expect(initialSurf.ok).toBe(true);
      if (!initialSurf.ok) throw new Error("expected surfaceState ok");
      const waitPromise = owner.surfaceWait<{ frame: number }>({
        afterRevision: initialSurf.value.revision,
        timeoutMs: 2000,
      });
      await owner.invoke("media.surface.update", {
        expectedRevision: initialSurf.value.revision,
        patch: { frame: 12, seconds: 0.4 },
      });
      const waited = await waitPromise;
      expect(waited.ok).toBe(true);
      if (waited.ok) {
        expect(waited.value.state.frame).toBe(12);
      }

      // 7. MCP server constructs cleanly on top of HarnessServer
      const mcp = await daemon.createMcpServer();
      expect(mcp).toBeDefined();
      await mcp.close();
    } finally {
      await daemon.close();
    }
  });

  it("starts a warm local TCP daemon with XDG service.json, discovers it, and runs runHarnessCli", async () => {
    const stateDir = makeTempDir("superimg-locald-state-");
    const project = makeTempDir("superimg-locald-proj-");
    writeSampleMedia(project, "clip.media.ts", "Local Daemon Clip");

    const serviceFilePath = join(stateDir, "service.json");
    const running = await startSuperImgDaemon({
      stateDir,
      serviceFilePath,
      defaultLocation: project,
      transport: "tcp",
      watch: false,
    });

    try {
      expect(running.started.status).toBe("started");
      const discovered = await connectSuperImgDaemon({
        serviceFilePath,
        location: project,
      });
      expect(discovered).not.toBeNull();
      const health = await discovered!.client.health();
      expect(health.ok).toBe(true);
      expect(health.app).toBe("superimg");

      const chunks: string[] = [];
      const cliResult = await runHarnessCli(["ops", "--json"], {
        client: discovered!.client,
        stdout: { write: (s: string) => { chunks.push(s); return true; } },
        stderr: { write: () => true },
      });
      expect(cliResult.exitCode).toBe(0);
      expect(chunks.join("")).toContain("media.status");
    } finally {
      await running.close();
    }
  });
});
