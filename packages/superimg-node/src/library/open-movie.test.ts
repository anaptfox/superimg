import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import {
  AudioSample,
  AudioSampleSource,
  BufferTarget,
  Mp4OutputFormat,
  Output,
  Quality,
  VideoSample,
  VideoSampleSource,
} from "mediabunny";
import { registerMediabunnyServer } from "@mediabunny/server";
import { canonicalizeToJson } from "@superimg/core";
import { video } from "@superimg/types";
import { Fill, Frame } from "@superimg/stdlib/tree";
import { openMovie } from "./open-movie.js";
import type { LoadedNodeMediaValue } from "./source.js";

registerMediabunnyServer();
const hash = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");
const clock = { width: 32, height: 32, fps: 10, totalFrames: 5 };
async function fixture(withAudio = true) {
  const target = new BufferTarget();
  const output = new Output({ target, format: new Mp4OutputFormat() });
  const picture = new VideoSampleSource({ codec: "avc", quality: new Quality("high") });
  output.addVideoTrack(picture, { frameRate: clock.fps });
  const sound = withAudio ? new AudioSampleSource({ codec: "aac", quality: new Quality("high") }) : undefined;
  if (sound) output.addAudioTrack(sound);
  await output.start();
  for (let frame = 0; frame < clock.totalFrames; frame++) {
    const rgba = new Uint8Array(32 * 32 * 4);
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i + (frame === 2 ? 0 : 2)] = 255;
      rgba[i + 3] = 255;
    }
    const sample = new VideoSample(rgba, {
      format: "RGBA",
      codedWidth: 32,
      codedHeight: 32,
      timestamp: frame / clock.fps,
      duration: 1 / clock.fps,
    });
    try {
      await picture.add(sample);
    } finally {
      sample.close();
    }
  }
  if (sound) {
    const data = new Float32Array(24000);
    for (let i = 12000; i < 12480; i++) data[i] = 0.7 * Math.sin(i * 0.1);
    const sample = new AudioSample({
      data,
      format: "f32",
      numberOfChannels: 1,
      sampleRate: 48000,
      timestamp: 0,
    });
    try {
      await sound.add(sample);
    } finally {
      sample.close();
    }
  }
  await output.finalize();
  return new Uint8Array(target.buffer!);
}

async function retained(bytes: Uint8Array) {
  const dir = await mkdtemp(join(tmpdir(), "open-movie-test-"));
  const movie = join(dir, "movie.mp4"),
    review = join(dir, "review.json");
  const code = "trusted bundle";
  const manifest = {
    renditions: [
      {
        sha256: hash(bytes),
        bytes: bytes.length,
        mimeType: "video/mp4",
        coordinates: { variantId: "default", editionId: "default" },
      },
    ],
    runtime: { programDigest: "program" },
  };
  const manifestDigest = hash(canonicalizeToJson(manifest));
  const receipt = {
    targetId: "test",
    publicationId: "one",
    manifestDigest,
    manifest,
    review: { path: review, captureSelectionDigest: "capture", mediaBundleHash: hash(code) },
  };
  const packet = {
    schemaVersion: 1,
    kind: "superimg-review-packet",
    captureSelectionDigest: "capture",
    config: clock,
    coordinates: { variantId: "default", editionId: "default" },
    sourceIdentity: { mediaBundleHash: hash(code), valueDigest: "program" },
    delivery: {
      kind: "encoded-movie",
      path: movie,
      byteLength: bytes.length,
      mimeType: "video/mp4",
      sha256: hash(bytes),
      clock,
      publication: { targetId: "test", publicationId: "one", manifestDigest },
    },
  };
  await writeFile(movie, bytes);
  await writeFile(review, JSON.stringify(packet));
  const sourceText =
    'import { Frame } from "@foxworth/superimg";\nFrame({ entity: "badge", id: "badge-id" });\nFrame({ entity: "anonymous" });\n';
  const source = {
    source: { relativePath: "authored.ts" },
    bundle: { code, sourceMap: { sources: ["authored.ts"], sourcesContent: [sourceText] } },
    value: video({
      size: { width: 32, height: 32 },
      fps: 10,
      duration: 0.5,
      render: () =>
        Frame(
          { width: 32, height: 32 },
          Frame(
            {
              entity: "badge",
              id: "badge-id",
              x: 3,
              y: 3,
              width: 10,
              height: 10,
              semantic: { origin: { file: "authored.ts", line: 4 } },
            },
            Fill({ color: "red" }),
          ),
        ),
    }),
  } as unknown as LoadedNodeMediaValue;
  return { receipt, packet, review, movie, dir, source };
}

