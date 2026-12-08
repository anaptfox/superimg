import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { recordFeedback, recordTake } from "@foxworth/superimg-node/takes";
import { takesDiffCommand, takesFeedbackCommand, takesFromCommand, takesListCommand, takesRestoreCommand, takesShowCommand } from "./takes.js";

const roots: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "superimg-takes-cmd-"));
  roots.push(dir);
  return dir;
}

function text(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function captureStdout(): { text: () => string } {
  let out = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    out += String(chunk);
    return true;
  });
  return { text: () => out };
}

describe("takes commands", () => {
  it("prints good and bad in takes --json", async () => {
    const dir = tempDir();
    const media = join(dir, "film.media.ts");
    writeFileSync(media, "program");
    const take = recordTake({
      mediaDir: dir,
      mediaFile: media,
      sources: [{ path: media, bytes: text("program") }],
      duration: 54,
    });
    recordFeedback({ mediaDir: dir, id: take.id, good: ["landing"], bad: ["late title"] });
    const stdout = captureStdout();
    await takesListCommand(media, { json: true });
    const parsed = JSON.parse(stdout.text()) as { ok: boolean; takes: { good: string[]; bad: string[]; id: string }[] };
    expect(parsed.ok).toBe(true);
    expect(parsed.takes[0]?.id).toBe(take.id);
    expect(parsed.takes[0]?.good).toEqual(["landing"]);
    expect(parsed.takes[0]?.bad).toEqual(["late title"]);
  });

  it("reads and edits a take in the configured state directory", async () => {
    const root = tempDir();
    const media = join(root, "film.media.ts");
    writeFileSync(join(root, "package.json"), "{}");
    writeFileSync(join(root, "superimg.config.json"), JSON.stringify({ stateDir: ".review" }));
    writeFileSync(media, "program");
    const take = recordTake({ mediaDir: root, mediaFile: media, stateDir: ".review", sources: [{ path: media, bytes: text("program") }] });
    const stdout = captureStdout();
    await takesFeedbackCommand(take.id, { media, label: "first", json: true });
    expect(JSON.parse(stdout.text()).take).toMatchObject({
      label: "first", directory: join(root, ".review", "takes", take.id),
    });
  });

  it("appends feedback that a later same-content record keeps", async () => {
    const dir = tempDir();
    const media = join(dir, "film.media.ts");
    writeFileSync(media, "program");
    const take = recordTake({
      mediaDir: dir,
      mediaFile: media,
      sources: [{ path: media, bytes: text("program") }],
    });
    const stdout = captureStdout();
    await takesFeedbackCommand(take.id.slice(0, 8), { media: dir, good: ["crowd"], bad: ["type small"], json: true });
    const parsed = JSON.parse(stdout.text()) as { take: { good: string[]; bad: string[] } };
    expect(parsed.take.good).toEqual(["crowd"]);
    expect(parsed.take.bad).toEqual(["type small"]);
    const again = recordTake({
      mediaDir: dir,
      mediaFile: media,
      sources: [{ path: media, bytes: text("program") }],
    });
    expect(again.good).toEqual(["crowd"]);
    expect(again.bad).toEqual(["type small"]);
  });

  it("restores after saving the current file and show does not write", async () => {
    const dir = tempDir();
    const media = join(dir, "film.media.ts");
    writeFileSync(media, "version one");
    const take = recordTake({
      mediaDir: dir,
      mediaFile: media,
      sources: [{ path: media, bytes: text("version one") }],
    });
    recordFeedback({ mediaDir: dir, id: take.id, good: ["kept"] });
    writeFileSync(media, "version two");
    writeFileSync(join(dir, "extra.ts"), "keep");
    await takesRestoreCommand(take.id, { media: dir, listFiles: async () => [media] });
    expect(readFileSync(media, "utf8")).toBe("version one");
    expect(readFileSync(join(dir, "extra.ts"), "utf8")).toBe("keep");
    writeFileSync(media, "version two");
    const chunks: string[] = [];
    await takesShowCommand(take.id, "film.media.ts", {
      media: dir,
      write: (chunk) => { chunks.push(Buffer.from(chunk).toString()); },
    });
    expect(chunks.join("")).toBe("version one");
    expect(readFileSync(media, "utf8")).toBe("version two");
  });

  it("finds feedback from a rendition file by sha256", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, "package.json"), "{}");
    const videos = join(dir, "videos");
    const media = join(videos, "film.media.ts");
    const movie = join(dir, "out.mp4");
    writeFileSync(movie, "rendered-bytes");
    const { createHash } = await import("node:crypto");
    const sha256 = createHash("sha256").update("rendered-bytes").digest("hex");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(videos);
    const take = recordTake({
      mediaDir: videos,
      mediaFile: media,
      sources: [{ path: media, bytes: text("program") }],
      renditions: [{ sha256, path: movie, mimeType: "video/mp4" }],
    });
    recordFeedback({ mediaDir: videos, id: take.id, good: ["read this"], bad: ["not this"] });
    const stdout = captureStdout();
    await takesFromCommand(movie, { json: true });
    const parsed = JSON.parse(stdout.text()) as { takes: { id: string; good: string[]; bad: string[] }[] };
    expect(parsed.takes.map((item) => item.id)).toEqual([take.id]);
    expect(parsed.takes[0]?.good).toEqual(["read this"]);
    expect(parsed.takes[0]?.bad).toEqual(["not this"]);
  });

  it("refuses scratch media", async () => {
    const dir = tempDir();
    const media = join(dir, "scratch", "probe.media.ts");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(join(dir, "scratch"));
    writeFileSync(media, "probe");
    await expect(takesListCommand(media)).rejects.toThrow(/scratch/);
  });

  it("diffs two takes across changed files and duration via takesDiffCommand", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, "package.json"), "{}");
    const media = join(dir, "film.media.ts");
    const script = join(dir, "story.script.md");
    const scriptV1 = "```shot id=open hold=2\nStart.\n```\n";
    const scriptV2 = "```shot id=open hold=3.5\nStart.\n```\n\n```shot id=end hold=1\nFinish.\n```\n";
    const t1 = recordTake({
      mediaDir: dir,
      mediaFile: media,
      duration: 2,
      sources: [
        { path: media, bytes: text("v1") },
        { path: script, bytes: text(scriptV1) },
      ],
    });
    const t2 = recordTake({
      mediaDir: dir,
      mediaFile: media,
      duration: 4.5,
      sources: [
        { path: media, bytes: text("v1") },
        { path: script, bytes: text(scriptV2) },
      ],
    });

    const out = captureStdout();
    await takesDiffCommand(t1.id, t2.id, { media: dir, json: true });
    const parsed = JSON.parse(out.text()) as {
      diff: { durationDeltaSeconds: number; cues: Array<{ id: string; change: string; deltaSeconds?: number }> };
    };
    expect(parsed.diff.durationDeltaSeconds).toBe(2.5);
    // Script-aware cue extraction lives in Fireside now; SuperImg diffs snapshotted cues only.
    expect(parsed.diff.cues).toEqual([]);
  });
});