describe("openMovie", () => {
  it("opens bytes without source, preserves decoded frame timestamps, sound and caller-owned frame bytes", async () => {
    const bytes = await fixture();
    const cut = await openMovie({ kind: "bytes", bytes, clock });
    bytes.fill(0);
    const result = await cut.window({ from: 1, until: 4 });
    expect(result.frames.map((f) => [f.frame, f.pts])).toEqual([
      [1, 0.1],
      [2, 0.2],
      [3, 0.3],
    ]);
    expect(result.waveform.status).toBe("available");
    expect(result.peaks?.[1]).toBeGreaterThan(0.1);
    const sharp = (await import("sharp")).default;
    const red = await sharp(result.frames[1]!.png).raw().toBuffer();
    expect(red[0]).toBeGreaterThan(200);
    expect(red[2]).toBeLessThan(40);
    await expect(cut.window({ from: 1, until: 6 })).rejects.toThrow(/window/);
    await cut.dispose();
    await cut.dispose();
    expect(result.frames[1]!.png[0]).toBe(137);
    await expect(cut.window({ from: 0, until: 1 })).rejects.toThrow(/disposed/);
  });
  it("finishes a pending window on dispose and refuses subsequent requests", async () => {
    const cut = await openMovie({ kind: "bytes", bytes: await fixture(false), clock });
    const first = cut.window({ from: 0, until: 1 });
    const closing = cut.dispose();
    await expect(cut.window({ from: 0, until: 1 })).rejects.toThrow(/disposed/);
    await closing;
    expect((await first).frames[0]!.png[0]).toBe(137);
  });
  it("reports missing audio, rejects a false clock and honors cancellation", async () => {
    const bytes = await fixture(false);
    await expect(
      openMovie({ kind: "bytes", bytes, clock: { ...clock, totalFrames: 6 } }),
    ).rejects.toMatchObject({ code: "REVIEW_CLOCK_MISMATCH" });
    const aborted = new AbortController();
    aborted.abort(new Error("cancelled open"));
    await expect(openMovie({ kind: "bytes", bytes, clock }, { signal: aborted.signal })).rejects.toThrow(
      "cancelled open",
    );
    const cut = await openMovie({ kind: "bytes", bytes, clock });
    try {
      expect(await cut.window({ from: 0, until: 1 })).toMatchObject({
        peaks: null,
        waveform: { status: "missing" },
      });
      const controller = new AbortController();
      controller.abort(new Error("cancelled"));
      await expect(cut.window({ from: 0, until: 1, signal: controller.signal })).rejects.toThrow("cancelled");
    } finally {
      await cut.dispose();
    }
  });
  it("binds the retained movie to its receipt, detects stale bytes and keeps authored origin", async () => {
    const bytes = await fixture(false),
      test = await retained(bytes);
    try {
      const cut = await openMovie(test.receipt);
      try {
        expect(await cut.locate({ frame: 1, x: 5, y: 5 }, test.source)).toMatchObject({
          status: "candidate",
          match: {
            entity: "badge",
            id: "badge-id",
            origin: { file: "authored.ts", line: 4 },
            site: { file: "authored.ts", line: 2, sharedBy: 1 },
            evidence: "bounds",
          },
        });
        expect(await cut.locate({ frame: 1, x: 30, y: 30 }, test.source)).toMatchObject({
          status: "unknown",
        });
        const unannotated = {
          ...test.source,
          value: video({
            size: { width: 32, height: 32 },
            fps: 10,
            duration: 0.5,
            render: () =>
              Frame(
                { width: 32, height: 32 },
                Frame({ entity: "anonymous", x: 3, y: 3, width: 10, height: 10 }, Fill({ color: "red" })),
              ),
          }),
        };
        expect(await cut.locate({ frame: 1, x: 5, y: 5 }, unannotated)).toMatchObject({
          status: "candidate",
          match: { entity: "anonymous", site: { file: "authored.ts", line: 3, sharedBy: 1 } },
        });
        const cropped = {
          ...test.source,
          value: video({
            size: { width: 32, height: 32 }, fps: 10, duration: 0.5,
            render: () => Frame({ width: 32, height: 32 },
              Frame({ entity: "cropped", x: -3, y: 3, width: 10, height: 10, fill: "#ff0000" })),
          }),
        };
        expect(await cut.locate({ frame: 1, x: 5, y: 5 }, cropped)).toMatchObject({
          status: "candidate", match: { clippedByCanvas: true, evidence: "bounds" },
        });
        await expect(cut.locate({ frame: 1, x: -1, y: 5 }, cropped)).rejects.toThrow(/location/);
        const overlapping = {
          ...test.source,
          value: video({
            size: { width: 32, height: 32 },
            fps: 10,
            duration: 0.5,
            render: () =>
              Frame(
                { width: 32, height: 32 },
                Frame({ entity: "one", x: 3, y: 3, width: 10, height: 10 }, Fill({ color: "red" })),
                Frame({ entity: "two", x: 3, y: 3, width: 10, height: 10 }, Fill({ color: "blue" })),
              ),
          }),
        };
        expect(await cut.locate({ frame: 1, x: 5, y: 5 }, overlapping)).toMatchObject({
          status: "ambiguous",
          matches: [{ entity: "one" }, { entity: "two" }],
        });
        const stale = { ...test.source, bundle: { ...test.source.bundle, code: "different" } };
        expect(await cut.locate({ frame: 1, x: 5, y: 5 }, stale)).toMatchObject({ status: "unknown" });
      } finally {
        await cut.dispose();
      }
      await writeFile(
        test.review,
        JSON.stringify({ ...test.packet, coordinates: { variantId: "other", editionId: "default" } }),
      );
      await expect(openMovie(test.receipt)).rejects.toMatchObject({ code: "REVIEW_MOVIE_STALE" });
      await writeFile(
        test.review,
        JSON.stringify({
          ...test.packet,
          sourceIdentity: { ...test.packet.sourceIdentity, mediaBundleHash: hash("different") },
        }),
      );
      await expect(openMovie(test.receipt)).rejects.toMatchObject({ code: "REVIEW_MOVIE_STALE" });
      await writeFile(test.review, JSON.stringify(test.packet));
      await writeFile(test.movie, new Uint8Array(bytes.length));
      await expect(openMovie(test.receipt)).rejects.toMatchObject({ code: "REVIEW_MOVIE_STALE" });
      await expect(openMovie({ ...test.receipt, manifestDigest: "wrong" })).rejects.toMatchObject({
        code: "REVIEW_MOVIE_STALE",
      });
    } finally {
      await rm(test.dir, { recursive: true, force: true });
    }
  });
});
